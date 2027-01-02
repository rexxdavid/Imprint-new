"use client";

import { useEffect, useState } from "react";
import NamingStudio from "../../components/naming/NamingStudio";
import type { NamingView } from "../../src/lib/naming-types";

const industries = ["coffee","bakery","skincare","architecture","fashion","fintech","telescope","piano","sensor","weddingbakery","yoruba","missing","mushroom"] as const;
const screens = ["brief","research","review","story","finalist","congrats"] as const;

export default function NamingPreview({industry,screen,view,result,shot}:{industry:string;screen:string;view:NamingView;result?:NamingView;shot:boolean}) {
  useEffect(()=>{
    const open=()=>document.querySelector<HTMLButtonElement>("[data-testid='naming-idea-0'] button");
    if(screen==="story") open()?.click();
    if(screen==="finalist"){
      open()?.click();
      requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>("[data-testid='naming-choose-0']")?.click());
    }
  },[screen]);
  const [replay,setReplay]=useState(0);
  return <main style={{background:"#fffefa",minHeight:"100svh"}}>
    {!shot && <div style={{display:"flex",gap:8,flexWrap:"wrap",padding:"12px 5vw"}}>
      {result&&<button onClick={()=>setReplay(n=>n+1)}>Replay research</button>}
      {industries.map(id=><a key={id} href={"/naming-preview?industry="+id+"&screen="+screen}>{id}</a>)}
      {screens.map(id=><a key={id} href={"/naming-preview?industry="+industry+"&screen="+id}>{id}</a>)}
    </div>}
    <NamingStudio key={industry+"-"+screen+"-"+replay} endpoint="/api/preview" initial={view} previewResult={result} onClose={()=>{window.location.href="/naming-preview?industry="+industry+"&screen=brief"}}/>
  </main>;
}
