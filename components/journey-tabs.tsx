import React from "react";

type TabTitle = string | {title:string; detail?:string};

// Keep navigation instructions readable at every width.
const fullLabels=new Set(["All three","In use","Layout sketches","Case study","Your story"]);

function initials(title:string):string {
  if(fullLabels.has(title))return title;
  // Treat a proof size as one unit. "64 px reverse" must not become "6PR".
  const size=title.match(/^(\d+\s*px)(?:\s+(.+))?$/i);
  if(size&&!size[2])return title;
  const words=(size?.[2]??title).normalize("NFC").split(/\s+/)
    .map(word=>word.match(/\p{L}\p{M}*|\p{N}+/u)?.[0])
    .filter(Boolean);
  if(!size&&words.length<2)return title;
  return (size?size[1]+" ":"")+words.join("").toUpperCase();
}

/** Shorten only the switcher. Cards, headings and saved data use the full title. */
export function journeyTabs(labels:readonly TabTitle[],{numbered=false}={}){
  const tabs=labels.map(label=>{
    const {title,detail}=typeof label==="string"?{title:label}:label;
    return {title,detail,text:initials(title.trim())};
  });
  const repeats=new Map<string,number>();
  return tabs.map(({title,detail,text},i)=>{
    const number=numbered?String(i+1).padStart(2,"0"):undefined;
    const key=text.toUpperCase();
    // Keep an existing one-word label (e.g. CC) intact when initials collide.
    if(text!==title.trim()&&tabs.some((tab,j)=>j!==i&&tab.text.toUpperCase()===key)){
      const count=(repeats.get(key)??0)+1;
      repeats.set(key,count);
      text+=" "+count;
    }
    const full=(number?number+" ":"")+(detail??title);
    // CSS chooses the visible version at the journey's phone breakpoint.
    // Changing width must never reset the active tab or its keyboard focus.
    const label=text===title?title:<>
      <span data-tab-full="">{title}</span>
      <span data-tab-short="">{text}</span>
    </>;
    return {number,label,compact:text,props:{title,"aria-label":full}};
  });
}
