import type { CSSProperties } from "react";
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

export function CelebrationScene({round,name}:{round:Brief;name:string}) {
  const motif=round.plan.hero.art;
  const surface=motif==="cup"||motif==="loaf"?"bag":motif==="cake"||motif==="mushroom"||motif==="crate"?"box":"ticket";
  const size=Math.max(4.8,Math.min(10,77/Math.max(1,...name.split(/\s+/).map(w=>Array.from(w.normalize("NFC")).length))));
  return <div className={styles.scene} aria-hidden="true" style={{"--art":accentFor(round),"--type-size":size+"cqw"} as CSSProperties}>
    <div className={styles.sceneArt}><ArtOrFallback round={round} className={styles.art}/></div>
    <div className={styles.pack} data-surface={surface}><div className={styles.bag}>
      {round.scope.subcategory.length<34&&<small>{round.scope.subcategory}</small>}
      <b dir="auto">{name}</b><i/>
      {round.scope.market.length<28&&<small>{round.scope.market}</small>}
    </div></div>
    <svg className={styles.rays} viewBox="0 0 100 90" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round">
      <path d="M34 12l22 31M10 54l27 9M81 3l-3 28"/>
    </svg>
  </div>;
}

export default function NamingArt({round}:{round:Brief}) {
  return <HeroArt round={round}/>;
}
