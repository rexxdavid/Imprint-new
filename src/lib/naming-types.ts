export type NamingMode = "open" | "cultural";
export type NamingScope={subcategory:string;businessModel:string;market:string;job:string;price:string;priceUnset?:boolean;balance:"regional"|"balanced"|"global";audience:string;channels:string;character:string;avoid:string;marksRequired:boolean};
export type NamingIdea = {
  name:string; say:string; meaning:string; story:string; why:string; line:string; quote:string; risk:string;
  origin?:string; idea?:string; tone?:string; screening?:string[]; links?:{title:string;url:string}[]; domains?:string[];
  critic?:{mean:number;scores:number[];read:string;sentence:string;tradeoff:string};
};
export type NamingHero = { subject:string; title:string; emphasis:string; scenario:string; art:string; palette:"forest"|"clay"|"plum"|"ocean"|"ink"|"berry" };
export type NamingSource = { brand:string; sector:string; principle:string; url:string };
export type NamingPlan = {hero:NamingHero; groups:string[]; collectionSizes?:number[]; insight:string; crossover:string; illustration?:import("./naming-illustration").ApprovedIllustration};
export type NamingPreferences = {freedom:"close"|"inspired"|"surprise"; styles:string[]; target:"business"|"product"|"service"|"collection"|"unsure"; notes:string};
export type NamingBrief = {protectedSpellings?:string[];scope:NamingScope;preferences?:NamingPreferences;mode:NamingMode; language:string; evidence:string[]; sources:NamingSource[]};
export type NamingRound = NamingBrief & {run:string;rejected?:number[];reasons?:Record<string,string>;plan:NamingPlan; ideas:NamingIdea[]; saved:number[]; ratings:Record<string,number>};
export type NamingChoice = {mode:NamingMode; index:number};
export type NamingCost={at:number;modelUSD:number;searchUSD:number;unverified:number;queries:number;models:number;status:string};
export type NamingRecoveryCandidate={name:string;stage:"reviewed"|"critic_pending"|"research_pending";
  checksCompleted:number;checksRequired:number;critic?:{mean:number;scores:number[]}};
export type NamingRecovery={run:string;mode:NamingMode;reason:string;candidates:NamingRecoveryCandidate[]};
export type NamingFillProposal = { title:string; proposal:string; fields:string[]; quotes:string[] };
export type NamingView = {
  unanswered?:("price"|"channels"|"launch")[];
  direction?:string;
  draftScope?:string;
  providers?:ReturnType<typeof import("./naming-engine/providers").namingProviders>;
  searchProvider?:"Firecrawl";
  existingName?:{interviewRevision:number;name:string;confirmed:boolean};
  recovery?:NamingRecovery;
  spellingOptions?:{value:string;index:number}[];
  costs?:NamingCost[];
  revision:number; canGenerate:boolean;fields:string[];conflicts:string[];suggested:NamingScope;issue?:string; evidence:string[]; language:string;
  fill?:{proposals:NamingFillProposal[];market?:{place:string;turn:number;value:string}};
  history?:NamingRound[]; rounds:Partial<Record<NamingMode,NamingRound>>; finalist:NamingChoice|null;
  progress:null | {mode:NamingMode; step:number; total:number; busy:boolean; evidence:string[]; language:string};
};
export type NamingAction =
  | {action:"restore";index:number}
  | {action:"start";grant?:string;protectedSpellings?:string[];approval:true;scope:NamingScope;intent?:"more"|"refine";preferences?:NamingPreferences;mode:NamingMode; language:string; include:number[]; consent:true}
  | {action:"cancel"}
  | {action:"review";reasons?:Record<string,string>;rejected?:number[];mode:NamingMode;saved:number[];ratings:Record<string,number>}
  | {action:"confirm";mode:NamingMode;index:number}
  | {action:"reopen"};
