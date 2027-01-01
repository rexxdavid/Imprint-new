// Offline packaging mockups. Only the approved raster and local fonts are used.
// The two ink colours are fixed. Window light and shadows vary across the set.
import sharp from "sharp";
import {localFace} from "../../src/lib/studio-live/studio-type";

export const paper="#FFF3D8", ink="#392317";
const box=(x:number,y:number,w:number,h:number,fill:string,r=0)=>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const path=(d:string,fill:string,opacity=1)=>`<path d="${d}" fill="${fill}" opacity="${opacity}"/>`;
const group=(x:number,y:number,k:number,children:string,angle=0)=>
  `<g transform="translate(${x} ${y}) scale(${k}) rotate(${angle})">${children}</g>`;
const oval=(x:number,y:number,rx:number,ry:number,fill:string,opacity=1)=>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" opacity="${opacity}"/>`;
function gradient(id:string,stops:string[],vertical=false){
  return `<linearGradient id="${id}" x2="${vertical?0:1}" y2="${vertical?1:0}">`+
    stops.map((colour,i)=>`<stop offset="${i/(stops.length-1)}" stop-color="${colour}"/>`).join("")+"</linearGradient>";
}
const defs=gradient("sky",["#FFEDC8","#F4CA90","#C8814A"],true)+
  gradient("top",["#BC7644","#EDA969","#F9D398"],true)+
  gradient("pouch",["#CAA67A","#EFDEC1",paper,"#F8E3BC","#F1D6AC","#E3BD8E","#C59153"])+
  gradient("cream",["#CC9656","#F5D8A1",paper,"#FFFBEF",paper,"#D19A5E"])+
  gradient("roast",["#21130C","#49301F","#633F2C",ink])+
  gradient("bean",["#8C4E2A","#66371C",ink,"#221208"],true)+
  gradient("edge",["#A36336","#D6985A","#B47B3E"],true)+
  '<radialGradient id="shadow"><stop stop-color="#24110A" stop-opacity=".7"/><stop offset="1" stop-color="#341A0C" stop-opacity="0"/></radialGradient>'+
  '<pattern id="seal" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M1 0V5" stroke="#9B5E28" stroke-opacity=".5"/></pattern>';
const jpg=(scene:string,w=1440,h=960)=>sharp(Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}"><defs>${defs}</defs>${scene}</svg>`
)).jpeg({quality:91,chromaSubsampling:"4:4:4"}).toBuffer();
const shadow=(x:number,y:number,w:number,h:number)=>oval(x,y,w,h,"url(#shadow)");
const bean=shadow(3,6,37,22)+oval(0,0,28,17,"url(#bean)")+
  path("M-26 0C-9 -10 7 11 28 -1C9 16 -11 -6 -26 0","#D49353",.72)+
  path("M-20 -8Q-10 -18 5 -13Q-10 -13 -20 -8",paper,.5);
const scatter=group(-30,5,1.13,bean,-23)+group(-74,20,.93,bean,43)+group(26,19,.89,bean,20)+group(7,-27,.88,bean,53);
const room=box(0,0,1440,960,"url(#sky)")+
  oval(966,480,387,387,paper,.62)+box(0,655,1440,305,"url(#top)")+
  path("M0 0H279L0 425ZM352 0H566L0 811V500Z",paper,.31)+
  path("M1440 244L950 960H1116L1440 507Z",ink,.08);
const sunrise=(tone:string,ground:string)=>{
  let bands="";
  for(let i=0;i<5;i++)bands+=box(-158,i*9,316,4,tone);
  return path("M-90 0A90 90 0 0 1 90 0Z",tone)+
    box(-93,-33,186,6,ground)+box(-93,-16,186,6,ground)+bands;
};

