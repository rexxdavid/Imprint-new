import { notFound } from "next/navigation";
import PaidLogoLab from "../../components/identity/PaidLogoLab";
import LogoLab from "../../components/identity/LogoLab";
import { identitySystemEnabled } from "../../src/lib/identity-engine/flag";

export const dynamic = "force-dynamic";
export const metadata = { title: "Logo test · IMPRINT", robots: { index: false, follow: false } };

export default async function LogoTestPage({searchParams}:{searchParams:Promise<{mode?:string}>}) {
  if (!identitySystemEnabled()) notFound();
  return <main>{(await searchParams).mode === "vector" ? <LogoLab standalone /> : <PaidLogoLab />}</main>;
}
