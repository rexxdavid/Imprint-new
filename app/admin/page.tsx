import { AdminApp } from "../../components/AdminApp";
import { identitySystemEnabled } from "../../src/lib/identity-engine/flag";

export const dynamic = "force-dynamic";

export default function AdminPage() {
  const logoBriefEnabled = identitySystemEnabled() && process.env.IMPRINT_ENABLE_ADMIN_LOGO_TEST !== "0";
  return <AdminApp logoBriefEnabled={logoBriefEnabled} />;
}
