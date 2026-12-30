import type { AvaDisposition, AvaMaterialContext } from "../src/lib/ava-materials";

export const fields = {
  name:["Brand name","Type the name you use","What should we do with this name?","Save name"],
  logo:["Logo","Upload an image or a PDF","What should we do with this logo?","Save logo"],
  colours:["Colours","Pick colours or add codes","How should we use these colours?","Save colours"],
  typography:["Fonts","Type the names of your fonts","How should we use these fonts?","Save fonts"],
  other:["Other materials","Guidelines, packaging or inspiration","How should we use this material?","Save material"],
} as const;
export type Key = keyof typeof fields;
export const keys = Object.keys(fields) as Key[];
export type Material = {
  value:string;
  disposition:AvaDisposition;
  preserve:string;
  uploads:File[];
  reference:string;
  inspiration:boolean;
};
export type IntakeDraft = Partial<Record<Key, Material>>;
export const emptyMaterial = (key:Key):Material => ({
  value:"", disposition:key==="other"?"undecided":"keep", preserve:"",
  uploads:[], reference:"", inspiration:key==="other",
});
export function colourCode(text:string) {
  const value=text.trim().replace(/^#/,"");
  return /^[\da-f]{6}$/i.test(value) ? "#"+value.toUpperCase() : null;
}

export function referenceLink(text: string) {
  try {
    const url = new URL(text);
    const host = url.hostname;
    if (text.length > 300 || text.includes("@") || !/^https:\/\//i.test(text) || /[?#\\\s]/.test(text) || /[:@]/.test(text.split("/")[2]) ||
        url.username || url.password || url.port || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host) ||
        /(?:^|\.)(?:localhost|local|internal|lan|home|corp|\d+)$/i.test(host)) return null;
    return text;
  } catch { return null; }
}

// Material drafts stay in memory. The existing editor owns the explicit save,
// multipart requests and per-file consent. A filename must never become a note.
export function editorDraft(input:IntakeDraft) {
  const rows:(AvaMaterialContext["assets"][number] & {file?:File})[]=[];
  const references:AvaMaterialContext["references"]=[];
  for(const kind of keys){
    const item=input[kind];
    if(!item)continue;
    const {value,disposition,preserve,reference,inspiration,uploads}=item;
    const note=[
      inspiration?"Inspiration only.":"",
      value.trim(),
      disposition==="refine"&&preserve.trim()?"Keep "+preserve.trim():"",
    ].filter(Boolean).join(" ");
    if(reference)references.push({url:reference,admire:note,avoid:""});
    if(uploads.length){
      for(const file of uploads)rows.push({kind,disposition,note,file});
    } else if(!reference||!inspiration)rows.push({kind,disposition,note});
  }
  return {rows,references};
}
