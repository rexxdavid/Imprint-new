export type NamingMode = "open" | "cultural";
export type NamingIdea = { name:string; say:string; meaning:string; story:string; why:string; line:string; quote:string; risk:string; tone?:string };
export type NamingHero = { subject:string; title:string; emphasis:string; scenario:string; art:string; palette:"forest"|"clay"|"plum"|"ocean"|"ink"|"berry" };
export type NamingSource = { brand:string; sector:string; principle:string; url:string };
export type NamingPlan = {hero:NamingHero; groups:string[]; insight:string; crossover:string};
export type NamingPreferences = {freedom:"close"|"inspired"|"surprise"; styles:string[]; target:"business"|"product"|"service"|"collection"|"unsure"; notes:string};
export type NamingBrief = {preferences?:NamingPreferences;mode:NamingMode; language:string; evidence:string[]; sources:NamingSource[]};
export type NamingRound = NamingBrief & {plan:NamingPlan; ideas:NamingIdea[]; saved:number[]; ratings:Record<string,number>};
export type NamingChoice = {mode:NamingMode; index:number};
export type NamingView = {
  revision:number; canGenerate:boolean; evidence:string[]; language:string;
  history?:NamingRound[]; rounds:Partial<Record<NamingMode,NamingRound>>; finalist:NamingChoice|null;
  progress:null | {mode:NamingMode; step:number; total:number; busy:boolean; evidence:string[]; language:string};
};
export type NamingAction =
  | {action:"restore";index:number}
  | {action:"start";intent?:"more"|"refine";preferences?:NamingPreferences;mode:NamingMode; language:string; include:number[]; consent:true}
  | {action:"advance";consent:true}
  | {action:"cancel"}
  | {action:"review";mode:NamingMode;saved:number[];ratings:Record<string,number>}
  | {action:"confirm";mode:NamingMode;index:number}
  | {action:"reopen"};
