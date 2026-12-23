import { notFound } from "next/navigation";
import NamingPreview from "./preview";
import { INDUSTRIES, previewView, type Industry } from "../../src/lib/naming-preview-fixtures";

export const dynamic = "force-dynamic";

const screens = ["brief","research","review","story","finalist","congrats"] as const;

export default async function NamingPreviewPage({searchParams}:{searchParams:Promise<{industry?:string;screen?:string}>}) {
  if (process.env.IMPRINT_NAMING_PREVIEW!=="1" && process.env.NODE_ENV==="production") notFound();
  const params = await searchParams;
  const industry = (params.industry && params.industry in INDUSTRIES ? params.industry : "coffee") as Industry;
  const screen = screens.includes(params.screen as typeof screens[number]) ? params.screen as typeof screens[number] : "review";
  const view = previewView(industry, screen==="story"||screen==="finalist"?"review":screen==="congrats"?"congrats":screen);
  return <NamingPreview industry={industry} screen={screen} view={view}/>;
}
