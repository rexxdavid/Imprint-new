import type {VectorShape} from "./production-trace";

// Every output is typeset from the same numeric geometry. No original path
// strings, user labels or other free text are embedded in a print program.
type Format="svg"|"pdf"|"eps";
const arity:Record<string,number>={M:2,L:2,H:1,V:1,Q:4,C:6,Z:0};
const encoder=new TextEncoder();

function requireShape(condition:unknown):asserts condition {
  if(!condition)throw Error("invalid_proof_geometry");
}
function decimal(n:number){
  // PDF numbers do not support exponent notation.
  return n.toFixed(8).replace(/\.?0+$/,"");
}

function compile(shape:VectorShape,ink:string,format:Format){
  if(typeof ink!=="string"||!/^#[0-9a-fA-F]{6}$/.test(ink))throw Error("invalid_proof_ink");
  const {width,height,paths}=shape;
  requireShape([width,height].every(n=>Number.isFinite(n)&&n>=1&&n<=16384&&Number(decimal(n))===n));
  requireShape(Array.isArray(paths)&&paths.length>0&&paths.length<=512);
  let bytes=0,nodes=0;
  const svg=format==="svg",pdf=format==="pdf";
  const drawings:string[]=[];
  for(const path of paths){
    requireShape(typeof path==="string"&&(bytes+=path.length)<=1000000);
    const d=path.trim();
    requireShape(d.startsWith("M")&&/^[MLHVQCZ0-9., \r\n\t]+$/.test(d));
    const out:string[]=[];
    let open=false,x=0,y=0,startX=0,startY=0,dx=0,dy=0,area=false;
    function point(a:number,b:number){
      requireShape(a>=0&&a<=width&&b>=0&&b<=height);
      if(dx===0&&dy===0){dx=a-startX;dy=b-startY;}
      else if(dx*(b-startY)!==dy*(a-startX))area=true;
    }
    for(const match of d.matchAll(/([MLHVQCZ])([^MLHVQCZ]*)/g)){
      const cmd=match[1],count=arity[cmd],args=match[2].trim();
      requireShape(cmd==="M"?!open:open);
      if(cmd==="Z"){
        requireShape(!args&&area&&++nodes<=60000);
        out.push(svg?"Z":pdf?"h":"closepath");
        open=false;
        continue;
      }
      open=true;
      const tokens=args.split(/\s*,\s*|\s+/);
      requireShape(tokens.length%count===0&&(nodes+=tokens.length/count)<=60000);
      for(let i=0;i<tokens.length;i+=count){
        const op=i>0&&cmd==="M"?"L":cmd;
        let v=tokens.slice(i,i+count).map(s=>{
          requireShape(/^(?:\d{1,5}(?:\.\d{1,6})?|\.\d{1,6})$/.test(s));
          return Number(s);
        });
        if(op==="H")v=[v[0],y];
        if(op==="V")v=[x,v[0]];
        if(op==="M"){
          startX=v[0];startY=v[1];dx=dy=0;area=false;
        }
        for(let j=0;j<v.length;j+=2)point(v[j],v[j+1]);
        const u=v[v.length-2],w=v[v.length-1];
        if(svg){
          out.push((op==="H"||op==="V"?"L":op)+v.map(decimal).join(" "));
        }else{
          // Convert quadratics to cubic Beziers analytically. No flattening.
          if(op==="Q")v=[(x+2*v[0])/3,(y+2*v[1])/3,(u+2*v[0])/3,(w+2*v[1])/3,u,w];
          const action=op==="M"?(pdf?"m":"moveto"):v.length===6?(pdf?"c":"curveto"):(pdf?"l":"lineto");
          out.push(v.map(decimal).join(" ")+" "+action);
        }
        x=u;y=w;
      }
    }
    requireShape(!open&&out.length>0);
    // Fill each outline separately. Subpaths share even-odd fill so that
    // counters stay open without cancelling overlaps in unrelated shapes.
    drawings.push(svg?'<path fill="'+ink+'" fill-rule="evenodd" d="'+out.join("")+'"/>':
      (pdf?"":"newpath\n")+out.join("\n")+(pdf?"\nf*":"\neofill"));
  }
  // RGB proofs use a 50 mm longest edge, in PostScript points.
  const scale=50*72/25.4/Math.max(width,height);
  return {drawings:drawings.join(svg?"":"\n"),width,height,scale:decimal(scale),
    w:decimal(width*scale),h:decimal(height*scale),
    rgb:[1,3,5].map(i=>decimal(parseInt(ink.slice(i,i+2),16)/255)).join(" ")};
}

export function proofSvg(shape:VectorShape,ink:string):string{
  const {width,height,drawings}=compile(shape,ink,"svg");
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+decimal(width)+'" height="'+decimal(height)+
    '" viewBox="0 0 '+decimal(width)+' '+decimal(height)+'">'+drawings+'</svg>';
}

export function proofPdf(shape:VectorShape,ink:string):Uint8Array{
  const {drawings,scale,w,h,rgb}=compile(shape,ink,"pdf");
  const stream=["q",scale+" 0 0 -"+scale+" 0 "+h+" cm",rgb+" rg",drawings,"Q",""].join("\n");
  const box="[0 0 "+w+" "+h+"]";
  const objects=[
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox "+box+" /TrimBox "+box+" /Resources << >> /Contents 4 0 R >>",
    "<< /Length "+stream.length+" >>\nstream\n"+stream+"endstream",
  ];
  // Only ASCII data reaches the PDF. Character positions are byte offsets.
  let file="%PDF-1.4\n";
  const refs=["0000000000 65535 f "];
  objects.forEach((obj,i)=>{
    refs.push(String(file.length).padStart(10,"0")+" 00000 n ");
    file+=(i+1)+" 0 obj\n"+obj+"\nendobj\n";
  });
  const xref=file.length;
  file+="xref\n0 "+refs.length+"\n"+refs.join("\n")+"\ntrailer\n<< /Size "+refs.length+
    " /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
  return encoder.encode(file);
}

export function proofEps(shape:VectorShape,ink:string):string{
  const {drawings,scale,w,h,rgb}=compile(shape,ink,"eps");
  return ["%!PS-Adobe-3.0 EPSF-3.0","%%BoundingBox: 0 0 "+Math.ceil(Number(w))+" "+Math.ceil(Number(h)),
    "%%HiResBoundingBox: 0 0 "+w+" "+h,"%%LanguageLevel: 2","%%Pages: 1","%%EndComments",
    "%%Page: 1 1","gsave","0 "+h+" translate",scale+" -"+scale+" scale",rgb+" setrgbcolor",
    drawings,"grestore","%%EOF",""].join("\n");
}

type Icon={size:number;png:Uint8Array};
function checkIcon(condition:unknown):asserts condition {
  if(!condition)throw Error("invalid_favicon");
}

// The caller supplies square RGBA PNGs from the canvas encoder. Check the
// signature, declared raster dimensions, chunk boundaries and CRCs before
// writing the directory. This is a container check, not a visual review.
function validateIcon({size,png}:Icon){
  checkIcon(Number.isInteger(size)&&size>=1&&size<=256&&png instanceof Uint8Array&&
    png.byteLength>=58&&png.byteLength<=1048576&&[137,80,78,71,13,10,26,10].every((n,i)=>n===png[i]));
  const view=new DataView(png.buffer,png.byteOffset,png.byteLength);
  let data=0;
  for(let i=8;i+12<=png.length;){
    const n=view.getUint32(i),end=i+n+12;
    checkIcon(end<=png.length);
    const tag=String.fromCharCode(png[i+4],png[i+5],png[i+6],png[i+7]);
    let crc=0xffffffff;
    for(let j=i+4;j<end-4;j++){
      crc^=png[j];
      for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    checkIcon(((crc^0xffffffff)>>>0)===view.getUint32(end-4));
    if(i===8)checkIcon(tag==="IHDR"&&n===13&&view.getUint32(16)===size&&view.getUint32(20)===size&&
      png[24]===8&&png[25]===6&&!png[26]&&!png[27]&&png[28]<=1);
    else if(tag==="IDAT")data+=n;
    else if(tag==="IEND"){
      checkIcon(data>0&&n===0&&end===png.length);
      return;
    }else checkIcon(/^[a-z][A-Za-z]{3}$/.test(tag)&&!["acTL","fcTL","fdAT"].includes(tag));
    i=end;
  }
  throw Error("invalid_favicon");
}

export function faviconIco(entries:Icon[]):Uint8Array{
  checkIcon(Array.isArray(entries)&&entries.length>=1&&entries.length<=12);
  const seen=new Set<number>();
  let offset=6+entries.length*16,total=offset;
  for(const item of entries){
    checkIcon(item&&!seen.has(item.size));
    validateIcon(item);
    seen.add(item.size);
    total+=item.png.byteLength;
  }
  const bytes=new Uint8Array(total),view=new DataView(bytes.buffer);
  view.setUint16(2,1,true);
  view.setUint16(4,entries.length,true);
  entries.forEach(({size,png},index)=>{
    const pos=6+index*16;
    // Width and height are one byte each. Zero denotes 256 pixels.
    bytes[pos]=bytes[pos+1]=size===256?0:size;
    view.setUint16(pos+4,1,true);
    view.setUint16(pos+6,32,true);
    view.setUint32(pos+8,png.length,true);
    view.setUint32(pos+12,offset,true);
    bytes.set(png,offset);offset+=png.length;
  });
  return bytes;
}
