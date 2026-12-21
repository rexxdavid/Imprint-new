import { isAvaInvitation } from "../../../src/lib/ava-gate";
import { Interview } from "../../../components/Interview";

export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <Interview linkCode={code} avaInvitation={await isAvaInvitation(code)} />;
}
