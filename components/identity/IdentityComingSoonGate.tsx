"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { CustomerWorkspaceView } from "../../src/lib/identity-engine/identity-view";
import IdentityWorkspace from "./IdentityWorkspace";

export default function IdentityComingSoonGate({
  fallback,
  token,
  readOnly,
}: {
  fallback: ReactNode;
  token?: string;
  readOnly?: boolean;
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
  return <IdentityWorkspace view={view} token={token} onView={setView} />;
}
