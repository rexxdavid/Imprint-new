import {clientTesting} from "./client-testing";
import {validTestDraft,testProofReady} from "./identity-engine/studio-handoff";
import type {IdentityState} from "./identity-engine/types";
export type OperatorStep={key:"artwork"|"fonts"|"access"|"delivery";label:string;status:"not_started"|"waiting"|"complete";owner:"IMPRINT"|"You";detail:string};
export type OperatorRunStatus={stage?:string;files:boolean;approved:boolean;tested?:boolean;active?:boolean;stopped?:boolean;held?:boolean;readable?:boolean};
export function studioOperatorSteps(state:IdentityState,paid:boolean,run:OperatorRunStatus|null):OperatorStep[]{
 const inspected=state.registration?.inspected===true&&state.reconstruction?.human_inspection?.approved===true;
 const fonts=state.registration?.fontsChecked===true;
 if(clientTesting()){
  const draft=state.registration?.testProof===true&&validTestDraft(state);
  const ready=!!(run&&(run.readable||!run.stopped&&!run.held));
  const finished=run?.readable&&(run.tested||run.approved);
  const waitingOnClient=draft&&!testProofReady(state);
  return [
   {key:"artwork",label:"Artwork check",status:draft||inspected?"complete":state.reconstruction?"waiting":"not_started",
    owner:"IMPRINT",detail:draft?"Your selected artwork passed the automated checks.":inspected?"Your artwork has been reviewed.":
      state.reconstruction?"Your artwork needs a check before Studio.":"This check starts after you choose your logo."},
   {key:"fonts",label:"Typography check",status:draft||fonts?"complete":state.registration?"waiting":"not_started",
    owner:"IMPRINT",detail:draft?"Your selected typefaces and weights passed the automated checks.":fonts?"Your fonts have been reviewed.":
      "IMPRINT checks your typefaces before Studio."},
   {key:"access",label:"Studio access",status:ready?"complete":"waiting",owner:waitingOnClient?"You":"IMPRINT",
    detail:finished?"Your files are available.":ready?"Studio is ready.":run?"Studio is paused. Your work is saved.":
      waitingOnClient?"Confirm your logo and identity to continue.":"Studio opens after you approve your identity."},
   {key:"delivery",label:"Final file checks",status:finished?"complete":run?.files||run?.stage==="verifying"?"waiting":"not_started",
    owner:"IMPRINT",detail:finished?(run.tested?"Your files passed the automated checks for client testing.":"Your files passed final review."):
      run?.held||run?.stage==="failed"?"A check needs attention before delivery.":run?.files||run?.stage==="verifying"?
      "IMPRINT is checking your files.":"File checks start after you approve your applications."}
  ];
 }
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
