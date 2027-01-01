// Fresh creative directions for the offline Dawnfold exercise. Draw from
// installed font outlines so no host font or network access is required.
const {create}=require("fontkit");
const fs=require("node:fs");
const path=require("node:path");
const sharp=require("sharp");
const out=path.resolve(__dirname,"../../../work/dawnfold/studio");
const faces=path.resolve(__dirname,"../../node_modules/@fontsource");
fs.mkdirSync(out,{recursive:true});

function word(text,family,weight,style,size,x,y,tracking){
  const face=create(fs.readFileSync(path.join(faces,family,"files",family+"-latin-"+weight+"-"+style+".woff2")));
  const run=face.layout(text),scale=size/face.unitsPerEm;
  let pos=-(run.advanceWidth*scale+(run.glyphs.length-1)*tracking)/2;
  const shapes=run.glyphs.map((glyph,i)=>{
    if(!glyph.id)throw Error("Missing local outline");
    const {xOffset,yOffset,xAdvance}=run.positions[i];
    const contour='<path transform="translate('+(pos+xOffset*scale)+' '+(-yOffset*scale)+') scale('+scale+' '+(-scale)+')" d="'+glyph.path.toSVG()+'"/>';
    pos+=xAdvance*scale+tracking;
    return contour;
  });
  return '<g transform="translate('+x+' '+y+')">'+shapes.join("")+'</g>';
}
const directions=[
  // The sunrise occupies the natural space above the lower-case w.
  word("Dawnfold","fraunces",700,"normal",240,700,523,-3)+
    '<path d="M452 351a96 96 0 0 1 192 0Z"/><rect x="354" y="362" width="388" height="17" rx="8.5"/>',
  // A slim, folded paper filter doubles as an underline.
  word("DAWNFOLD","atkinson-hyperlegible",700,"normal",212,700,442,3)+
    '<path d="M159 488h463l58 57h-33l-35-34H159zm500 0h582v23H789l-76 74z"/>',
  // Stacked bag stamp, for the narrow face of an individual serving.
  word("Dawn","fraunces",800,"italic",307,700,351,-7)+
    word("fold","fraunces",800,"italic",307,700,605,-6)+
    '<path d="M312 491h87l-8 19H304zM1024 491h87l-8 19h-87z"/>'
];
(async()=>{
  for(const [i,drawing] of directions.entries()){
    const source='<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="768" viewBox="0 0 1400 768"><rect width="1400" height="768" fill="white"/><g fill="black">'+drawing+'</g></svg>';
    const file=path.join(out,"dawnfold"+(i||"")+".png");
    await sharp(Buffer.from(source)).png().toFile(file);
    const {info}=await sharp(file).trim().toBuffer({resolveWithObject:true});
    if(info.width>=1400||info.height>=768||info.width<500)throw Error("Invalid sketch bounds");
    console.log(path.basename(file),info.width,info.height);
  }
})().catch(error=>{console.error(error);process.exitCode=1});