export async function draw(logo:Buffer){
  const [title,copy]=await Promise.all([localFace("Fraunces",true),localFace("Atkinson Hyperlegible")]);
  if(!title||!copy)throw Error("Missing approved type");
  function caption(x:number,y:number,text:string,size=22,colour=ink,serif=false,max=700){
    const face=(serif?title:copy)![0],run=face.layout(text);
    const scale=Math.min(size/face.unitsPerEm,max/run.advanceWidth);
    let offset=-run.advanceWidth/2;
    const paths=run.glyphs.map((glyph,i)=>{
      if(!glyph.id)throw Error("Missing approved character");
      const pos=run.positions[i];
      const p='<path transform="translate('+(offset+pos.xOffset)+' '+pos.yOffset+')" d="'+glyph.path.toSVG()+'"/>';
      offset+=pos.xAdvance;
      return p;
    });
    return '<g fill="'+colour+'" transform="translate('+x+' '+y+') scale('+scale+' '+(-scale)+')">'+paths.join("")+'</g>';
  }
  // Remove transparent margins from the 1400x900 studio canvas, never stretch
  // the name or redraw it with a substitute font.
  const png=await sharp(logo).trim({threshold:1}).png().toBuffer();
  const mark=(x:number,y:number,w:number)=>
    `<image x="${x-w/2}" y="${y-w/4}" width="${w}" height="${w/2}" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,${png.toString("base64")}"/>`;
  const pouch=shadow(50,3,299,50)+shadow(0,4,247,24)+
    path("M-184 -608H184L169 -559L188 -525L214 -42L198 0H-191L-214 -37L-188 -525L-171 -560Z","url(#pouch)")+
    path("M181 -602L221 -547L248 -51L199 0L214 -42L188 -525L169 -559Z","url(#edge)")+
    path("M181 -602L210 -539L215 -220L188 -525L169 -559Z",ink,.24)+
    box(-184,-609,368,35,"url(#seal)")+
    path("M-176 -566Q0 -578 171 -566Q0 -562 -176 -566M-182 -530Q-119 -499 -75 -515Q-121 -490 -182 -530",ink,.22)+
    path("M-214 -42L-170 -93L-192 -36L-92 -12L-191 0Z",ink,.12)+
    path("M205 -40L173 -110L157 -80L173 -39L60 -18Z",paper,.38)+
    caption(0,-478,"A B U J A    /    C O F F E E",15)+mark(0,-396,334)+
    group(0,-222,1.11,sunrise(ink,paper))+caption(0,-93,"Whole beans",46,ink,true,331);
  const drip=(large:boolean)=>shadow(46,2,305,41)+shadow(20,1,256,20)+
    path("M-189 -425L-118 -464H256L189 -425Z",paper)+path("M189 -425L256 -464V-34L189 0Z","url(#edge)")+
    box(-189,-425,378,425,ink)+box(-189,-425,378,145,paper)+
    mark(0,-355,323)+group(0,-176,.93,sunrise(paper,ink))+
    caption(0,-52,"Drip bags",large?59:36,paper,true,309)+
    path("M191 -165L256 -201V-194L191 -158ZM191 -148L256 -184V-177L191 -141ZM191 -131L256 -167V-160L191 -124Z",paper,.7);
  const cup=shadow(12,2,228,38)+
    '<path d="M108 -154C230 -188 217 -46 97 -44" stroke="#E6B474" stroke-width="37" fill="none"/>'+
    '<path d="M110 -162C230 -196 217 -54 97 -52" stroke="#FCEBD0" stroke-width="24" fill="none"/>'+
    path("M-147 -206L-125 -42Q-119 16 0 3Q116 14 125 -42L147 -206Z","url(#cream)")+
    oval(0,-206,147,36,paper)+oval(0,-206,135,29,"#B98351")+
    path("M-86 -314H86L64 -183Q0 -170 -64 -183Z","#E7C68D")+
    path("M-86 -314H86L62 -298H-62Z",ink)+
    path("M-64 -284L-154 -258V-142L-135 -139V-222L-66 -236ZM64 -284L154 -258V-142L135 -139V-222L66 -236Z","#FFF9E9")+
    box(-53,-280,106,57,paper,4)+group(0,-248,.25,sunrise(ink,paper))+mark(0,-96,190);
  const packet=shadow(0,0,161,21)+box(-121,-261,242,261,"url(#pouch)",4)+
    box(-121,-261,242,17,"url(#seal)")+box(-121,-17,242,17,"url(#seal)")+
    mark(0,-195,206)+group(0,-103,.6,sunrise(ink,paper))+caption(0,-39,"Drip bags",23,ink,true);
  const pair=group(-186,-42,1,pouch)+group(194,0,.95,drip(true))+group(-282,7,1,scatter);
  const layouts=[
    box(0,0,1440,960,paper)+box(0,0,786,960,"url(#sky)")+
      oval(420,394,325,325,paper,.64)+box(0,647,786,313,"url(#top)")+
      group(365,777,.77,pair)+group(648,831,.71,scatter)+
      mark(1114,149,480)+group(1114,377,1.34,sunrise(ink,paper))+
      box(804,497,636,463,ink)+caption(1122,662,"Before the",75,paper,true)+caption(1122,751,"first bus.",75,paper,true)+
      caption(1122,867,"W H O L E   B E A N S    /    D R I P   B A G S",17,paper),
    box(0,0,1440,960,paper)+box(0,0,1440,723,"url(#top)")+
      oval(1016,407,286,286,paper,.55)+group(941,632,1.08,drip(true))+group(1259,664,.8,cup)+
      group(668,650,.98,packet,-7)+caption(323,248,"One cup",94,ink,true)+caption(323,350,"at a time.",94,ink,true)+
      group(328,527,1.12,sunrise(ink,paper))+mark(333,841,373)+caption(1002,853,"T H E   C O F F E E   B R E A K",26),
    box(0,0,1440,960,ink)+box(36,36,546,888,paper)+mark(309,197,406)+
      group(309,459,1.15,sunrise(ink,paper))+caption(309,669,"Set out for",71,ink,true)+caption(309,751,"tomorrow.",71,ink,true)+
      oval(993,444,340,340,"#8A4829")+group(974,840,.83,pair)
  ];
  const poster=box(-303,-703,606,703,"#A45628")+box(-310,-711,606,703,paper)+
    mark(-7,-583,425)+group(-7,-374,1.51,sunrise(ink,paper))+
    caption(-7,-202,"Whole beans",57,ink,true)+caption(-7,-135,"Drip bags",57,ink,true)+
    caption(-7,-55,"A B U J A    /    C O F F E E",18);
  const card=room+group(454,823,1,poster,-3)+group(1022,839,.69,pair);
  const morning=room+group(614,818,1.14,pouch)+group(963,833,.98,cup)+group(383,833,1.26,scatter)+
    group(697,875,1,bean,51)+group(745,853,.94,bean,-22);
  const filter=(large:boolean)=>room+group(622,785,1.23,drip(large))+
    group(1056,830,1.25,cup)+group(311,839,1.21,packet,-10)+group(855,878,1.03,scatter);
  const close=box(0,0,900,900,"url(#sky)")+oval(495,390,349,349,paper,.5)+
    box(0,684,900,216,"url(#top)")+group(419,765,.93,pair);
  const media=await Promise.all([
    room+group(689,806,1.05,pair)+group(1190,862,.84,cup)+group(310,865,.85,scatter),
    box(0,0,1440,960,"url(#sky)")+group(343,1089,1.91,pouch)+group(1055,973,1.72,drip(true))
  ].map(scene=>jpg(scene)));
  return {media,boards:await Promise.all(layouts.map(s=>jpg(s))),opening:await jpg(close,900,900),
    applications:await Promise.all([morning,filter(false),card].map(s=>jpg(s))),revision:await jpg(filter(true))};
}
