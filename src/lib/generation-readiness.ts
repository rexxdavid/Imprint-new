import {closingReadiness} from "./ava-closing-review";
import type {AvaMemory} from "./ava-supervisor";
import type {NamingPreferences} from "./naming-types";

// Call only with the current locked interview. A research request can make
// an optional Naming route explicit. It cannot override a refusal or conflict.
export function generationReady(memory:AvaMemory,consent:boolean,
  choice:{route:"new";preferences?:NamingPreferences}|{route:"identity";approvedName:string}){
  if(!consent||!memory.done||!memory.turns.length)return false;
  const {missing,conflicts,route}=closingReadiness(memory);
  if(conflicts.length||missing.some(field=>field!=="naming")||
      memory.coverage.some(row=>row.status==="contradiction" &&
        !memory.topUp?.some(note=>note.field===row.field && note.reviewed)))return false;
  if(choice.route==="identity"){
    // Name comes only from a selected finalist, an approved retained asset
    // or the version-bound existing-name confirmation.
    return !!choice.approvedName.trim() && !memory.spellings?.some(s=>
      s.kind==="brand" && s.value!==choice.approvedName);
  }
  const p=choice.preferences;
  return route!=="closed" && !!p && ["product","service","business","collection"].includes(p.target)
    && ["close","inspired","surprise"].includes(p.freedom);
}
