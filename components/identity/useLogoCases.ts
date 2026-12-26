import {useCallback,useRef,useState} from "react";
import type {LogoBrief,LogoProject} from "../../src/lib/identity-engine/logo-contract";
import {capture, initialCase, type Change, type CaseRecord} from "../../src/lib/identity-engine/logo-case";
import {saveCase, loadCase, listCases, type ClientArchive} from "../../src/lib/identity-engine/logo-case-store";

function why(e:unknown){return e instanceof Error ? e.message : "The study could not be saved.";}
export function useLogoCases(client?:ClientArchive){
  const admin=client===undefined;
  const {token,archiveScope}=client??{token:"",archiveScope:""};
  const current=useRef<CaseRecord|null>(null);
  const pending=useRef(Promise.resolve(true));
  const [record,setRecord]=useState<CaseRecord|null>(null);
  const [saving,setSaving]=useState(false);
  const [failure,setFailure]=useState("");
  const [list,setList]=useState<Awaited<ReturnType<typeof listCases>>>([]);
  const [reading,setReading]=useState(false);
  const [listError,setListError]=useState("");
  const reload=useCallback(async()=>{
    setReading(true);
    try{setList(await listCases(admin ? undefined : {token,archiveScope}));setListError("");}
    catch(e){setList([]);setListError(why(e));}
    finally{setReading(false);}
  },[admin,token,archiveScope]);
  function reset(next:CaseRecord|null=null){
    current.current=next;setRecord(next);setSaving(false);setFailure("");
    pending.current=Promise.resolve(true);
  }
  async function reopen(id:string,project?:Omit<LogoProject,"sessionId">) {
    setReading(true);
    try {
      const data=await loadCase(id,client);
      if(data.schema!=="imprint-logo-study/1")throw Error("Unknown study format.");
      // Upgrade pre-research studies only from their own authenticated project revision.
      if(client && data.clientStudy && data.source && project?.styleEvidence &&
        data.source.sourceRevision===project.sourceRevision){
        data.source={...data.source,styleEvidence:structuredClone(project.styleEvidence)};
      }
      reset(data);setListError("");return data;
    }catch(e){setListError(why(e));return null;}
    finally{setReading(false);}
  }
  const change:Change=(patch,action,detail="")=>{
    if(!current.current)return Promise.resolve(false);
    const next=capture(current.current,patch,action,detail);
    current.current=next;setRecord(next);setSaving(true);
    // Each queued save owns a new snapshot. Rapid selections cannot overtake
    // a large PNG write. Never dispatch the next paid stage after a failed save.
    const work=pending.current.then(async ok=>{
      if(!ok)return false;
      try{await saveCase(next,client);return true;}
      catch(e){if(current.current?.id===next.id)setFailure(why(e));return false;}
    }).finally(()=>{if(current.current===next)setSaving(false);});
    pending.current=work;
    return work;
  };
  async function begin(brief:LogoBrief,topic:string,project?:Omit<LogoProject,"sessionId">){
    const record=initialCase(brief,topic,project);
    reset(record);
    // Start every new archive at revision 1. Keep the import and approval
    // together so a failed save cannot be mistaken for a confirmed test.
    const detail=project ? "Imported from "+project.sources.join(" · ") : admin ? "Admin test" : "Project brief";
    return change({},"Brief confirmed",detail+" · research and three sketches requested");
  }
  return {record,change,begin,reset,reopen,reload,list,listError,saving,failure,reading,current};
}
