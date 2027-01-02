"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { CustomerWorkspaceView } from "../../src/lib/identity-engine/identity-view";
import IdentityWorkspace from "./IdentityWorkspace";

export default function IdentityComingSoonGate({
  fallback,
  token,
  readOnly,
  onLogo,
  actionClass,
}: {
  fallback: ReactNode;
  token?: string;
  readOnly?: boolean;
  onLogo?:()=>void;
  actionClass:string;
}) {
  const [view, setView] = useState<CustomerWorkspaceView | null>(null);
  useEffect(() => {
    setView(null);
    if (readOnly) return;
    const headers: Record<string, string> = {};
    if (token) headers.authorization = "Bearer " + token;
    const controller = new AbortController();
    fetch("/api/identity/workspace", { credentials: "include", cache: "no-store", headers, signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json() as CustomerWorkspaceView;
        if (!controller.signal.aborted && data?.schema === "identity-customer-workspace/v1") setView(data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [token, readOnly]);
  if (!view) return <>{fallback}</>;
  if(readOnly)return <>{fallback}</>;
  if(onLogo){
    const saved=view.logo.present||view.approvals.logo_direction||view.approvals.identity_system||view.typography.present||view.colour.present;
    return <button type="button" data-testid="naming-open-logo" className={actionClass} onClick={onLogo}>
      {saved?"Review your identity":"Continue to your logo"}
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>
    </button>;
  }
  return <IdentityWorkspace view={view} token={token} onView={setView} />;
}
