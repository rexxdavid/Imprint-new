import assert from "node:assert/strict";
import {test,type TestContext} from "node:test";
import {emptyMaterial} from "../components/client-intake";
import {discardDraft,intakeDraftKey,readDraft,saveDraft,type PublicIntakeDraft} from "../components/intake-cache";

const key="imprint:public-intake:v1";
const file=(name="Logo.png",size=8,type="image/png")=>
  new File([new Uint8Array(size).fill(223)],name,{type,lastModified:1700});
const named=(value:string):PublicIntakeDraft=>({items:{name:{...emptyMaterial("name"),value}},ready:false});
const upload=(...uploads:File[]):PublicIntakeDraft=>({items:{logo:{...emptyMaterial("logo"),value:"A wordmark",uploads}},ready:true});

function tab(t:TestContext) {
  const old=Object.getOwnPropertyDescriptor(globalThis,"sessionStorage");
  const rows=new Map([["unrelated","leave alone"]]);
  const store={
    quota:false,
    getItem:(name:string)=>rows.get(name)??null,
    setItem(name:string,value:string){
      if(this.quota)throw new DOMException("Storage full","QuotaExceededError");
      rows.set(name,value);
    },
    removeItem:(name:string)=>rows.delete(name),
  };
  Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:store});
  const network=t.mock.method(globalThis,"fetch",async()=>{throw Error("Unexpected request");});
  t.after(()=>{
    discardDraft();
    if(old)Object.defineProperty(globalThis,"sessionStorage",old);
    else Reflect.deleteProperty(globalThis,"sessionStorage");
    assert.deepEqual([...rows],[["unrelated","leave alone"]]);
    assert.equal(network.mock.callCount(),0);
  });
  return {rows,store};
}

test("Tab refresh preserves only material fields, pending edit, public UUID and exact file bytes",async t=>{
  const {rows}=tab(t);
  const logo=file("Ìlérí.png",1_000_000);
  const pdf=file("Box.pdf",1_000_000,"application/pdf");
  const photo=file("Scene.webp",1_000_000,"image/webp");
  const draft={
    ready:false,sessionId:"90c1e00d-c3df-4df2-8947-8e9cd4596010",
    items:{
      name:{...emptyMaterial("name"),value:" Ìlérí ",email:"no@example.com"},
      colours:{...emptyMaterial("colours"),value:"#FFFFFF #010103"},
      logo:{...emptyMaterial("logo"),value:"Keep the accents",uploads:[logo]},
      other:{...emptyMaterial("other"),reference:"https://example.com/work",value:"Use this light",uploads:[pdf]},
    },
    pending:{kind:"other" as const,material:{...emptyMaterial("other"),value:"Not yet saved",uploads:[pdf,photo]}},
    token:"secret-resume-key",phone:"08012345678",contact:"not part of this form",
  };
  assert.equal(await saveDraft(draft),true);
  assert.doesNotMatch(rows.get(key)!,/secret-resume-key|08012345678|no@example|not part of this form/);
  const restored=readDraft()!;
  assert.equal(restored.ready,false);
  assert.equal(restored.sessionId,draft.sessionId);
  assert.equal(restored.items.name?.value," Ìlérí ");
  assert.equal(restored.items.other?.reference,"https://example.com/work");
  assert.equal(restored.pending?.material.value,"Not yet saved");
  assert.equal(restored.pending?.material.uploads[0],restored.items.other?.uploads[0]);
  const copy=restored.items.logo!.uploads[0];
  assert.ok(copy instanceof File && copy!==logo);
  assert.deepEqual([copy.name,copy.type,copy.lastModified],[logo.name,logo.type,logo.lastModified]);
  assert.deepEqual(await copy.arrayBuffer(),await logo.arrayBuffer());
  assert.equal(restored.pending?.material.uploads[1].size,1_000_000);
  const next={...restored,ready:true,pending:undefined};
  const saved=saveDraft(next);
  assert.equal(readDraft()?.ready,true,"previously loaded files save before the next browser event");
  assert.equal(await saved,true);
  discardDraft();
  assert.equal(readDraft(),undefined);
});

