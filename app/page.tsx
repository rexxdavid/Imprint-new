import { Interview } from "../components/Interview";
import { EntryGuard } from "../components/EntryGuard";
import { approvedClientRuntime } from "../src/lib/ava-runtime";

// Read the running site's clearance, never a value captured by the shared build.
export const dynamic = "force-dynamic";

export default function HomePage() {
  const avaInvitation = approvedClientRuntime();
  return <><EntryGuard avaInvitation={avaInvitation} /><Interview avaInvitation={avaInvitation} /></>;
}
