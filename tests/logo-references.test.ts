import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {Resolver} from "node:dns/promises";
import https,{type RequestOptions} from "node:https";
import {PassThrough} from "node:stream";
import sharp from "sharp";
import {collectLogoReferences} from "../src/lib/identity-engine/logo-references";

const address="93.184.216.34";
const hit=(url:string)=>({url,title:"Packaging and identity",description:"Sample case study"});
const fresh=()=>new AbortController().signal;
type Reply={status?:number;mime?:string;body:Buffer|string;peer?:string;encoding?:string};
function offline(t:TestContext,serve:(o:RequestOptions)=>Reply,records:(host:string)=>string[]=()=>[address]) {
  const requests:RequestOptions[]=[],lookups:string[]=[];
  t.mock.method(Resolver.prototype,"resolve4",(async(host:string)=>{
    lookups.push(host);
    return records(host);
  }) as unknown as typeof Resolver.prototype.resolve4);
  const get=(o:RequestOptions,done:(response:PassThrough)=>void)=>{
    requests.push(o);
    const reply=serve(o);
    const response=Object.assign(new PassThrough(),{
      socket:{remoteAddress:reply.peer??address},statusCode:reply.status??200,
      headers:{"content-type":reply.mime??"text/html; charset=UTF-8","content-encoding":reply.encoding??"identity"},
    });
    done(response);
    response.end(reply.body);
    return new PassThrough();
  };
  t.mock.method(https,"get",get as unknown as typeof https.get);
  return {requests,lookups};
}
async function art(tone=15) {
  const pixels=Buffer.alloc(960*480*3,248);
  pixels.fill(tone,0,pixels.length/2);
  return sharp(pixels,{raw:{width:960,height:480,channels:3}}).withMetadata().png().toBuffer();
}

test("anonymous pinned HTTPS reads the citation and real pixels, removes EXIF and records a digest",async t=>{
  const file=await art();
  const {requests}=offline(t,o=>o.servername==="case.studio"?
    {body:'<meta content="https://cdn.case.studio/pack.png?w=512&amp;track=private" property="og:image">'}:
    {body:file,mime:"image/png"});
  const result=await collectLogoReferences([hit("https://example.com"),hit("https://case.studio/project?utm_source=test")],fresh());
  assert.equal(result.length,1);
  assert.equal(result[0].source,2);
  assert.deepEqual(requests.map(o=>o.path),["/project","/pack.png?w=512"]);
  assert.deepEqual(requests.map(o=>o.servername),["case.studio","cdn.case.studio"]);
  for(const request of requests) {
    assert.equal(request.hostname,address);
    assert.equal(request.rejectUnauthorized,true);
    assert.equal(request.agent,false);
    assert.equal(request.port,443);
    assert.deepEqual(Object.keys(request.headers!).sort(),["accept","accept-encoding","host","user-agent"]);
  }
  assert.match(result[0].image,/^data:image\/jpeg;base64,/);
  const bytes=Buffer.from(result[0].image.split(",")[1],"base64");
  assert.equal(result[0].digest,createHash("sha256").update(bytes).digest("hex"));
  const info=await sharp(bytes).metadata();
  assert.deepEqual([info.width,info.height,info.format,info.exif],[512,256,"jpeg",undefined]);
});

test("blocked names, private addresses, mixed DNS responses, redirects and invalid media cannot become visual evidence",async t=>{
  const {requests}=offline(t,()=>({body:"",status:302}),host=>[address,({
    "a.studio":"127.0.0.1","b.studio":"10.3.4.5","c.studio":"169.254.169.254",
    "d.studio":"100.64.4.12","e.studio":"198.18.3.4","f.studio":"172.31.1.2",
    "g.studio":"192.168.1.3","h.studio":"::1",
  } as Record<string,string>)[host]??address]);
  const denied=["https://127.0.0.1/","https://[::1]/","https://site.internal/",
    "https://user:pass@case.studio","http://case.studio","https://case.studio:9000",
    "https://case.studio/p?signature=secret","https://case.studio/api/admin"];
  assert.deepEqual(await collectLogoReferences(denied.map(hit),fresh()),[]);
  assert.deepEqual(await collectLogoReferences([..."abcdefgh"].map(c=>hit("https://"+c+".studio")),fresh()),[]);
  assert.equal(requests.length,0);
  assert.deepEqual(await collectLogoReferences([hit("https://case.studio/")],fresh()),[]);
  assert.equal(requests.length,1);
});

