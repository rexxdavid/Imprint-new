// Synthetic vector outlines. Used only for this offline replay.
const {GlobalFonts, convertSVGTextToPath} = require("@napi-rs/canvas");
const fs = require("node:fs");
const sharp = require("sharp");
const dir = "../work/studio/";
fs.mkdirSync(dir,{recursive:true});
GlobalFonts.registerFromPath("public/fonts/News.ttf","Ileri Serif");
GlobalFonts.registerFromPath("public/fonts/Instrument.ttf","Ileri Sans");
(async()=>{
  for(const [index,font] of ["Ileri Serif","Ileri Sans","Ileri Serif"].entries()){
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="880" height="320" viewBox="0 0 880 320"><text font-family="'+font+'" x="440" y="240" font-size="238" text-anchor="middle" fill="#49251A"'+(index===2?' transform="translate(35) skewX(-11)"':'')+'>Ìlérí</text></svg>';
    // Local test mark, including the requested fine thread at packaging scale.
    const thread='<path fill="none" stroke="#49251A" stroke-width="9" stroke-linecap="round" d="M231 271C300 246 359 276 448 270S570 249 634 269C668 280 666 253 640 259C616 265 641 287 675 272"/>';
    const data = convertSVGTextToPath(Buffer.from(index ? svg : svg.replace("</svg>",thread+"</svg>")));
    if(!data.toString().includes("<path")) throw Error("Missing outlines");
    if(!index) fs.writeFileSync(dir+"ileri.svg",data);
    await sharp(data).png().toFile(dir+"ileri"+(index||"")+".png");
  }
})().catch(e=>{console.error(e);process.exitCode=1});
