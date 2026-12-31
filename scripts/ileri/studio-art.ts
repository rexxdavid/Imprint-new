// Synthetic test compositions, rendered offline. The wordmark is the same
// transparent raster as the identity fixture, scaled with a locked aspect ratio.
import sharp from "sharp";
import {GlobalFonts,convertSVGTextToPath} from "@napi-rs/canvas";
GlobalFonts.registerFromPath("public/fonts/News.ttf","Ileri Serif");
GlobalFonts.registerFromPath("public/fonts/Instrument.ttf","Ileri Sans");

export const paper="#F6EFE3",ink="#49251A",accent="#AA542A";
const rect=(x:number,y:number,w:number,h:number,fill:string,r=0)=>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const caption=(x:number,y:number,text:string,size=22,colour=ink,serif=false)=>
{
  const label=`<text x="${x}" y="${y}" font-family="${serif?"Ileri Serif":"Ileri Sans"}" font-size="${size}" fill="${colour}" text-anchor="middle" letter-spacing="${serif?-1:1.8}">${text}</text>`;
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="960">'+label+'</svg>';
  const outline=convertSVGTextToPath(Buffer.from(svg)).toString().split(/<svg [^>]*>/)[1]?.split("</svg>")[0];
  if(!outline?.includes("<path")||outline.includes("<text"))throw Error("Missing local label outlines");
  return outline;
};
const group=(x:number,y:number,k:number,children:string,angle=0)=>
  `<g transform="translate(${x} ${y}) scale(${k}) rotate(${angle})">${children}</g>`;
const amber="url(#amber)",cap="url(#cap)",weave="url(#linen)";
function gradient(name:string,colours:string[],vertical=false){
  return `<linearGradient id="${name}" x2="${vertical?0:1}" y2="${vertical?1:0}">${colours.map(
    (c,i)=>`<stop offset="${i/(colours.length-1)}" stop-color="${c}"/>`).join("")}</linearGradient>`;
}
const defs=gradient("amber",["#2D130C","#723711","#C77224","#B35717","#81400C","#77320A","#421509","#270F07","#4B1C05"]) +
  gradient("cap",["#1D120F","#392920","#533C30","#35241A","#261811","#170D0A"])+
  gradient("cloth",["#BF9B7D",paper,"#F8EACF","#FCEBCD","#D8B994","#A28265"])+
  gradient("wall",["#F6E7CE","#EAD2B2","#C79468"],true)+
  gradient("sun",["#FADEAA","#BE6331","#94401E"],true)+
  '<pattern id="linen" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M1 0V6M0 2H6" stroke="#8B5A34" stroke-opacity=".24"/><path d="M4 0V6M0 5H6" stroke="#FFF4D3" stroke-opacity=".42"/></pattern>'+
  '<pattern id="rib" width="5" height="2" patternUnits="userSpaceOnUse"><path d="M1 0V2" stroke="#DDA874" stroke-opacity=".24"/></pattern>';
function svg(w:number,h:number,body:string){
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}"><defs>${defs}</defs>${body}</svg>`);
}
const jpg=(scene:string,w=1440,h=960)=>sharp(svg(w,h,scene)).jpeg({quality:91,chromaSubsampling:"4:4:4"}).toBuffer();

