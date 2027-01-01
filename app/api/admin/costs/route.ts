import {adminSessionValid,openAdminSession} from "../../../../src/lib/auth";
import {isSameOriginRequest,json,readCookie,sha256} from "../../../../src/lib/http";
import {listUsageEvents,priceRules,savePriceRule,summarizeUsage,usageCsv,usageStepsCsv,estimateUsage,includeUnrecordedSessions} from "../../../../src/lib/ai-usage";
export const runtime="nodejs";
export const dynamic="force-dynamic";
async function actor(r:Request){const token=openAdminSession(readCookie(r,"imprint_admin"));return token&&await adminSessionValid(token)?"admin-session:"+sha256(token).slice(0,32):null;}
function filters(r:Request){
  const q=new URL(r.url).searchParams,from=q.get("from")??undefined,to=q.get("to")??undefined,brand=q.get("brand")??undefined,engine=q.get("engine")??undefined,sessionId=q.get("session")??undefined;
  if([...q.keys()].some(k=>!["from","to","brand","engine","session","format","view"].includes(k))||
    (q.get("view")!==null&&q.get("view")!=="steps")||
    [from,to].some(s=>s!==undefined&&(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))))||
    (brand&&brand.length>160)||(sessionId&&!/^[-\w]{1,128}$/.test(sessionId))||
    (engine&&!["ava","naming","logo","core","studio","foundation"].includes(engine)))throw Error("invalid_cost_filter");
  return {from:from?new Date(from).toISOString():undefined,to:to?new Date(Date.parse(to)+86400000).toISOString():undefined,brand,engine,sessionId};
}
export async function GET(request:Request){
  if(!await actor(request))return json({error:"Sign in required."},401);
  try{
    const query=filters(request),events=await listUsageEvents(query),prices=await priceRules();
    const params=new URL(request.url).searchParams;
    if(params.get("format")==="csv"){
      const steps=params.get("view")==="steps";
      return new Response(steps?usageStepsCsv(events,prices):usageCsv(events,prices),{headers:{"content-type":"text/csv; charset=utf-8","content-disposition":`attachment; filename="${steps?"IMPRINT_usage_steps.csv":"IMPRINT_usage_estimates.csv"}"`,"cache-control":"no-store"}});
    }
    const totals=summarizeUsage(events,prices);totals.sessions=await includeUnrecordedSessions(totals.sessions,query);
    return json({estimate:true,prices,...totals,...(query.sessionId?{events:events.map(e=>({...e,estimate:estimateUsage(e,prices)}))}:{}),recording:"Usage recorded after this release; missing usage or prices are shown as incomplete estimates."});
  }catch(e){return json({code:e instanceof Error&&e.message==="invalid_cost_filter"?e.message:"cost_report_unavailable",error:"The cost report could not be loaded. Check the filters and try again."},e instanceof Error&&e.message==="invalid_cost_filter"?400:503);}
}
export async function POST(request:Request){
  const principal=await actor(request);if(!principal)return json({error:"Sign in required."},401);
  if(!isSameOriginRequest(request))return json({error:"Forbidden"},403);
  try{
    const text=await request.text();if(text.length>3000)throw Error("invalid_usage_metadata");
    const rule=JSON.parse(text);if(!rule||Object.keys(rule).sort().join(",")!=="model,per,provider,unit,usd,variant")throw Error("invalid_usage_metadata");
    await savePriceRule(rule,principal);return json({prices:await priceRules(),estimate:true});
  }catch(e){const invalid=e instanceof SyntaxError||e instanceof Error&&e.message==="invalid_usage_metadata";return json({code:invalid?"invalid_price_rule":"price_update_unavailable",error:invalid?"Enter a provider, model, unit and valid USD rate.":"The price could not be saved."},invalid?400:503);}
}
