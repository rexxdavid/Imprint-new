import type {Search} from "./research";

/** Compatibility signature for old operator imports; this transport is retired. */
export type RouterSearchOptions={
  key?:string;
  approvedExa:boolean;
  reserve:(maximumUSD:number)=>Promise<boolean>;
  send?:typeof fetch;
};

export class FirecrawlRequiredError extends Error{
  readonly code="firecrawl_required";
  constructor(){super("firecrawl_required");this.name="FirecrawlRequiredError";}
}

// Public research is Firecrawl-only. Keep this named rejection for old callers
// instead of silently changing recipient or leaving a dormant paid transport.
// No configuration, reservation callback, fetch or stored receipt is consulted.
export function routerSearch(_options:RouterSearchOptions):Search{
  throw new FirecrawlRequiredError();
}
