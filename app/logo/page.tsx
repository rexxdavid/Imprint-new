import { notFound } from "next/navigation";
import LogoLab from "../../components/identity/LogoLab";
import { identitySystemEnabled } from "../../src/lib/identity-engine/flag";

export const dynamic = "force-dynamic";
export const metadata = { title: "Logo test · IMPRINT", robots: { index: false, follow: false } };

export default function LogoTestPage() {
  if (!identitySystemEnabled()) notFound();
  return <main><LogoLab standalone /></main>;
}
