import {after} from "next/server";
import {handleStudio} from "../../../src/lib/studio-live/service";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(req:Request){return handleStudio(req,after);}
export async function POST(req:Request){return handleStudio(req,after);}
