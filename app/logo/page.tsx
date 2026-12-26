import { notFound } from "next/navigation";
import ClientLogo from "../../components/identity/ClientLogo";
import PaidLogoLab from "../../components/identity/PaidLogoLab";
import LogoLab from "../../components/identity/LogoLab";
import { identitySystemEnabled } from "../../src/lib/identity-engine/flag";

export const dynamic = "force-dynamic";
export const metadata = { title: "Logo · IMPRINT", robots: { index: false, follow: false } };

export default async function LogoPage({searchParams}:{searchParams:Promise<{mode?:string}>}) {
  if (!identitySystemEnabled()) notFound();
  const {mode}=await searchParams;
  return <main>{mode==="vector"?<LogoLab standalone/>:mode==="admin"?<PaidLogoLab/>:<ClientLogo/>}</main>;
}
