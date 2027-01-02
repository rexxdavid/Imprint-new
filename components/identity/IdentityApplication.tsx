"use client";

import {useState,type CSSProperties,type ReactNode} from "react";
import {directionIllustration} from "../../src/lib/direction-illustration";
import {DirectionDrawing} from "../DirectionDrawing";
import type {LogoBrief} from "../../src/lib/identity-engine/logo-contract";
import type {CaseRecord, Choice, TypePreference} from "../../src/lib/identity-engine/logo-case";
import type {PaletteStudy} from "../../src/lib/identity-engine/palette-study";
import type {LogoColourOption} from "../../src/lib/identity-engine/logo-colour";
import {LogoColourArt} from "./LogoColourArt";
import {typeSampleText} from "../../src/lib/identity-engine/type-specimens";
import {PreviewPicks} from "./IdentitySpread";
import s from "./identity-application.module.css";
import ui from "./identity-spread.module.css";

const cue=(brief:LogoBrief)=>directionIllustration(brief.business,[brief.positioning,brief.business,brief.audience].join(" "));
function application(brief:LogoBrief){
  const subject=cue(brief);
  if(subject==="sharing"||subject==="origin"||subject==="salt")return "Wrapper";
  if(subject||/\b(box|boxes|packaging|pack|mailer|cartons?)\b/i.test(brief.use))return "Box";
  return "Stationery";
}
export function applicationLabel(brief:LogoBrief){
  const surface=application(brief);
  return surface==="Wrapper"?"On pack":surface==="Box"?"On box":"In use";
}
function chocolate(brief:LogoBrief){
  const text=brief.business+" "+brief.use;
  const weight=Array.from(text.matchAll(/\b(\d+)\s*g\b/gi),m=>m[1]+" g");
  return {salt:/\bsea salt\b/i.test(text),percent:text.match(/\d+(?:\.\d+)?%/)?.[0],weight,
    label:/\bdark chocolate\b/i.test(text)?"DARK CHOCOLATE":"CHOCOLATE",
    origin:/\bOndo\b/i.test(text)&&/\bLagos\b/i.test(text)?"ONDO  ·  LAGOS":brief.name};
}
export function BriefArtwork({brief}:{brief:LogoBrief}){
  const subject=cue(brief);
  const {salt,percent,weight,label,origin}=chocolate(brief);
  return <div className={s.idArt+" "+s.conceptArt} aria-hidden="true">
    {subject&&application(brief)==="Wrapper"?<div className={s.idStill}>
      <div className={s.deskSlip}><span>{origin}</span><strong>{salt?<>Sea<br/>Salt</>:brief.name}</strong><em>{percent} {label}</em></div>
      <div className={s.proto}><div className={s.chocBar}>{Array.from({length:12},(_,i)=>
        <i key={i} className={s.chunk}><b/>{i%3===1&&<u/>}</i>)}</div><div className={s.protoFoil}/>
        <div className={s.protoBand}><b>{percent?<>{percent.slice(0,-1)}<span>%</span></>:brief.name.slice(0,1)}</b><div>{salt?"SEA SALT":label}<span>{weight[0]}</span></div></div>
      </div><div className={s.idToken}><DirectionDrawing subject={subject}/></div>
    </div>:subject?<div className={s.toyBrief}><DirectionDrawing subject={subject}/><div className={s.idNotelet}><span>{brief.name}</span></div></div>:
      <Stationery name={brief.name} mark={null} line={brief.name}/>}
  </div>;
}
function Stationery({name,mark,line}:{name:string;line:string;mark:ReactNode}){
  return <><div className={s.letterhead}><div className={s.brandArea}>{mark}</div><strong>{line}</strong><i/><i/><i/></div>
    <div className={s.identityCard}>{name}</div></>;
}
type Pair=Pick<TypePreference,"body"|"display"|"weight">;
function Application({brief,mark,poster,line,pair,ink,paper,accent,copy}:{
  brief:LogoBrief;mark:ReactNode;poster?:boolean;line:string;copy?:string;pair?:Pair;ink?:string;paper?:string;accent?:string;
}){
  const kind=application(brief),{salt,weight,label,origin,percent}=chocolate(brief);
  const title=line.trim()||brief.name;
  const props={"--ii":ink,"--ip":paper,"--ia":accent??ink,"--display":pair&&'"'+pair.display+'"',"--body":pair&&'"'+pair.body+'"',"--weight":pair?.weight,"--spacing":pair?.display==="Newsreader"?"-.052em":undefined,"--len":Math.max(20,Array.from(title).length)} as CSSProperties;
  const face=<div className={s.brandArea}>{mark}</div>;
  if(poster)return <div className={s.idArt+" "+s.typePoster} style={props}>
    <div className={s.posterIn}>
      <div className={s.posterTop}><div className={s.idGraph}>{mark}</div><span>{kind==="Wrapper"?origin:brief.name}</span></div>
      <div className={s.posterMiddle}><div className={s.posterHeadline}>{title}</div><p>{copy??brief.business}</p></div>
      <div className={s.posterBottom}><b>{kind==="Wrapper"?percent:brief.name}</b><span>{kind==="Wrapper"?label:null}</span><i/><b>{kind==="Wrapper"?weight[0]:null}</b></div>
    </div>
  </div>;
  function wrapper(mini:boolean){
    return <div className={s.wrapped+" "+(mini?s.miniature:s.fullBar)}>
      <div className={s.paperWrap}><span className={s.wt}><i/>{origin}<i/></span>{face}
        <div className={s.packType}>{salt?"Sea Salt":brief.name}</div>
        <div className={s.packDetail}>{percent} {label}</div>
        <div className={s.packEnd}><span>{weight.length>1?(mini?"MINI":"SHARE"):brief.name}</span><span>{weight[mini?1:0]}</span></div>
      </div>
    </div>;
  }
  return <div style={props} className={s.idArt+" "+(kind==="Wrapper"?s.cocoaSet:s.idBoxSet)+(!ink?" "+s.pale:"")}>
    {kind==="Wrapper"?<div className={s.packPhoto}>{wrapper(false)}{weight.length>1&&wrapper(true)}</div>:
      kind==="Box"?<div className={s.dispatch}><div className={s.tape}/><div className={s.boxTop}><span>THIS WAY UP ↑</span><span>01 / 01</span></div>{face}
        <div className={s.boxLine}><strong>{title}</strong><span>{brief.name}</span></div><span className={s.thumb}/></div>:
      <Stationery name={brief.name} line={title} mark={mark}/>}
  </div>;
}
export function LogoInUse({brief,source}:{brief:LogoBrief;source:string}){
  return <Application brief={brief} line={brief.positioning||brief.name} mark={<img src={source} alt={brief.name}/>}/>;
}
export function ApplicationPreview({record,choice,pair,line,palette,treatment,confirmed}:{
  record:CaseRecord;choice:Choice;pair:Pair;line:string;palette?:PaletteStudy;treatment?:LogoColourOption;confirmed?:boolean;
}){
  const {brief}=record;
  const [view,setView]=useState<"poster"|"use"|"logo">(treatment?(confirmed?"use":"logo"):"poster");
  const [canvas,letter,accent]=palette?.roles??[];
  const ink=treatment?.ink??letter?.hex,paper=treatment?.paper??canvas?.hex;
  const use=["use",application(brief)] as const;
  const master=record.book[choice.index][choice.version].development?.master;
  const mark=!ink&&master?<img src={master} alt={brief.name+" · approved logo"}/>:<LogoColourArt record={record} choice={choice} ink={ink??"#1b1a18"}/>;
  const copy=brief.business?.trim()&&brief.business.length<=170&&brief.business.trim()!==line.trim()
    ?brief.business.trim():typeSampleText(brief,record.study!.directions[choice.index]);
  return <div data-testid="identity-specimen" data-logo-index={choice.index} data-logo-version={choice.version}>
    <div data-testid={treatment?"review-logo-colour":undefined} data-ink={ink} data-paper={paper}>
      {view==="logo"?<div className={ui.face} style={{background:paper}}>{mark}</div>:
        <Application brief={brief} copy={copy} line={line} pair={pair} ink={ink} paper={paper} accent={accent?.hex} poster={view==="poster"} mark={mark}/>}
    </div>
    {!confirmed&&<PreviewPicks active={view} set={setView} options={treatment?[use,["logo","Logo"]]:palette?[use,["poster","Poster"]]:[["poster","In use"],use]}/>}
  </div>;
}
