import {after} from "next/server";
import {handleStrategy} from "../../../src/lib/strategy-service";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export function GET(req:Request){return handleStrategy(req,after);}
export function POST(req:Request){return handleStrategy(req,after);}
