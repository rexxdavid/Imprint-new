import type { CoreRecord } from "./imprint-core.js";
import { queryBrandMemory } from "./imprint-memory-query.js";

export type RecallCase = Readonly<{
  name: string;
  brandId: string;
  statuses: readonly CoreRecord["status"][];
  expectedIds: readonly string[];
  forbiddenIds?: readonly string[];
}>;
export type RecallResult = Readonly<{
  name:string;passed:boolean;actualIds:string[];missing:string[];unexpected:string[];
}>;

/** E419: deterministic acceptance checks, not a model-quality score. */
export function evaluateMemoryRecall(
  records:readonly CoreRecord[],cases:readonly RecallCase[]
):RecallResult[]{
  return cases.map(testCase=>{
    const hits=queryBrandMemory(records,{
      brandId:testCase.brandId,statuses:testCase.statuses,limit:500
    });
    const actualIds=hits.map(x=>x.record.id);
    const expected=new Set(testCase.expectedIds);
    const missing=testCase.expectedIds.filter(x=>!actualIds.includes(x));
    const unexpected=actualIds.filter(x=>!expected.has(x));
    const forbidden=(testCase.forbiddenIds??[]).filter(x=>actualIds.includes(x));
    return {name:testCase.name,passed:missing.length===0&&unexpected.length===0&&forbidden.length===0,
      actualIds,missing,unexpected:[...new Set([...unexpected,...forbidden])]};
  });
}
