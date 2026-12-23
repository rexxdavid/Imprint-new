import type { ApprovedIllustration } from "../../src/lib/naming-illustration";
import { localIllustration } from "../../src/lib/naming-art-direction";
import type { NamingRound } from "../../src/lib/naming-types";
import IllustrationCanvas from "./IllustrationCanvas";
import { ImprintPrint } from "./ImprintResearchMotion";
import styles from "./naming-art.module.css";

export { ImprintFingerprint, ImprintPrint, ImprintResearchMotion, ImprintResearchStage } from "./ImprintResearchMotion";

type Brief = Pick<NamingRound, "scope"|"mode"|"evidence"|"language"|"preferences"|"plan">;

export function illustrationOf(round:Brief): ApprovedIllustration {
  return round.plan.illustration ?? localIllustration(round);
}

export function HeroArt({round, className}:{round:Brief; className?:string}) {
  const art = illustrationOf(round);
  return <div className={className ?? styles.picture}>
    <div className={styles.printScan}><ImprintPrint scan/></div>
    <IllustrationCanvas className={styles.heroArt+" "+styles.art} layers={art.composition.layers}/>
  </div>;
}

export function CelebrationScene({round, name}:{round:Brief; name:string}) {
  const art = illustrationOf(round);
  const direction = round.scope;
  return <div className={styles.scene} aria-hidden="true" style={{["--art" as string]: art.composition.palette.accent}}>
    <IllustrationCanvas className={styles.sceneArt+" "+styles.art} layers={art.composition.layers}/>
    <div className={styles.pack}><div className={styles.bag}>
      <small>{direction.subcategory}</small>
      <b>{name}</b>
      <i/>
      <small>{direction.market || "Everyday"}</small>
    </div></div>
    <svg className={styles.rays} viewBox="0 0 100 90" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round">
      <path d="M34 12l22 31M10 54l27 9M81 3l-3 28"/>
    </svg>
  </div>;
}

export default function NamingArt({round}:{round:Brief}) {
  return <HeroArt round={round}/>;
}
