// Original parametric letterforms on a 100-unit cap-height grid.
// All contours are drawn here. No downloaded fonts, external references,
// or user-supplied strings other than a verified RGB value in the output.
export interface LogoArtSpec {
  name: string;
  style: "editorial" | "kinetic" | "geometric" | "warm";
  layout: "horizontal" | "stacked" | "monogram" | "symbol";
  motif: "arch" | "orbit" | "weave" | "fold" | "spark" | "stride";
  seed: number;
  spacing: number;
  ink: string;
}
type Glyph = { width: number; paths: string[] };
type Letter = { base: string; accents: string[] };
const allowed = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,-–—:;!?'’‘&+/()#·";
function parseName(name: string): Letter[] {
  if (typeof name !== "string" || name.length > 180) throw Error("logo_name_invalid");
  const letters: Letter[] = [];
  for (const c of name.normalize("NFD").replace(/^ +| +$/g,"")) {
    if (allowed.includes(c)) {
      letters.push({ base: c, accents: [] });
    } else if (/^[\u0300-\u0304\u0306-\u0308\u030a\u030c\u0323\u0327]$/.test(c)) {
      const last = letters[letters.length-1];
      if (!last || !/[A-Za-z]/.test(last.base) || last.accents.length >= 3 || last.accents.includes(c)) throw Error("logo_invalid_diacritic");
      last.accents.push(c);
    } else {
      throw Error("logo_unsupported_character_U+" + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4,"0"));
    }
  }
  if(!letters.some(l=>/[A-Za-z0-9]/.test(l.base)))throw Error("logo_name_required");
  if (letters.length > 48) throw Error("logo_name_too_long");
  return letters;
}
export function supportedLogoName(name: string): boolean {
  try { parseName(name); return true; } catch { return false; }
}

