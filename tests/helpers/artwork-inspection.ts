// Explicit deterministic inspection adapters for synthetic unit-test images.
// Production always uses local OCR and the metered selected-provider vision pass.
import type {DirectorIO,DirectorConfig} from "../../src/lib/studio-live/studio-director";
import type {AIRole} from "../../src/lib/ai-provider";
/** Unit-test transport choices are explicit; raw legacy keys never authorize a call. */
export const testProvider=(textModel="test")=>({resolveProvider:async(role:AIRole)=>({
  provider:"openai" as const,model:role==="image"?"gpt-image-2.6-flare":textModel,key:"unit-test-key",
  baseUrl:"https://api.openai.com/v1",headers:{authorization:"Bearer unit-test-key","content-type":"application/json"},settingsRevision:0
})}) satisfies Pick<DirectorConfig,"resolveProvider">;
export const checkedArtwork={
  usageSink:async()=>{},
  readText:async()=>"",
  inspectArtwork:async()=>({inspected:true,devices:{phone:false,laptop:false,tablet:false,screen_frame:false},visibleText:[]})
};
export const offlineResearch={
  async offlineResearch(this:DirectorIO,input:Record<string,unknown>){
    if(!this.fetch)throw Error("fixture_transport_missing");
    return this.fetch("https://offline.invalid/research",{method:"POST",redirect:"error",cache:"no-store",body:JSON.stringify(input)});
  }
};
