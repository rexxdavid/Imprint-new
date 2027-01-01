import type {NamingMode,NamingPreferences,NamingScope,NamingView} from "../../src/lib/naming-types";

type Draft={
  mode:NamingMode;
  intent?:"more"|"refine";
  include:number[];
  protectedTerms:string[];
  language:string;
  scope:NamingScope;
  prefs:NamingPreferences;
};
const key=(view:NamingView)=>"imprint.naming.draft."+view.draftScope;
type Store=Pick<Storage,"getItem"|"setItem"|"removeItem">;

// A tab-local recovery copy is never a submission, consent receipt or server save.
// Scope changes after a new interview, consent epoch, direction or published run.
export function readDraft(view?:NamingView,storage?:Store):Draft|undefined {
  if(!view?.draftScope || view.finalist)return;
  try{
    const raw=(storage??window.sessionStorage).getItem(key(view));
    if(!raw||raw.length>16000)return;
    const d:Draft=JSON.parse(raw);
    const strings=(v:unknown)=>Array.isArray(v)&&v.every(s=>typeof s==="string");
    if(!d||!["open","cultural"].includes(d.mode)||typeof d.language!=="string"||
       (d.intent!==undefined&&!["more","refine"].includes(d.intent))||
       !!d.intent!==!!view.rounds[d.mode]||
       !Array.isArray(d.include)||!d.include.every(i=>Number.isInteger(i)&&i>=0&&i<view.evidence.length)||
       !strings(d.protectedTerms)||!strings(d.prefs?.styles)||typeof d.prefs.notes!=="string"||
       !["close","inspired","surprise"].includes(d.prefs.freedom)||
       !["business","product","service","collection","unsure"].includes(d.prefs.target)||
       !d.scope||typeof d.scope.marksRequired!=="boolean"||
       (d.scope.priceUnset!==undefined&&typeof d.scope.priceUnset!=="boolean")||
       !["regional","balanced","global"].includes(d.scope.balance)||
       (["subcategory","businessModel","market","job","price","audience","channels","character","avoid"] as const)
         .some(field=>typeof d.scope[field]!=="string"))return;
    return d;
  }catch{return;}
}
export function keepDraft(view:NamingView,draft:Draft|undefined,storage?:Store){
  if(!view.draftScope)return true;
  try{
    const db=storage??window.sessionStorage;
    if(!draft){db.removeItem(key(view));return true;}
    const {mode,intent,include,protectedTerms,language,scope,prefs}=draft;
    db.setItem(key(view),JSON.stringify({mode,intent,include,protectedTerms,language,scope,prefs}));
    return true;
  }catch{return false;}
}
