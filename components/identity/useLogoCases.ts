import {useCallback,useRef,useState} from "react";
import type {LogoBrief,LogoProject} from "../../src/lib/identity-engine/logo-contract";
import {capture, initialCase, type Change, type CaseRecord} from "../../src/lib/identity-engine/logo-case";
import {saveCase, loadCase, listCases, type ClientArchive} from "../../src/lib/identity-engine/logo-case-store";
import {activeLogoStudy} from "../../src/lib/identity-engine/logo-progress";
import {listFounderStudies,loadFounderStudy,saveFounderStudy} from "../../src/lib/identity-engine/logo-study-client";

function why(e:unknown){return e instanceof Error ? e.message : "The study could not be saved.";}
export function useLogoCases(client?:ClientArchive){
  const admin=client===undefined;
  const {token,archiveScope}=client??{token:"",archiveScope:""};
  const current=useRef<CaseRecord|null>(null);
  const pending=useRef(Promise.resolve(true));
  const queue=useRef<CaseRecord[]>([]);
  const [record,setRecord]=useState<CaseRecord|null>(null);
  const [saving,setSaving]=useState(false);
  const [savedAt,setSavedAt]=useState("");
  const [failure,setFailure]=useState("");
  const [list,setList]=useState<Awaited<ReturnType<typeof listCases>>>([]);
  const [reading,setReading]=useState(false);
  const [resumeId,setResumeId]=useState<string>();
  const [listError,setListError]=useState("");
  const reload=useCallback(async()=>{
    setReading(true);
    try{
      const {list,warning}=admin?{list:await listCases(),warning:""}:await listFounderStudies({token,archiveScope});
      setList(list);setListError(warning);
      if(!admin)setResumeId(activeLogoStudy(archiveScope,list));
    }
    catch(e){setResumeId(undefined);setList([]);setListError(why(e));}
    finally{setReading(false);}
  },[admin,token,archiveScope]);
  function reset(next:CaseRecord|null=null,saved=""){
    current.current=next;setRecord(next);setSaving(false);setFailure("");setSavedAt(saved);
    pending.current=Promise.resolve(true);queue.current=[];
  }
  async function reopen(id:string,project?:Omit<LogoProject,"sessionId">) {
    setReading(true);
    try {
      const remote=client?await loadFounderStudy(id,client):undefined;
      const data=remote?remote.record:await loadCase(id);
      if(data.schema!=="imprint-logo-study/1")throw Error("Unknown study format.");
      // Upgrade pre-research studies only from their own authenticated project revision.
      if(client && data.clientStudy && data.source && project?.styleEvidence &&
        data.source.sourceRevision===project.sourceRevision){
        data.source={...data.source,styleEvidence:structuredClone(project.styleEvidence)};
      }
      reset(data,remote?.saved.updated);setListError("");return data;
    }catch(e){setListError(why(e));return null;}
    finally{setReading(false);}
  }
  function saveThrough(next:CaseRecord,retrying=false){
    const backlog=queue.current;
    setSaving(true);
    // Each queued save owns a new snapshot. Rapid selections cannot overtake
    // a large PNG write. Retry replays only unacknowledged saves, never paid work.
    const work=pending.current.then(async ok=>{
      if(!ok&&!retrying)return false;
      try{
        while(backlog.length && backlog[0].revision<=next.revision){
          const record=backlog[0];
          if(client){
            const saved=await saveFounderStudy(record,client);
            if(backlog===queue.current)setSavedAt(saved.updated);
          }else await saveCase(record);
          backlog.shift();
        }
        if(backlog===queue.current)setFailure("");
        return true;
      }catch(e){if(backlog===queue.current)setFailure(why(e));return false;}
    }).finally(()=>{if(current.current===next)setSaving(false);});
    pending.current=work;
    return work;
  }
  const change:Change=(patch,action,detail="")=>{
    if(!current.current)return Promise.resolve(false);
    const next=capture(current.current,patch,action,detail);
    current.current=next;setRecord(next);
    queue.current.push(next);
    return saveThrough(next);
  };
  function retry(){
    if(client && current.current && !saving && failure)return saveThrough(current.current,true);
  }
  async function begin(brief:LogoBrief,topic:string,project?:Omit<LogoProject,"sessionId">){
    const record=initialCase(brief,topic,project);
    reset(record);
    // Start every new archive at revision 1. Keep the import and approval
    // together so a failed save cannot be mistaken for a confirmed test.
    const detail=project ? "Imported from "+project.sources.join(" · ") : admin ? "Admin test" : "Project brief";
    return change({},"Brief confirmed",detail+" · research and three sketches requested");
  }
  return {record,change,begin,reset,reopen,reload,list,resumeId,listError,saving,failure,reading,current,savedAt,retry};
}
