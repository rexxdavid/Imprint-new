import {handleLogoStudies} from "../../../../../src/lib/identity-engine/logo-study-api";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export function GET(request:Request){return handleLogoStudies(request);}
export function POST(request:Request){return handleLogoStudies(request);}