test("No old upload can return after deletion, a faster edit, a read failure or quota denial",async t=>{
  const {store,rows}=tab(t);
  function delayed(){
    const uploadFile=file();
    let resolve!:(bytes:ArrayBuffer)=>void;
    const bytes=new Promise<ArrayBuffer>(r=>{resolve=r});
    t.mock.method(uploadFile,"arrayBuffer",async()=>bytes);
    return {save:saveDraft(upload(uploadFile)),done:()=>resolve(new ArrayBuffer(uploadFile.size))};
  }
  const old=delayed();
  discardDraft();old.done();
  assert.equal(await old.save,false);
  assert.equal(readDraft(),undefined);
  const changed=delayed();
  assert.equal(await saveDraft(named("Dawnfold")),true);
  changed.done();assert.equal(await changed.save,false);
  assert.equal(readDraft()?.items.name?.value,"Dawnfold");
  const broken=file();
  t.mock.method(broken,"arrayBuffer",async()=>{throw Error("File unavailable")});
  assert.equal(await saveDraft(upload(broken)),false);
  assert.equal(readDraft(),undefined);
  assert.equal(await saveDraft(named("Ìlérí")),true);
  store.quota=true;
  assert.equal(await saveDraft(named("Dawnfold")),false);
  assert.equal(rows.has(key),false);
  assert.equal(readDraft(),undefined);
  store.quota=false;
  assert.equal(await saveDraft(named("Dawnfold")),true);
  assert.equal(readDraft()?.items.name?.value,"Dawnfold");
});

test("An unfinished reference never erases the saved folder or other pending fields",async t=>{
  const {rows}=tab(t);
  assert.equal(intakeDraftKey,key);
  const logo=file();
  for(const reference of ["https:/","https://example.","https://example.com/?token=private","https://someone@example.com"]) {
    const draft=upload(logo);
    draft.pending={kind:"other",material:{...emptyMaterial("other"),value:"Keep the light soft",reference}};
    assert.equal(await saveDraft(draft),true);
    const saved=readDraft()!;
    assert.equal(saved.items.logo?.uploads[0].name,logo.name);
    assert.equal(saved.pending?.material.value,"Keep the light soft");
    assert.equal(saved.pending?.material.reference,"");
    assert.equal(rows.get(key)!.includes(reference),false);
    assert.equal(draft.pending.material.reference,reference);
  }
});

test("A refresh returns to Review details without exposing sensitive file names",async t=>{
  const {rows}=tab(t);
  const logo=file("IMG_1734556677889.png");
  assert.equal(await saveDraft({...upload(logo),ready:false,reviewing:true}),true);
  const restored=readDraft()!;
  assert.equal(restored.reviewing,true);
  assert.equal(rows.get(key)!.includes(logo.name),false);
  assert.deepEqual(await restored.items.logo!.uploads[0].arrayBuffer(),await logo.arrayBuffer());
  assert.equal(await saveDraft({items:{},ready:false,reviewing:true}),true);
  assert.equal(readDraft()?.reviewing,undefined);
});

test("Invalid contact, links, file counts, types and malformed browser state fail closed",async t=>{
  const {rows}=tab(t);
  const more={kind:"other" as const,material:{...emptyMaterial("other"),uploads:[file("four.png")]}};
  const three=upload(file("one.png"),file("two.png"),file("three.png"));
  for (const bad of [
    {...three,pending:more},upload(file("bad.jpg",1_000_001,"image/jpeg")),
    upload(file("bad.svg",8,"image/svg+xml")),upload(file("empty.pdf",0,"application/pdf")),
    {...named("Brand"),sessionId:"not-a-session-token"},
    named("Call 08012345678"),named("my@example.org"),
    {items:{colours:{...emptyMaterial("colours"),value:"url(bad)" }},ready:true},
    {items:{other:{...emptyMaterial("other"),reference:"https://example.com/?key=private"}},ready:false},
  ]){
    assert.equal(await saveDraft(bad),false);
    assert.equal(readDraft(),undefined);
  }
  assert.equal(await saveDraft(upload(file())),true);
  const canonical=JSON.parse(rows.get(key)!);
  for(const raw of ["{",JSON.stringify({...canonical,ready:1}),JSON.stringify({...canonical,files:[]}),
    JSON.stringify({...canonical,files:[{...canonical.files[0],data:"!"}]}),
    JSON.stringify({...canonical,pending:{kind:"__proto__",material:canonical.items.logo}})]){
    rows.set(key,raw);
    assert.equal(readDraft(),undefined);
    assert.equal(rows.has(key),false);
  }
});
