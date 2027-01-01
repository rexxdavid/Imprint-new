import type {LogoProject} from "./logo-contract";
import type {ClientAccess} from "../../../components/identity/ClientLogoBrief";

// Keep the server-issued provider consent fields with the logo brief.
// Dropping them makes every paid logo request fail provider_consent_required.
export function clientLogoAccess(payload:Record<string,unknown>|null|undefined,token:string):ClientAccess{
  if(!payload||typeof payload!=="object")throw Error("invalid_logo_access");
  const project=payload.project as ClientAccess["project"]|undefined;
  const archiveScope=payload.archiveScope;
  if(!project?.brief?.name||!Array.isArray(project.sources)||!/^[a-f0-9]{64}$/.test(String(project.sourceRevision))||
    typeof archiveScope!=="string"||!/^[a-f0-9]{64}$/.test(archiveScope)||"sessionId" in project)throw Error("invalid_logo_access");
  return {token,project,ready:payload.ready===true,message:typeof payload.message==="string"?payload.message:"",archiveScope,
    ...(typeof payload.providerScope==="string"?{providerScope:payload.providerScope}:{}),
    ...(typeof payload.providerLabel==="string"?{providerLabel:payload.providerLabel}:{}),
    ...(payload.testing===true?{testing:true}:{})};
}

export function logoResearchRequest(client:Pick<ClientAccess,"providerScope">|undefined,access:{providerScope?:string}|undefined){
  return client?.providerScope??access?.providerScope;
}
