// Loopback-only runner. Serves one test document, no file browser and no project API.
const fs=require("node:fs"),http=require("node:http"),path=require("node:path");
const {randomUUID}=require("node:crypto");
const {dest,modules}=require("./build.cjs");
const {comparison:output,brand}=require("./trial.cjs");
const read=p=>fs.readFileSync(p,"utf8"),own=name=>read(path.join(__dirname,name));
const token=randomUUID(),runs=new Map();
function frame(part){
  const css=read(path.join(dest,part+".css"));
  const js=read(path.join(dest,part+".js")).replace(/<\/script/gi,"<\\/script");
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; font-src data:; style-src \'unsafe-inline\'; img-src data: blob:; media-src data: blob:; connect-src \'none\'; form-action \'none\'; base-uri \'none\'">'+
    '<style>'+css+'</style><script>'+own("capture.js")+'\ninstallReplay("'+part+'","REPLAY_UUID")</script></head><body><div id="root"></div><script>'+js+'</script></body></html>';
}
function save(data){
  const {part,width,run,type,m,html}=data;
  if(!modules.includes(part)||![390,1366].includes(width)||!/^[-0-9a-f]{36}$/.test(run))throw Error("Unknown run");
  const dir=path.join(dest,part+"-"+width);
  fs.mkdirSync(dir,{recursive:true});
  if(!runs.has(run))runs.set(run,[]);
  const logs=runs.get(run);
  if(type==="state"){
    if(!/^[A-Za-z0-9_-]+$/.test(m.label)||m.width!==width||!html.startsWith("<body")||/<script\b|<iframe\b/i.test(html))throw Error("Bad state");
    fs.writeFileSync(path.join(dir,m.label+".html"),html);
    logs.push(m);
    console.log(part,width,m.label,m.overflow,m.small.length);
  }else if(type==="done"){
    if(!logs.length||data.count!==logs.length||new Set(logs.map(m=>m.label)).size!==logs.length)throw Error("Incomplete recording");
    logs.sort((a,b)=>a.at-b.at);
    fs.writeFileSync(path.join(dir,"run.json"),JSON.stringify(logs));
    console.log("DONE",part,width,logs.length);runs.delete(run);
  }else if(type==="failure")console.error("FAILED",part,width,data.message,data.text);
}
const server=http.createServer(async(req,res)=>{
  const home="http://127.0.0.1:"+server.address().port;
  const url=new URL(req.url,home);
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Content-Type","text/html; charset=utf-8");
  res.setHeader("Content-Security-Policy","default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';img-src data: blob:;font-src data:;connect-src 'self';frame-src 'self' about:;base-uri 'none';form-action 'none';frame-ancestors 'none'");
  try{
    if("http://"+req.headers.host!==home||url.origin!==home)throw Error("Host mismatch");
    if(req.method==="GET"&&url.pathname==="/")return res.end(own("driver.html").replace("Ìlérí",brand).replace("__TOKEN__",token));
    if(req.method==="GET"&&url.pathname==="/compare"){
      const comparison=read(output);
      if(url.searchParams.get("audit")==="1"){
        return res.end(comparison.replace("</body></html>",()=>"<script>"+own("audit.js").replace("__TOKEN__",token)+"</script></body></html>"));
      }
      return res.end(comparison);
    }
    if(req.method==="GET"&&url.pathname==="/mounted"&&url.searchParams.get("id")===token&&modules.includes(url.searchParams.get("part"))&&/^[a-f0-9-]{36}$/.test(url.searchParams.get("run"))){
      res.setHeader("Content-Security-Policy","default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';font-src data:;img-src data: blob:;media-src data: blob:;connect-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'self'");
      return res.end(frame(url.searchParams.get("part")).replace("REPLAY_UUID",url.searchParams.get("run")));
    }
    if(req.headers["x-preview-id"]!==token){res.writeHead(403);return res.end()}
    if(req.method==="POST"&&req.headers.origin===home&&url.pathname==="/metrics"){
      let raw="";req.setEncoding("utf8");
      for await(const chunk of req){raw+=chunk;if(raw.length>4000000)throw Error("Size limit")}
      const results=JSON.parse(raw);
      if(!Array.isArray(results)||!results.length)throw Error("No measurements");
      fs.writeFileSync(path.join(dest,"audit.json"),raw);
      console.log("BROWSER COMPARISONS",results.length);
      return res.end("OK");
    }
    const part=url.searchParams.get("part");
    if(req.method==="GET"&&url.pathname==="/frame"&&modules.includes(part))return res.end(frame(part));
    if(req.method==="POST"&&req.headers.origin===home&&url.pathname==="/save"){
      let raw="";req.setEncoding("utf8");
      for await(const chunk of req){raw+=chunk;if(raw.length>20000000)throw Error("Size limit")}
      save(JSON.parse(raw));return res.end("Saved");
    }
    res.writeHead(404);res.end();
  }catch(e){console.error(e.message);res.writeHead(400);res.end("Unavailable")}
});
server.listen(0,"127.0.0.1",()=>console.log("http://127.0.0.1:"+server.address().port));
