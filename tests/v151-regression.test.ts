import test from "node:test";
import assert from "node:assert/strict";
import { invalidateCoverage, reviewItems, sanitizeReview, reviewGaps } from "../src/lib/review";
import { buildExport } from "../src/lib/export";
import { derive, type SavedAnswer } from "../src/lib/adapt";
import { emptyStatus, proposeRoute } from "../src/lib/status";
import { playLines, startCapture } from "../components/voice";
const sample:SavedAnswer = {questionId:1,subKey:"",answer:"  A small business.  ",source:"typed",presentedLead:"",presentedAsk:"What is your business?"};
test("review separates original text from draft and ignores tampered original",()=>{
 const items=reviewItems([sample]); const result=sanitizeReview(items,[{key:"1:",original:"fake",reviewed:"A small business.",status:"confirmed"}]);
 assert.equal(result[0].original,sample.answer);assert.equal(result[0].reviewed,"A small business.");assert.equal(result[0].status,"confirmed");
 assert.equal(sanitizeReview(items,[{key:"1:",reviewed:" ",status:"confirmed"}])[0].status,"pending");
});
test("unknown core answers flagged and edited evidence invalidated",()=>{
 assert.equal(reviewGaps([{...sample,answer:"Not sure yet"}],{}).length,4);
 assert.deepEqual(Object.keys(invalidateCoverage({a:{value:"old",confidence:.9,fromQuestion:1},b:{value:"keep",confidence:.9,fromQuestion:2}},1)),["b"]);
});
test("exports contain session IDs and raw evidence, never imply approval",()=>{
 const status=emptyStatus();const record=buildExport({sessionId:"synthetic-id",name:"",email:"",identity:"",scope:"",freedom:"",status,route:proposeRoute(status),derived:derive({answers:[sample],followups:[],freedom:"",mode:"write",status}),answers:[sample]});
 assert.equal(record.client_id,"synthetic-id");assert.equal(record.status,"unapproved client responses");assert.deepEqual(record.raw_answers,[sample]);
});
test("audio retries interrupted clip before proceeding, waits for ended",async()=>{
 const files:string[]=[];const events:string[]=[];
 const originalFetch=globalThis.fetch;const originalAudio=globalThis.Audio;
 class FakeAudio {onended:any;onerror:any;onpause:any;ontimeupdate:any;ended=false;preload="";constructor(public url:string){} play(){files.push(this.url);const first=files.length===1;queueMicrotask(()=>{if(first){events.push("failed");this.onerror?.()}else{events.push("ended");this.ended=true;this.onended?.()}});return Promise.resolve()}pause(){this.onpause?.()}}
 try{globalThis.fetch=(async()=>({ok:true,json:async()=>({lines:{a:{file:"first.mp3",text:"First line."},b:{file:"second.mp3",text:"Second line."}}})})) as unknown as typeof fetch;globalThis.Audio=FakeAudio as unknown as typeof Audio;
 await playLines(["First line. Second line."],()=>{});assert.deepEqual(files,["/voice/first.mp3","/voice/first.mp3","/voice/second.mp3"]);assert.deepEqual(events,["failed","ended","ended"]);
 }finally{globalThis.fetch=originalFetch;globalThis.Audio=originalAudio;}
});
test("recognition waits for final words delivered after stop",async()=>{
 const nav=Object.getOwnPropertyDescriptor(globalThis,"navigator");const win=Object.getOwnPropertyDescriptor(globalThis,"window");
 class FakeRecognition {lang="";continuous=false;interimResults=false;onresult:any;onerror:any;onend:any;start(){this.onresult?.({resultIndex:0,results:[{isFinal:false,0:{transcript:"first"}}]})}stop(){setTimeout(()=>{this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript:"first and last words"}}]});this.onend?.()},10)}abort(){}}
 try{Object.defineProperty(globalThis,"navigator",{configurable:true,value:{userAgent:"test"}});Object.defineProperty(globalThis,"window",{configurable:true,value:{SpeechRecognition:FakeRecognition}});const capture=await startCapture({onText:()=>{},onStatus:()=>{}});const result=await capture.stop();assert.equal(result.text,"first and last words");assert.equal(result.blob,null)}finally{if(nav)Object.defineProperty(globalThis,"navigator",nav);if(win)Object.defineProperty(globalThis,"window",win);else delete (globalThis as any).window;}
});