test("revalidate image hosts independently, strip active markup and fall back to safe page art",async t=>{
  const png=await art();
  const {requests,lookups}=offline(t,o=>o.path==="/brand"?
    {body:'<script>"<img src=/trap>"</script><!-- <img src="/trap"> -->'+
      '<meta property="og:image" content="https://other.studio/art.png">'+
      '<meta property="og:image" content="https://cdn.case.studio/photo.png">'+
      '<img alt="Packaging" data-src="/work/real.png">'}:
    {body:png,mime:"image/png"},host=>host==="cdn.case.studio"?["192.168.1.20"]:[address]);
  const refs=await collectLogoReferences([hit("https://case.studio/brand")],fresh());
  assert.equal(refs.length,1);
  assert.deepEqual(lookups,["case.studio","cdn.case.studio","case.studio"]);
  assert.deepEqual(requests.map(r=>r.path),["/brand","/work/real.png"]);
});

test("wrong peer, overlong stream, invalid, tiny, empty and compressed images are ignored",async t=>{
  const png=await art();
  const blank=await sharp({create:{width:250,height:140,channels:3,background:"#fff"}}).png().toBuffer();
  const tiny=await sharp(png).resize(48).png().toBuffer();
  const replies:Reply[]=[{body:png,peer:"127.0.0.1"},{body:Buffer.concat([png,Buffer.alloc(3*1024*1024)])},
    {body:"<svg/>"},{body:tiny},{body:blank},{body:png,encoding:"gzip"},{body:png,mime:"text/plain"}];
  offline(t,o=>({mime:"image/png",...replies[Number(o.path!.slice(1))]}));
  const urls=replies.map((_,i)=>hit("https://studio"+i+".com/"+i));
  assert.deepEqual(await collectLogoReferences(urls,fresh()),[]);
});

test("bound work, preserve source indices, deduplicate by publisher and by pixels, respect cancellation",async t=>{
  const arts=await Promise.all([1,1,22,75,122,167,180].map(art));
  const {requests}=offline(t,o=>({mime:"image/png",body:arts[Number(o.path!.slice(1))]}));
  const urls=[hit("https://www.studio0.com/0"),...arts.map((_,i)=>hit("https://studio"+i+".com/"+i))];
  assert.deepEqual(await collectLogoReferences(urls,AbortSignal.abort()),[]);
  assert.equal(requests.length,0);
  const refs=await collectLogoReferences(urls,fresh());
  assert.deepEqual(refs.map(r=>r.source),[1,4,5,6]);
  assert.equal(new Set(refs.map(r=>r.digest)).size,4);
  assert.equal(requests.length,5);
});

test("select responsive artwork and unwrap the actual JPEG, never request a proxy or follow redirects",async t=>{
  const jpeg=await sharp(await art()).jpeg().toBuffer();
  const {requests,lookups}=offline(t,o=>{
    if(o.path==="/design") return {body:
      '<meta property="og:image" content="/_next/image?url=https%3A%2F%2Fother.studio%2Fa.jpg&amp;w=512&amp;q=80">'+
      '<img src="/_next/image?url=http%3A%2F%2F10.0.0.1%2Fprivate">'+
      '<img src="/logo.jpg" alt="brand logo">'+
      '<img src="/placeholder.png" srcset="/a.jpg 320w, /_next/image?url=%2Fpack.jpg&amp;w=750&amp;q=75 750w">'};
    if(o.path==="/logo.jpg") return {status:301,body:"",mime:"image/jpeg"};
    return {body:jpeg,mime:"image/jpeg"};
  });
  const refs=await collectLogoReferences([hit("https://work.studio/design")],fresh());
  assert.equal(refs.length,1);
  assert.deepEqual(lookups,["work.studio","work.studio","work.studio"]);
  assert.deepEqual(requests.map(r=>r.path),["/design","/logo.jpg","/pack.jpg"]);
});
