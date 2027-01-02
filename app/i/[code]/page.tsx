import { isAvaInvitation } from "../../../src/lib/ava-gate";
import { Interview } from "../../../components/Interview";
import { EntryGuard } from "../../../components/EntryGuard";

export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const avaInvitation = await isAvaInvitation(code);
  return <><EntryGuard linkCode={code} avaInvitation={avaInvitation} /><Interview linkCode={code} avaInvitation={avaInvitation} /></>;
}