export async function draw(logo:Buffer){
  const mark=(x:number,y:number,w:number)=>
    `<image x="${x-w/2}" y="${y-w/3}" width="${w}" height="${w*2/3}" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,${logo.toString("base64")}"/>`;
  function label(w:number,h:number,line:string){
    return rect(-w/2,0,w,h,"url(#cloth)")+rect(-w/2,0,w,h,weave)+mark(0,h*.36,Math.min(w*.64,h*.88))+
      caption(0,h*.84,line,line.length<10?18:15);
  }
  const bottle=
    '<path d="M-54 -530V-470C-54 -440 -130 -465 -130 -370V-36Q-130 0 -94 0H94Q130 0 130 -36V-370C130 -465 54 -440 54 -470V-530Z" fill="url(#amber)"/>'+
    rect(-70,-609,140,125,cap,12)+rect(-67,-605,134,115,"url(#rib)",12)+
    '<path d="M-90 -381Q-88 -410 -52 -418M-96 -358V-68" fill="none" stroke="#FFDA94" opacity=".48" stroke-linecap="round" stroke-width="9"/>'+
    rect(-116,-36,232,17,"#34150C",8)+group(0,-326,1,label(260,248,"BODY OIL"));
  const balm=rect(-173,-234,346,234,amber,29)+rect(-178,-290,356,87,cap,15)+
    rect(-176,-286,352,76,"url(#rib)",13)+rect(-162,-26,324,14,"#381B10",6)+
    group(0,-185,1,label(346,145,"SHEA-BAOBAB BALM"));
  const shadow=(width:number)=>`<ellipse cx="${width*.38}" cy="0" rx="${width*.94}" ry="24" fill="#511A0D" opacity=".23"/>`;
  const jar=group(179,8,.98,shadow(350)+balm);
  const pair=group(-147,-35,1,shadow(275)+bottle)+jar;
  const light='<path fill="#FFE2A9" opacity=".25" d="M95 0H360L0 490V120ZM430 0H850L117 960H0V575Z"/>';
  const room=rect(0,0,1440,960,"url(#wall)")+rect(0,692,1440,268,"#CF9B72")+light;
  const band=group(0,625,1,rect(0,0,1540,248,"#EFE0BE")+rect(0,0,1540,248,weave),6);
  const hero=room+band+group(677,810,1.06,pair);
  const close=rect(0,0,900,900,"url(#sun)")+light+group(403,865,1.17,pair);
  const layouts=[
    rect(0,0,1440,960,paper)+rect(0,0,784,960,"url(#wall)")+rect(0,661,784,299,"#BC774C")+group(335,803,.96,pair)+
      rect(801,0,639,387,paper)+mark(1120,185,421)+
      rect(801,404,639,329,accent)+caption(1120,549,"Give yourself",66,paper,true)+caption(1120,617,"a moment.",66,paper,true)+
      rect(801,750,638,210,"#EDD8B8")+rect(801,750,638,210,weave)+caption(1120,864,"BODY OIL    /    SHEA-BAOBAB BALM",20),
    rect(0,0,1440,960,paper)+rect(0,0,1440,680,"url(#sun)")+light+group(1240,654,.85,shadow(350)+balm)+
      group(929,632,.9,shadow(275)+bottle)+
      caption(426,267,"A little light",103,paper,true)+caption(426,379,"before the day.",103,paper,true)+
      rect(0,680,1440,280,weave)+mark(269,815,313)+caption(801,820,"THE MORNING PAIR")+
      [ink,accent,"#DAAB63"].map((c,i)=>`<circle cx="${1110+i*102}" cy="820" r="42" fill="${c}"/>`).join(""),
    rect(0,0,1440,960,ink)+rect(37,37,527,886,paper)+rect(37,37,527,886,weave)+mark(302,225,338)+
      caption(300,582,"At the close",63,ink,true)+caption(300,650,"of the day.",63,ink,true)+caption(300,800,"BODY CARE",19)+
      '<circle cx="979" cy="449" r="337" fill="#A4532D"/>'+group(960,826,1.03,pair)
  ];
  const card=(revised:boolean)=>room+group(466,476,1,
    rect(-330,-331,660,774,"#AE724C")+rect(-338,-345,660,774,paper)+mark(-8,-186,342)+
    rect(-338,-52,660,321,"#E7C49C")+rect(-338,-52,660,321,weave)+
    caption(-8,65,"Body oil",49,ink,true)+caption(-8,171,"Shea-baobab balm",revised?67:38,ink,true)+
    caption(-8,360,"PORT HARCOURT",19),-3)+group(1070,831,.89,pair);
  const wrap=rect(0,0,1440,960,"#C5804B")+light+group(756,485,1,
    rect(-511,-332,1078,763,"#864729")+rect(-541,-361,1078,763,"#D7AE80")+rect(-520,-340,1036,718,"#9F612D")+
    rect(-499,-320,995,673,"#E0BF95")+rect(-499,-320,995,673,weave)+
    group(-484,-303,1,rect(0,0,303,640,paper)+mark(151,160,235)+caption(151,365,"For you.",59,ink,true)+caption(151,534,"BODY CARE",19))+
    group(8,320,.93,bottle)+group(305,180,.9,balm),-5);
  const media=await Promise.all([
    room+band+group(691,857,1.23,pair),
    rect(0,0,1440,960,"url(#wall)")+group(806,944,2.4,pair),
    rect(0,0,1440,960,ink)+rect(603,0,837,960,"url(#sun)")+group(933,820,1.12,pair)+
      caption(300,404,"A moment",99,paper,true)+caption(300,521,"to yourself.",99,paper,true)
  ].map(scene=>jpg(scene)));
  return {media,boards:await Promise.all(layouts.map(s=>jpg(s))),opening:await jpg(close,900,900),
    applications:await Promise.all([hero,card(false),wrap].map(s=>jpg(s))),revision:await jpg(card(true))};
}
