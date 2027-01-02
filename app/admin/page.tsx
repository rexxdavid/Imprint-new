import { cookies } from "next/headers";
import { adminSessionValid, openAdminSession } from "../../src/lib/auth";
import { AdminApp } from "../../components/AdminApp";
import { identitySystemEnabled } from "../../src/lib/identity-engine/flag";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  // Only the hint to restore the workspace crosses the server boundary.
  // Each protected API request still verifies its own admin session.
  const signed = (await cookies()).get("imprint_admin")?.value;
  const token = signed ? openAdminSession(signed) : null;
  const sessionVerified = token ? await adminSessionValid(token).catch(() => false) : false;
  const logoBriefEnabled = identitySystemEnabled() && process.env.IMPRINT_ENABLE_ADMIN_LOGO_TEST !== "0";
  return <AdminApp logoBriefEnabled={logoBriefEnabled} sessionVerified={sessionVerified} />;
}
