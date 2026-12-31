import {exactContrast} from "./colour-math";
import type {PaletteStudy} from "./palette-study";

export type LogoColourOption={id:string;title:string;ink:string;paper:string};

// The selected canvas and ink establish the default and its reverse. For each
// additional pigment, use the stronger of the two grounds already in the palette.
// 4.5 is an internal visibility target for these proofs, not logo certification.
export function logoColourOptions(palette:PaletteStudy|{roles:readonly Pick<PaletteStudy["roles"][number],"role"|"hex">[]}):LogoColourOption[]{
  const [canvas,letter,...extras]=palette.roles;
  const valid=(value:string)=>/^#[0-9a-f]{6}$/i.test(value);
  if(!canvas||!letter||!valid(canvas.hex)||!valid(letter.hex)||exactContrast(canvas.hex,letter.hex)<4.5)return [];
  const options:LogoColourOption[]=[];
  function add(title:string,ink:string,paper:string){
    const id=(ink.slice(1)+"-"+paper.slice(1)).toLowerCase();
    if(!options.some(o=>o.id===id))options.push({id,title,ink,paper});
  }
  add("Primary",letter.hex,canvas.hex);
  add("Reverse",canvas.hex,letter.hex);
  for(const colour of extras){
    if(!valid(colour.hex))continue;
    const onCanvas=exactContrast(colour.hex,canvas.hex),onInk=exactContrast(colour.hex,letter.hex);
    if(Math.max(onCanvas,onInk)<4.5)continue;
    add(colour.role==="support"?"Supporting colour":"Accent",colour.hex,onCanvas>=onInk?canvas.hex:letter.hex);
  }
  return options;
}
