/** The standalone drawing is a set of closed silhouettes on a 100-unit
 * square. A path and its counters share even-odd fill. No incoming SVG,
 * paint servers, external content or model-supplied attributes are used. */
export type MarkArt = {paths:string[]};
type Point = [number,number];
type Segment = {op:string; values:number[]};
const arity:Record<string,number> = {M:2,L:2,H:1,V:1,Q:4,C:6,Z:0};
const maxChars=2200;

function check(ok:unknown):asserts ok {
  if(!ok)throw new Error("invalid_mark_art");
}

function commands(input:string):Segment[] {
  const d=input.trim();
  check(/^[MLHVQCZ0-9., \t\n\r]+$/.test(d));
  const list:Segment[]=[];
  let open=false;
  for(const part of d.split(/(?=[MLHVQCZ])/)) {
    const op=part[0], count=arity[op];
    check(count!==undefined && (op==="M" ? !open : open));
    const body=part.slice(1).trim();
    if(op==="Z") {
      check(!body && list[list.length-1]?.op!=="M");
      list.push({op,values:[]});
      open=false;
      continue;
    }
    open=true;
    const values=body.split(/\s*,\s*|\s+/).map(token=>{
      check(/^(?:[0-9]{1,3}(?:\.[0-9]{1,3})?|\.[0-9]{1,3})$/.test(token) && Number(token)<=100);
      return Number(token);
    });
    check(values.length%count===0);
    for(let i=0;i<values.length;i+=count) {
      // Extra pairs after moveto are implicit lineto commands in SVG.
      list.push({op:op==="M" && i>0 ? "L" : op,values:values.slice(i,i+count)});
    }
  }
  check(!open);
  return list;
}

function decimal(value:number) { return String(Number(value.toFixed(8))); }

// Use the same outline for every output. Flatten curves only for a cheap
// empty-fill check. SVG, PNG and PDF all retain the underlying curves.
function outline(segments:Segment[]) {
  const edges:[Point,Point][]=[];
  const pdf:string[]=[];
  let from:Point=[0,0], start:Point=from;
  for(const {op,values:v} of segments) {
    if(op==="M") {
      start=from=[v[0],v[1]];
      pdf.push(v.join(" ")+" m");
      continue;
    }
    const [x,y]=from;
    const end:Point=op==="H"?[v[0],y]:op==="V"?[x,v[0]]:op==="Z"?start:[v[v.length-2],v[v.length-1]];
    if(op==="Q" || op==="C") {
      const [u,w]=end;
      // PDF supports cubic curves. Convert quadratics exactly before output.
      const [a,b,c,d]=op==="Q" ? [(x+2*v[0])/3,(y+2*v[1])/3,(u+2*v[0])/3,(w+2*v[1])/3] : v;
      pdf.push([a,b,c,d,u,w].map(decimal).join(" ")+" c");
      for(let i=1;i<=12;i++){
        const t=i/12, s=1-t;
        const point:Point=[
          s*s*s*x+3*s*s*t*a+3*s*t*t*c+t*t*t*u,
          s*s*s*y+3*s*s*t*b+3*s*t*t*d+t*t*t*w,
        ];
        edges.push([from,point]);
        from=point;
      }
    } else {
      edges.push([from,end]);
      pdf.push(op==="Z"?"h":end.join(" ")+" l");
    }
    from=end;
  }
  // Require some ink, including after cancelling duplicate contours.
  // This is a structural check only. A designer still reviews each mark.
  for(let y=.5;y<100;y++) {
    const xs:number[]=[];
    for(const [[x1,y1],[x2,y2]] of edges) {
      if((y1>y)!==(y2>y))xs.push(x1+(y-y1)*(x2-x1)/(y2-y1));
    }
    xs.sort((a,b)=>a-b);
    for(let i=1;i<xs.length;i+=2)if(xs[i]-xs[i-1]>.01)return pdf.join("\n")+"\nf*";
  }
  throw new Error("invalid_mark_art");
}

function compile(raw:unknown) {
  check(raw && typeof raw==="object" && !Array.isArray(raw));
  const {paths}=raw as {paths:unknown};
  check(Array.isArray(paths) && paths.length>=1 && paths.length<=8);
  let inputChars=0, outputChars=0;
  const clean:string[]=[], pdf:string[]=[];
  for(const path of paths) {
    check(typeof path==="string" && (inputChars+=path.length)<=maxChars);
    const segments=commands(path);
    const d=segments.map(({op,values})=>op+values.join(" ")).join("");
    check((outputChars+=d.length)<=maxChars);
    clean.push(d);
    pdf.push(outline(segments));
  }
  return {paths:clean,pdf};
}

export function parseMarkArt(raw:unknown):MarkArt {
  return {paths:compile(raw).paths};
}

function colour(ink:string) {
  if(typeof ink!=="string" || !/^#[\da-fA-F]{6}$/.test(ink))throw new Error("invalid_mark_ink");
  return ink;
}

export function markSvg(art:MarkArt,ink:string):string {
  const paths=parseMarkArt(art).paths;
  const paint=colour(ink);
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'+
    paths.map(d=>'<path fill="'+paint+'" fill-rule="evenodd" d="'+d+'"/>').join("")+"</svg>";
}

export function markPdf(art:MarkArt,ink:string):Uint8Array {
  const {pdf}=compile(art);
  const hex=colour(ink);
  const paint=[1,3,5].map(i=>decimal(parseInt(hex.slice(i,i+2),16)/255)).join(" ");
  const points=50*72/25.4, side=decimal(points), scale=decimal(points/100);
  // Match SVG's top-left origin. Only validated ASCII numbers and PDF
  // operators enter this file, so string lengths are byte offsets.
  const stream=["q",scale+" 0 0 -"+scale+" 0 "+side+" cm",paint+" rg",...pdf,"Q",""].join("\n");
  const objects=[
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+side+" "+side+"] /TrimBox [0 0 "+side+" "+side+"] /Resources << >> /Contents 4 0 R >>",
    "<< /Length "+stream.length+" >>\nstream\n"+stream+"endstream",
  ];
  let file="%PDF-1.4\n";
  const offsets=["0000000000 65535 f "];
  objects.forEach((body,i)=>{
    offsets.push(String(file.length).padStart(10,"0")+" 00000 n ");
    file+=(i+1)+" 0 obj\n"+body+"\nendobj\n";
  });
  const xref=file.length;
  file+="xref\n0 "+offsets.length+"\n"+offsets.join("\n")+"\ntrailer\n<< /Size "+offsets.length+
    " /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
  return new TextEncoder().encode(file);
}

export async function markPng(art:MarkArt,ink:string,size=1600):Promise<Blob> {
  const paths=parseMarkArt(art).paths;
  const paint=colour(ink);
  if(!Number.isInteger(size) || size<1 || size>4096)throw new Error("invalid_mark_size");
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext("2d");
  if(!ctx)throw new Error("mark_png_unavailable");
  ctx.scale(size/100,size/100);
  ctx.fillStyle=paint;
  for(const path of paths)ctx.fill(new Path2D(path),"evenodd");
  return new Promise<Blob>((resolve,reject)=>{
    canvas.toBlob(blob=>blob ? resolve(blob) : reject(new Error("mark_png_unavailable")),"image/png");
  });
}
