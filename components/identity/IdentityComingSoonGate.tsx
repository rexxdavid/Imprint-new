"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { CustomerWorkspaceView } from "../../src/lib/identity-engine/identity-view";
import IdentityWorkspace from "./IdentityWorkspace";

export default function IdentityComingSoonGate({
  fallback,
  token,
  readOnly,
  onLogo,
}: {
  fallback: ReactNode;
  token?: string;
  readOnly?: boolean;
  onLogo?:()=>void;
}) {
  const [view, setView] = useState<CustomerWorkspaceView | null>(null);
  useEffect(() => {
    if (readOnly) return;
    const headers: Record<string, string> = {};
    if (token) headers.authorization = "Bearer " + token;
    const controller = new AbortController();
    fetch("/api/identity/workspace", { credentials: "include", cache: "no-store", headers, signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json() as CustomerWorkspaceView;
        if (data?.schema === "identity-customer-workspace/v1") setView(data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [token, readOnly]);
  if (!view) return <>{fallback}</>;
  if(onLogo&&!readOnly&&!view.logo.present&&!view.approvals.logo_direction&&!view.approvals.identity_system&&
    !view.typography.present&&!view.colour.present){
    return <div style={{display:"flex",justifyContent:"center",marginBlock:24}}>
      <button type="button" data-testid="naming-open-logo" onClick={onLogo}
        style={{border:"none",background:"var(--accent)",color:"var(--ink)",borderRadius:50,padding:"16px 26px",fontSize:16}}>
        Continue to your logo <span aria-hidden="true">→</span>
      </button>
    </div>;
  }
  return <IdentityWorkspace view={view} token={token} onView={setView} />;
}
