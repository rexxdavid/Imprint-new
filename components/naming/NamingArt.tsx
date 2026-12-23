import type { ApprovedIllustration } from "../../src/lib/naming-illustration";
import { localIllustration } from "../../src/lib/naming-art-direction";
import type { NamingRound } from "../../src/lib/naming-types";
import IllustrationCanvas from "./IllustrationCanvas";
import { ImprintFingerprint, ImprintPrint } from "./ImprintResearchMotion";
import styles from "./naming-art.module.css";

export { ImprintFingerprint, ImprintPrint, ImprintResearchMotion, ImprintResearchStage } from "./ImprintResearchMotion";

type Brief = Pick<NamingRound, "scope"|"mode"|"evidence"|"language"|"preferences"|"plan">;

export function illustrationOf(round:Brief): ApprovedIllustration {
  return round.plan.illustration ?? localIllustration(round);
}

function ArtOrFallback({round, className}:{round:Brief; className?:string}) {
  const art = illustrationOf(round);
  if (art.fallback || !art.plan) return <ImprintFingerprint/>;
  return <IllustrationCanvas className={className} plan={art.plan}/>;
}

export function HeroArt({round, className}:{round:Brief; className?:string}) {
  return <div className={className ?? styles.picture}>
    <div className={styles.printScan}><ImprintPrint scan/></div>
    <ArtOrFallback round={round} className={styles.heroArt+" "+styles.art}/>
  </div>;
}

export function CelebrationScene({round, name}:{round:Brief; name:string}) {
  const art = illustrationOf(round);
  const accent = art.plan?.paletteTokens[0] ? undefined : "#22241e";
  return <div className={styles.scene} aria-hidden="true" style={{["--art" as string]: art.fallback ? "#22241e" : undefined}}>
    <div className={styles.sceneArt}><ArtOrFallback round={round} className={styles.art}/></div>
    <div className={styles.pack}><div className={styles.bag}>
      <small>{round.scope.subcategory}</small>
      <b>{name}</b>
      <i/>
      <small>{round.scope.market || "Everyday"}</small>
    </div></div>
    <svg className={styles.rays} viewBox="0 0 100 90" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round">
      <path d="M34 12l22 31M10 54l27 9M81 3l-3 28"/>
    </svg>
    {accent ? null : null}
  </div>;
}

export default function NamingArt({round}:{round:Brief}) {
  return <HeroArt round={round}/>;
}