function poly(...p: number[]): string {
  let d = "";
  for (let i = 0; i < p.length; i += 2) d += (i ? "L" : "M") + p[i] + " " + p[i+1];
  return d + "Z";
}
const rect = (x: number, y: number, w: number, h: number) => poly(x,y,x+w,y,x+w,y+h,x,y+h);
function oval(x: number,y: number,a: number,b=a): string {
  const u=a*.55228, v=b*.55228;
  return `M${x-a} ${y}C${x-a} ${y-v} ${x-u} ${y-b} ${x} ${y-b}C${x+u} ${y-b} ${x+a} ${y-v} ${x+a} ${y}C${x+a} ${y+v} ${x+u} ${y+b} ${x} ${y+b}C${x-u} ${y+b} ${x-a} ${y+v} ${x-a} ${y}Z`;
}
function transform(path:string, fn:(x:number,y:number)=>number[]):string {
  return path.replace(/(-?[\d.]+) (-?[\d.]+)/g,(_,x,y)=>fn(+x,+y).map(v=>Math.round(v*100)/100).join(" "));
}
function draw({base:c, accents}:Letter, style:LogoArtSpec["style"], seed:number):Glyph {
  const serif=style==="editorial", soft=style==="warm", speed=style==="kinetic";
  const t=(serif?18:soft?22:speed?20:14)+(seed%3-1);
  const h=serif?5:soft?18:speed?16:t-1;
  const top = /[a-z]/.test(c) && !"bdfhklt".includes(c) ? 28 : 0;
  const paths:string[]=[];
  let width=0;
  function shape(w:number,...p:string[]){width=w;paths.push(...p)}
  function stem(x:number,y=0,end=100,sw=t) {
    if (serif) return poly(x-7,y,x+sw+7,y,x+sw+7,y+3,x+sw,y+5,x+sw,end-5,x+sw+7,end-3,x+sw+7,end,x-7,end,x-7,end-3,x,end-5,x,y+5,x-7,y+3);
    if (soft) return `M${x} ${y+5}Q${x} ${y} ${x+5} ${y}L${x+sw} ${y}L${x+sw} ${end-5}Q${x+sw} ${end} ${x+sw-5} ${end}L${x} ${end}Z`;
    return rect(x,y,sw,end-y);
  }
  function bowl(x:number,y:number,rx:number,ry:number) {
    return oval(x,y,rx,ry)+oval(x,y,rx-t,ry-h);
  }
  function shoulder(x:number,w:number) {
    return `M${x} 60Q${x} 26 ${x+w*.56} 26Q${x+w} 26 ${x+w} 56L${x+w} 100L${x+w-t} 100L${x+w-t} 58Q${x+w-t} ${26+h} ${x+w*.46} ${26+h}Q${x+7} ${26+h} ${x+7} 63Z`;
  }
  const dot=(x:number,y:number,r:number)=>speed?rect(x-r,y-r,2*r,2*r):oval(x,y,r);
  const capS=`M78 23L${78-t} 29Q58 ${h-2} 39 ${h-2}Q${t} ${h-2} ${t} 24C${t} 43 80 33 80 71Q80 102 39 102Q6 102 0 76L${t} 69Q${t+2} ${102-h} 40 ${102-h}Q${80-t} ${102-h} ${80-t} 76C${80-t} 57 1 65 1 29Q1 -2 40 -2Q70 -2 78 23Z`;
  const capC=`M96 29L${96-t} 36Q72 ${h-2} 50 ${h-2}C${t+11} ${h-2} ${t} 22 ${t} 50C${t} 78 ${t+11} ${102-h} 50 ${102-h}Q72 ${102-h} ${96-t} 65L96 72Q84 102 50 102C20 102 0 81 0 50C0 19 20 -2 50 -2Q84 -2 96 29Z`;
  switch(c) {
    case " ": return { width: 28, paths:[] };
    case "A": shape(92,poly(0,100,36,0,56,0,92,100,91-t,100,46,serif?10:23,serif?7:t,100),rect(19,65,54,h)); break;
    case "B": shape(80,`M0 0L43 0Q76 0 76 26Q76 42 60 48Q80 52 80 73Q80 100 44 100L0 100ZM${t} ${h}L${t} ${48-h/2}L40 ${48-h/2}Q${77-t} ${48-h/2} ${77-t} 25Q${77-t} ${h} 39 ${h}ZM${t} ${48+h/2}L${t} ${100-h}L42 ${100-h}Q${80-t} ${100-h} ${80-t} 74Q${80-t} ${48+h/2} 42 ${48+h/2}Z`); break;
    case "C": shape(96,capC); break;
    case "D": shape(91,`M0 0L38 0C71 0 91 20 91 50C91 80 71 100 38 100L0 100ZM${t} ${h}L${t} ${100-h}L37 ${100-h}Q${91-t} ${100-h} ${91-t} 50Q${91-t} ${h} 37 ${h}Z`); break;
    case "E":case "F":
      shape(70,stem(0),rect(0,0,70,h),rect(0,45,60,h)); if(c==="E")paths.push(rect(0,100-h,70,h));break;
    case "G": shape(96,capC,rect(52,49,44,h),rect(96-t,49,t,46));break;
    case "H": shape(87,stem(0),stem(87-t),rect(0,50-h/2,87,h));break;
    case "I": shape(t,stem(0));break;
    case "J": shape(65,`M${65-t} 0L65 0L65 67Q65 102 32 102Q0 102 0 69L${t} 69Q${t} ${102-h} 32 ${102-h}Q${65-t} ${102-h} ${65-t} 67Z`);break;
    case "K":case "k": {
      const w=c==="K"?84:68, y=c==="K"?0:28;
      shape(w,stem(0),poly(w,y,w-(serif?10:t+2),y,t-3,51+y*.6,t-3,72+y*.5),poly(w,100,w-t-3,100,22,53+y*.55,38,41+y*.56));break;
    }
    case "L": shape(68,stem(0),rect(0,100-h,68,h));break;
    case "M": shape(106,stem(0,0,100,serif?6:t),stem(106-t),poly(0,0,t+3,0,53,66,103-t,0,106,0,59,95,47,95));break;
    case "N": shape(88,stem(0,0,100,serif?6:t),stem(88-(serif?6:t),0,100,serif?6:t),poly(0,0,t+1,0,88,100,87-t,100));break;
    case "O":case "Q": shape(102,bowl(51,50,51,52));if(c==="Q")paths.push(poly(54,70,54+t,70,104,110,102-t,110));break;
    case "P":case "R":
      shape(78,stem(0),`M0 0L42 0Q78 0 78 32Q78 65 42 65L0 65ZM${t} ${h}L${t} ${65-h}L40 ${65-h}Q${78-t} ${65-h} ${78-t} 32Q${78-t} ${h} 40 ${h}Z`);
      if (c==="R") shape(83,poly(31,57,33+t,57,83,100,80-t,100));break;
    case "S":shape(80,capS);break;
    case "T":shape(82,stem(41-t/2),rect(0,0,82,h));break;
    case "U":case "u": {
      const w=c==="U"?85:70,y=c==="U"?0:28,base=c==="U"?61:67;
      shape(w,`M0 ${y}L${t} ${y}L${t} ${base}Q${t} ${102-h} ${w/2} ${102-h}Q${w-t} ${102-h} ${w-t} ${base}L${w-t} ${y}L${w} ${y}L${w} ${base}Q${w} 102 ${w/2} 102Q0 102 0 ${base}Z`); if(c==="u")paths.push(stem(w-t,28)); break;
    }
    case "V":case "v":case "W":case "w": {
      const double=c==="W"||c==="w",w=(top?69:90)*(double? .91:1),a=w/2;
      const vee=(x:number)=>poly(x,top,x+t,top,x+a,100-t-3,x+w-(serif?7:t),top,x+w,top,x+a+t/2,100,x+a-t/2,100);
      shape(w,vee(0));if(double)shape(w*2-t,vee(w-t));break;
    }
    case "X":case "x": {
      const w=top?69:88;shape(w,poly(0,top,t+3,top,w,100,w-t-3,100),poly(w,top,w-(serif?8:t+3),top,0,100,serif?8:t+3,100));break;
    }
    case "Y":shape(90,poly(0,0,t+3,0,45,44,87-(serif?6:t),0,90,0,45+t/2,60,45+t/2,100,45-t/2,100,45-t/2,60));break;
    case "Z":case "z": {
      const w=top?63:80;
      shape(w,poly(0,top,w,top,w,top+h-1,t+3,100-h,w,100-h,w,100,0,100,0,101-h,w-t-3,top+h,0,top+h));break;
    }
    case "a":case "b":case "d":case "g":case "p":case "q": {
      const l=c==="b"||c==="p", desc=c==="p"||c==="q";
      shape(78,bowl(l?40:38,64,38,38),stem(l?0:78-t,c==="b"||c==="d"?0:28,desc?125:c==="g"?92:100));
      if(c==="g")paths.push(`M${78-t} 85L78 85L78 94Q78 130 38 130Q14 130 3 116L${t} 105Q26 ${130-h} 39 ${130-h}Q${78-t} ${130-h} ${78-t} 94Z`);break;
    }
    case "c":shape(72,transform(capC,(x,y)=>[x*.75,y*.73+27.5]));break;
    case "e":
      shape(73,`M73 70L${t} 70Q${t+2} ${102-h} 39 ${102-h}Q51 ${102-h} 56 ${102-h-8}L71 83Q62 102 38 102C14 102 0 87 0 64C0 42 14 26 37 26Q75 26 73 70ZM${t} ${70-h*.75}L${74-t} ${70-h*.75}Q${72-t} ${26+h} 37 ${26+h}Q${t+3} ${26+h} ${t} ${70-h*.75}Z`);break;
    case "f":shape(48,`M10 100L10 29Q10 -4 48 0L48 ${h}Q${10+t} ${h-1} ${10+t} 29L${10+t} 100Z`,rect(0,32,46,h));break;
    case "h":case "n":case "m": {
      const w=c==="m"?63:71;shape(w,stem(0,top),shoulder(t-7,w-t+7));
      if(c==="m")shape(w*2-t,shoulder(w-7,w-t+7));break;
    }
    case "i":case "j": {
      shape(t,c==="i"?stem(0,28):`M0 28L${t} 28L${t} 99Q${t} 133 -14 128L-14 ${128-h}Q0 ${128-h} 0 97Z`);
      if(!accents.some(m=>m!=="\u0323"&&m!=="\u0327")) paths.push(dot(t/2,8,Math.min(11,t/2+1)));break;
    }
    case "l":shape(t,stem(0,-2));break;
    case "o":shape(76,bowl(38,64,38,38));break;
    case "r":shape(47,stem(0,28),`M${t-5} 59Q${t-6} 26 47 26L47 ${26+t}Q${t} ${26+t} ${t} 70Z`);break;
    case "s":shape(63,transform(capS,(x,y)=>[x*.78,y*.73+27.5]));break;
    case "t":shape(50,rect(0,28,50,h),`M12 10L${12+t} 7L${12+t} 72Q${12+t} ${101-h} 50 ${100-h}L50 100Q12 106 12 74Z`);break;
    case "y":shape(72,`M0 28L${t} 28L37 78L${72-(serif?8:t)} 28L72 28L44 105Q35 133 6 127L6 ${127-h}Q25 ${129-h} 27 99Z`);break;
    case "0": shape(81,bowl(40.5,50,40.5,52));break;
    case "1": shape(49,stem(49-t),poly(0,20,49-t,0,49,0,49,12,3,20+h));break;
    case "2": shape(74,`M0 32Q1 -2 38 -2Q74 -2 74 27Q74 46 51 64L${t+6} ${100-h}L74 ${100-h}L74 100L0 100L0 ${100-h}L39 51Q${74-t} 38 ${74-t} 28Q${74-t} ${h-2} 38 ${h-2}Q${t} ${h-2} ${t} 32Z`);break;
    case "3": shape(76,`M0 27Q4 -2 39 -2Q73 -2 73 25Q73 40 58 48Q76 54 76 72Q76 102 38 102Q4 102 0 73L${t} 70Q${t+1} ${102-h} 38 ${102-h}Q${76-t} ${102-h} ${76-t} 73Q${76-t} ${49+h/2} 35 ${49+h/2}L26 ${49+h/2}L26 ${49-h/2}L37 ${49-h/2}Q${73-t} ${49-h/2} ${73-t} 26Q${73-t} ${h-2} 38 ${h-2}Q${t+2} ${h-2} ${t} 29Z`);break;
    case "4":shape(83,poly(0,63,46,0,51+t,0,51+t,63,83,63,83,63+h,51+t,63+h,51+t,100,51,100,51,63+h,0,63+h)+poly(51,18,18,63,51,63));break;
    case "5":shape(74,`M7 0L70 0L70 ${h}L${t+4} ${h}L${t+2} 36Q29 31 42 31Q74 31 74 65Q74 102 37 102Q4 102 0 74L${t} 71Q${t+1} ${102-h} 38 ${102-h}Q${74-t} ${102-h} ${74-t} 66Q${74-t} ${31+h} 37 ${31+h}Q24 ${31+h} ${t} 58L2 54Z`);break;
    case "6":case "9": {
      const six=`M74 23L${74-t} 28Q52 ${h-2} 41 ${h-2}Q${t} ${h-2} ${t} 43Q25 32 44 32Q78 32 78 66Q78 102 40 102Q0 102 0 54Q0 -2 42 -2Q69 -2 74 23Z`+oval(39,67,39-t,35-h);
      shape(78,c==="6"?six:transform(six,(x,y)=>[78-x,100-y]));break;
    }
    case "7":shape(74,poly(0,0,74,0,74,h,37,100,37-t,100,72-t,h,0,h));break;
    case "8":shape(78,bowl(39,28,35,30),bowl(39,70,39,32));break;
    case "&":shape(94,`M69 23L${69-t} 25Q${69-t} ${h-2} 39 ${h-2}Q${9+t} ${h-2} ${9+t} 23Q${9+t} 33 43 48L94 100L${92-t} 100L21 44Q9 30 9 22Q9 -2 39 -2Q69 -2 69 23Z`,`M75 48L90 48Q78 102 36 102Q0 102 0 75C0 41 ${69-t} 46 ${69-t} 22L69 22C69 52 ${t} 53 ${t} 74Q${t} ${102-h} 38 ${102-h}Q64 ${102-h} 75 48Z`);break;
    case ".":case "·":case ":":case ";":case ",":
      shape(20,dot(10,c==="·"?59:90,10));if(c===":"||c===";") paths.push(dot(10,40,10));if(c===","||c===";")paths.push(poly(8,95,20,90,8,115,0,115));break;
    case "!":shape(20,dot(10,90,10),poly(0,0,20,0,16,70,4,70));break;
    case "?":shape(68,dot(32,90,10),`M0 29Q0 -2 34 -2Q68 -2 68 26C68 51 40 49 40 70L24 70C24 42 ${68-t} 45 ${68-t} 25Q${68-t} ${h-2} 34 ${h-2}Q${t} ${h-2} ${t} 29Z`);break;
    case "'":case "’":case "‘":shape(20,c==="‘"?poly(0,32,20,32,16,0,8,0):poly(0,0,20,0,10,32,2,32));break;
    case "-":case "–":case "—":{const w=c==="-"?38:c==="–"?65:94;shape(w,rect(0,58,w,h));break;}
    case "+":shape(68,rect(0,52,68,14),rect(27,25,14,68));break;
    case "/":shape(44,poly(0,108,32,-5,44,-5,12,108));break;
    case "#":shape(78,rect(0,28,78,10),rect(0,65,78,10),poly(8,100,24,0,35,0,19,100),poly(42,100,58,0,69,0,53,100));break;
    case "(":case ")":{const p="M27 -6L40 -6Q-2 54 40 114L27 114Q-24 54 27 -6Z";shape(40,c==="("?p:transform(p,(x,y)=>[40-x,y]));break;}
    default: throw Error("logo_unsupported_glyph");
  }
  const x=width/2;
  let y=top-9;
  let low="gpqjy".includes(c)?139:111;
  for (const a of accents) {
    switch(a) {
      case "\u0323": paths.push(dot(x,low,6));low+=17;continue;
      case "\u0327": paths.push(poly(x-2,low-11,x+4,low-11,x+2,low-6,x+9,low-1,x+6,low+8,x-6,low+10,x-7,low+4,x+2,low+2));low+=20;continue;
      case "\u0301": paths.push(poly(x-9,y,x+2,y,x+17,y-16,x+1,y-16));break;
      case "\u0300": paths.push(poly(x+9,y,x-2,y,x-17,y-16,x-1,y-16));break;
      case "\u0302":case "\u030c":{
        const dir=a==="\u0302"?1:-1; const yy=dir===1?y:y-15;
        paths.push(poly(x-20,yy,x-8,yy,x,yy-7*dir,x+8,yy,x+20,yy,x+6,yy-15*dir,x-6,yy-15*dir));break;
      }
      case "\u0303":paths.push(`M${x-20} ${y}Q${x-19} ${y-22} ${x} ${y-12}Q${x+12} ${y-6} ${x+13} ${y-16}L${x+20} ${y-16}Q${x+19} ${y+6} ${x} ${y-4}Q${x-12} ${y-10} ${x-13} ${y}Z`);break;
      case "\u0304":paths.push(rect(x-17,y-9,34,9));break;
      case "\u0306":paths.push(`M${x-18} ${y-15}L${x-8} ${y-15}Q${x} ${y-1} ${x+8} ${y-15}L${x+18} ${y-15}Q${x} ${y+14} ${x-18} ${y-15}Z`);break;
      case "\u0307":paths.push(dot(x,y-7,6));break;
      case "\u0308":paths.push(dot(x-11,y-7,6),dot(x+11,y-7,6));break;
      case "\u030a":paths.push(oval(x,y-10,10)+oval(x,y-10,5));break;
      default:throw Error("logo_unsupported_diacritic");
    }
    y-=22;
  }
  return {width,paths};
}

