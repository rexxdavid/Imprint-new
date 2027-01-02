import { useId } from "react";
import { paint, type ApprovedIllustration } from "../../src/lib/naming-illustration";
import { localIllustration } from "../../src/lib/naming-art-direction";
import type { NamingRound } from "../../src/lib/naming-types";
import IllustrationCanvas from "./IllustrationCanvas";
import { EditorialPlate, plates } from "./EditorialPlate";
import { ImprintFingerprint } from "./ImprintResearchMotion";
import styles from "./naming-art.module.css";

export { ImprintFingerprint, ImprintResearchMotion, ImprintResearchStage } from "./ImprintResearchMotion";

type Brief = Pick<NamingRound, "scope"|"mode"|"evidence"|"language"|"preferences"|"plan">;

export function illustrationOf(round:Brief): ApprovedIllustration {
  return round.plan.illustration ?? localIllustration(round);
}

export function accentFor(round:Brief) {
  const motif=round.plan.hero.art;
  if (round.mode==="cultural") return "#963c21";
  if (motif==="cup") return "#005e58";
  if (motif==="instrument") return "#173f62";
  if (motif==="cake") return "#893536";
  if (motif==="loaf"||motif==="mushroom") return "#29453b";
  const ink=illustrationOf(round).plan?.paletteTokens.find(t=>["berry","ink","plum","ocean","forest","cocoa","teal"].includes(t));
  return ink?paint(ink):"#22241e";
}

function ArtOrFallback({round,className}:{round:Brief;className:string}) {
  const art=illustrationOf(round),motif=round.plan.hero.art;
  if (!round.evidence.length||art.fallback||!art.plan) return <div className={styles.neutral}><ImprintFingerprint paused/></div>;
  // Keep the studio's original detailed illustrations when an exact match is
  // available. New subjects come from the approved vector plan.
  if(plates.has(motif) && (art.source==="local"||["cup","instrument","loaf","cake","mushroom"].includes(motif)))
    return <EditorialPlate className={className} art={motif} warm={round.mode==="cultural"}/>;
  return <IllustrationCanvas className={className} plan={art.plan}/>;
}

export function HeroArt({round, className}:{round:Brief; className?:string}) {
  return <div className={className ?? styles.picture} data-print-target="">
    <ArtOrFallback round={round} className={styles.heroArt+" "+styles.art}/>
  </div>;
}

// A stack of die-cut paper impressions. The initial is a typographic
// celebration of the selection and is never handed off as brand artwork.
const edge=Array.from({length:20},(_,i)=>{
  const a=i*Math.PI/10;
  const at=(d:number,r:number)=>[Math.cos(a+d*Math.PI/10)*r,Math.sin(a+d*Math.PI/10)*r]
    .map(n=>n.toFixed(2)).join(" ");
  return (i===0?"M"+at(0,145):"")+" C"+at(.19,145)+" "+at(.20,160)+" "+at(.5,160)+
    " C"+at(.80,160)+" "+at(.81,145)+" "+at(1,145);
}).join(" ")+"Z";

export function CelebrationScene({name}:{name:string}) {
  const id="name-stamp-"+useId().replace(/:/g,"");
  const initial=name.normalize("NFC").match(/[\p{L}\p{N}]\p{M}*/u)?.[0]??"";
  return <svg viewBox="0 0 444 410" aria-hidden="true" focusable="false" width="100%">
    <defs>
      <path id={id} d={edge}/>
      <path id={id+"-spark"} d="M0 -27C2 -8 5 -3 21 0C5 3 2 8 0 27C-2 8 -5 3 -21 0C-5 -3 -2 -8 0 -27Z"/>
    </defs>
    <g transform="translate(231,183) rotate(-11)" stroke="currentColor" strokeWidth="1.4">
      {Array.from({length:12},(_,i)=>
        <use key={i} href={"#"+id} transform={"translate("+(-2.55*(12-i))+" "+(2.6*(12-i))+")"} fill="var(--paper)"/>)}
      <use href={"#"+id} fill="var(--lime)"/>
      <circle r="132" strokeWidth="1" fill="none"/>
      <circle r="124" strokeDasharray="1 5.09" strokeWidth="2.4" fill="none"/>
      <text textAnchor="middle" x="-4" y="60" fill="currentColor" stroke="none"
        fontFamily="Georgia, 'Times New Roman', serif" fontWeight="bold" fontSize="182" fontStyle="italic">{initial}</text>
    </g>
    <g fill="currentColor">
      <use href={"#"+id+"-spark"} transform="translate(65,60) rotate(5)"/>
      <use href={"#"+id+"-spark"} transform="translate(387,316) scale(1.25) rotate(9)"/>
      <use href={"#"+id+"-spark"} transform="translate(409,278) scale(.55)"/>
      <circle cx="36" cy="91" r="5"/><circle cx="343" cy="350" r="4"/>
    </g>
  </svg>;
}

export default function NamingArt({round}:{round:Brief}) {
  return <HeroArt round={round}/>;
}
