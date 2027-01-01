import type {IdentityState} from "./identity-engine/types";
export type OperatorStep={key:"artwork"|"fonts"|"access"|"delivery";label:string;status:"not_started"|"waiting"|"complete";owner:"IMPRINT"|"You";detail:string};
export type OperatorRunStatus={stage?:string;files:boolean;approved:boolean;active?:boolean;stopped?:boolean;held?:boolean;readable?:boolean};
export function studioOperatorSteps(state:IdentityState,paid:boolean,run:OperatorRunStatus|null):OperatorStep[]{
 const inspected=state.registration?.inspected===true&&state.reconstruction?.human_inspection?.approved===true;
 const fonts=state.registration?.fontsChecked===true;
 const ready=!!(paid&&run&&(run.readable||run.active!==false&&!run.stopped&&!run.held));
 const accessDetail=!paid?"Payment has not been confirmed. If you have already paid, confirmation is awaiting review.":
  !run?"Payment is confirmed. Studio setup will continue when the identity reviews are complete.":
  run.readable?"Your approved files are available.":
  run.stopped||run.held?"Studio is paused for review. Your saved work is preserved.":
  run.active===false?"Studio access needs renewal. Your saved work is preserved.":"Payment is confirmed and Studio is ready.";
 return [
  {key:"artwork",label:"Artwork review",status:inspected?"complete":state.reconstruction?"waiting":"not_started",owner:"IMPRINT",detail:inspected?"Your approved master artwork has been checked.":state.reconstruction?"Your master artwork is waiting for visual review.":"This review starts after you choose your logo."},
  {key:"fonts",label:"Typography check",status:fonts?"complete":state.registration?"waiting":"not_started",owner:"IMPRINT",detail:fonts?"The registered fonts have been checked.":"Font files, character coverage and licence details need verification before Studio."},
  {key:"access",label:"Studio access",status:ready?"complete":"waiting",owner:"IMPRINT",detail:accessDetail},
  {key:"delivery",label:"Final file review",status:run?.approved?"complete":run?.files||run?.stage==="verifying"?"waiting":"not_started",owner:"IMPRINT",detail:run?.approved?"Your current files have passed the final review.":run?.files||run?.stage==="verifying"?"Your files are being checked before delivery. A repair hold keeps them here until the issue is resolved.":"Final review starts after your applications are approved and the files are built."}
 ];
}
