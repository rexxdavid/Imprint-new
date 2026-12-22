// One manual, QA-only settings handshake. Never supplies context, input or a response request.
const e=process.env, mode=process.argv[2];
function guarded(ok) { if (!ok) {console.error("guard");process.exit(2);} }
guarded(["current","default"].includes(mode) && e.IMPRINT_REQUIRE_DATABASE==="1" &&
 !e.IMPRINT_AVA_CLIENT && !e.IMPRINT_AVA_CLIENT_KEY && e.IMPRINT_REALTIME_SEMANTIC==="1" &&
 e.IMPRINT_ENABLE_CLIENT_AI==="1" && e.IMPRINT_SEMANTIC_PROVIDER_CLEARED==="1" &&
 e.IMPRINT_OPENROUTER_RETENTION==="approved_safety_retention" && e.IMPRINT_OPENROUTER_API_KEY?.trim() &&
 !e.GITHUB_ACTIONS && e.NODE_USE_ENV_PROXY!=="1" && e.IMPRINT_ACCEPTANCE_SYNTHETIC!=="1");
for(const key of ["DATABASE_URL","DATABASE_URL_UNPOOLED"]){
 const canonical=e[key]?.trim(), alias=e["IMPRINT_"+key]?.trim();
 guarded(!(canonical&&alias&&canonical!==alias)&&URL.canParse(canonical||alias));
 const u=new URL(canonical||alias);
 guarded(u.hostname==="imprint-qa-db" && u.pathname==="/imprint_qa" && !u.search && !u.hash);
}
const format={type:"audio/pcm",rate:24000}, vad={type:"server_vad",threshold:0.5,prefix_padding_ms:300,silence_duration_ms:320,create_response:false,interrupt_response:false};
const session={type:"realtime",output_modalities:["audio"],...(mode==="current"?{reasoning:{effort:"minimal"}}:{}),max_output_tokens:384,audio:{input:{format,turn_detection:vad,transcription:null},output:{format,voice:"marin"}}};
const route=encodeURIComponent(JSON.stringify({only:["azure"],order:["azure"],allow_fallbacks:false}));
const w=new WebSocket("wss://openrouter.ai/api/alpha/realtime?model=openai/gpt-realtime-2.1&provider="+route,{headers:{Authorization:"Bearer "+e.IMPRINT_OPENROUTER_API_KEY.trim()}});
let sent=false,done=false;
const safe=x=>typeof x==="string"&&/^[a-zA-Z_.]{1,65}$/.test(x)?x:"-";
const timer=setTimeout(()=>finish("timeout"),18000);
function finish(status,fields={}) {
 if(done)return;
 done=true; clearTimeout(timer); console.log(JSON.stringify({mode,status,sent,...fields}));
 w.close(); setTimeout(()=>process.exit(0),1000).unref();
}
w.onerror=()=>finish("socket_error");
w.onclose=()=>finish("closed");
w.onmessage=({data})=>{
 if(done)return;
 try {
  const a=JSON.parse(data),s=a.session||{};
  if(a.type==="error"){
   const err=a.error||{}, m=String(err.message||"").toLowerCase();
   return finish("error",{code:safe(err.code),param:safe(err.param),mentions:["reasoning","effort","minimal","low","instructions","turn_detection","silence","transcription","output","unsupported","unknown","limit","routing","voice","marin"].filter(x=>m.includes(x))});
  }
  if(a.type!=="session.created"&&a.type!=="session.updated")return;
  if(!/^(?:openai\/)?gpt-realtime-2\.1(?:-\d{4}-\d{2}-\d{2})?$/.test(s.model)||[a.provider,a.provider_slug,s.provider,s.provider_slug].some(x=>x!=null&&!["Azure","azure"].includes(x)))return finish("route");
  if(a.type==="session.created"&&!sent) {sent=true;w.send(JSON.stringify({type:"session.update",session}));return;}
  const v=s.audio?.input?.turn_detection||{};
  finish("settings",{voice:safe(s.audio?.output?.voice),effort:safe(s.reasoning?.effort),vadMismatch:Object.keys(vad).filter(k=>v[k]!==vad[k]),noIdle:v.idle_timeout_ms==null,noStt:s.audio?.input?.transcription==null,cap:s.max_output_tokens===384});
 } catch {finish("invalid");}
};