// Six independent mark constructions. Scale and optical weight follow
// the drawing. A name-derived seed selects proportions inside each family.
function emblem(motif:LogoArtSpec["motif"],n:number) {
  const turn=(p:string,theta:number)=>transform(p,(x,y)=>{
    const co=Math.cos(theta),si=Math.sin(theta);
    return [50+(x-50)*co-(y-50)*si,50+(y-50)*co+(x-50)*si];
  });
  const k=n%7;
  switch(motif) {
    case "arch": return [
      `M1 96L1 48C1 -15 99 -15 99 48L99 96L${81-k} 96L${81-k} 48C${81-k} 9 ${19+k} 9 ${19+k} 48L${19+k} 96Z`,
      `M36 96L36 54Q36 36 64 36L64 75Q64 96 36 96Z`
    ];
    case "orbit":return [
      turn(oval(50,50,56,30)+oval(50,50,42,15),-.58-k*.05),
      oval(20+k,16,12),oval(80-k,84,12)
    ];
    case "weave":return Array.from({length:4},(_,i)=>turn(
      `M11 43L11 26Q11 4 33 4L${48+k} 4L${48+k} 21L36 21Q28 21 28 29L28 43Z`,i*Math.PI/2));
    case "fold":return [
      poly(0,92,0,29,49,2,49,36,25,50,25,78),
      poly(31,55,98,17,98,50,31,88),
      poly(58,80,98,57,98,77,58,100)
    ].map(d=>transform(d,(x,y)=>[x+(50-y)*k*.029,y]));
    case "spark": {
      const count=5+n%4;
      return Array.from({length:count},(_,i)=>turn(
        `M50 39Q${13+count*3} 7 50 0Q${87-count*3} 7 50 39Z`,(2*i+.18)*Math.PI/count));
    }
    case "stride":return [
      poly(0,90,31,10,55+k,10,24+k,90),
      poly(34+k,90,57+k,32,81+k,32,58+k,90),
      poly(68+k,90,82+k,55,106+k,55,92+k,90)
    ];
    default:throw Error("logo_invalid_motif");
  }
}
function bounds(paths:string[]) {
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for (const d of paths) for (const m of d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)) {
    const x=Number(m[1]),y=Number(m[2]);
    left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
  }
  if(!Number.isFinite(left+top+right+bottom)||right<=left||bottom<=top) throw Error("logo_invalid_geometry");
  return {left,top,width:right-left,height:bottom-top};
}
function place(paths:string[],left:number,top:number,scale=1) {
  const b=bounds(paths);
  return paths.map(p=>transform(p,(x,y)=>[left+scale*(x-b.left),top+scale*(y-b.top)]));
}
export function renderLogoArt(spec:LogoArtSpec):string {
  const letters=parseName(spec.name);
  const {style,spacing,layout,ink}=spec;
  if(typeof ink!=="string"||!/^#[0-9a-fA-F]{6}$/.test(ink))throw Error("logo_invalid_ink");
  if(!["geometric","kinetic","warm","editorial"].includes(style)||
     !["horizontal","stacked","monogram","symbol"].includes(layout)||
     !["arch","orbit","weave","fold","spark","stride"].includes(spec.motif)||
     !Number.isFinite(spec.seed)||!Number.isFinite(spacing)||spacing< -2||spacing>6)
    throw Error("logo_invalid_parameters");
  const n=Math.abs(Math.trunc(spec.seed))%65536;
  const shear=style==="kinetic"? .18+.015*(n%5):0;
  const stretch=(style==="editorial"? .82:style==="warm"?1.05:style==="kinetic"? .87:1)+.02*(n%4);
  function word(line:Letter[]) {
    const paths:string[]=[];
    let x=0,prev="";
    for(const letter of line) {
      const glyph=draw(letter,style,n);
      const pair=prev+letter.base;
      if(/^(?:[AVW][AVWTY]|T[aeou]|[LY]T|[YV]o|F[ao]|P[ao]|A[wvy])$/.test(pair)) x-=9;
      if(prev===" "||letter.base===" ") x-=4;
      const overhang=letter.accents.length&&/[ijIl]/.test(letter.base)?6:0;
      x+=overhang;
      paths.push(...glyph.paths.map(p=>transform(p,(u,v)=>[(x+u)*stretch+(100-v)*shear,v])));
      x+=glyph.width+overhang+(style==="editorial"?19:style==="warm"?6:style==="kinetic"?7:10)+spacing;
      prev=letter.base;
    }
    return paths;
  }
  let paths:string[];
  if(layout==="monogram"){
    const alpha=letters.filter(l=>/[a-z0-9]/i.test(l.base));
    const initials=letters.filter((l,i)=>/[a-z0-9]/i.test(l.base)&&(!i||!/[a-z0-9]/i.test(letters[i-1].base)));
    const selected=initials.length>=2?[initials[0],initials[initials.length-1]]:[alpha[0]];
    const marks=selected.map(l=>word([{...l,base:l.base.toUpperCase()}]));
    const first=bounds(marks[0]);
    paths=place(marks[0],0,0);
    if(marks.length===2) {
      const drop=style==="kinetic"?-23:style==="editorial"?24:0;
      paths.push(...place(marks[1],first.width+6+spacing,drop));
    }
  } else {
    const split=letters.map((l,i)=>l.base===" "?i:-1).filter(i=>i>0).sort((a,b)=>Math.abs(a-letters.length/2)-Math.abs(b-letters.length/2))[0];
    if(layout==="stacked"&&split!==undefined) {
      const a=word(letters.slice(0,split)),b=word(letters.slice(split+1));
      const u=bounds(a),v=bounds(b);
      const scale=Math.max(.72,Math.min(1.34,u.width/v.width));
      const indent=style==="warm"? .5:style==="kinetic"?1:style==="editorial"? .5:0;
      const w=Math.max(u.width,v.width*scale);
      paths=[...place(a,(w-u.width)*indent,0),...place(b,(w-v.width*scale)*indent,u.height+(style==="warm"?7:14),scale)];
    } else {
      const line=word(letters);
      if(layout==="horizontal")paths=line;
      else {
        const mark=emblem(spec.motif,n),u=bounds(line),v=bounds(mark);
        if(layout==="stacked") {
          const scale=Math.min(1.6,Math.max(.7,u.width*.32/v.width));
          paths=[...place(mark,(u.width-v.width*scale)/2,0,scale),...place(line,0,v.height*scale+24)];
        } else {
          const scale=116/v.height;
          paths=[...place(mark,0,(u.height-116)/2,scale),...place(line,v.width*scale+29,0)];
        }
      }
    }
  }
  // Keep the same production node limit as the production SVG validator.
  // Never truncate a name or remove marks just to fit a row budget.
  const count=paths.join("").match(/[MLCQZ]/g)?.length??0;
  if(count>400) throw Error("logo_path_budget_exceeded");
  const b=bounds(paths);
  const pad=layout==="monogram"?7:10;
  const w=b.width+2*pad,h=Math.max(b.height+2*pad,w/19.9);
  const scale=Math.min(1,4095/w);
  const content=place(paths,pad*scale,(h-b.height)/2*scale,scale)
    .map(d=>`<path fill="${ink}" fill-rule="evenodd" d="${d}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(w*scale)} ${Math.ceil(h*scale)}">${content}</svg>`;
}
