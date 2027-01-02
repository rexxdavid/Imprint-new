import React from "react";
import { clientLocationKey } from "../src/lib/client-navigation";
import { inviteStore, PUBLIC_LOCATION, PUBLIC_STORE, STORE } from "../src/lib/client-resume";
import { intakeDraftKey } from "./intake-cache";

// Run before the server-rendered opening can paint. A hint hides only the
// opening during restoration. Interview still validates every saved session.
// Keys and link codes are HTML attributes, never interpolated into the script.
export const entryScript = `(function(el){
  if (!el) return;
  var d = el.dataset, returning = false;
  try {
    returning = !!(sessionStorage.getItem(d.locationKey) || (d.draftKey && sessionStorage.getItem(d.draftKey)));
  } catch (_) {}
  function matches(key) {
    try {
      var s = JSON.parse(localStorage.getItem(key));
      return !!(s && s.token && (s.linkCode || "") === d.code);
    } catch (_) { return false; }
  }
  if (returning || matches(d.store) || matches(d.legacy)) d.resume = "true";
})(document.currentScript);`;

export function EntryGuard({ avaInvitation, linkCode = "" }: { avaInvitation: boolean; linkCode?: string }) {
  const direct = avaInvitation && !linkCode;
  return <script id="imprint-entry-guard" suppressHydrationWarning data-code={linkCode}
    data-location-key={clientLocationKey(direct ? PUBLIC_LOCATION : linkCode)}
    data-draft-key={direct ? intakeDraftKey : undefined}
    data-store={direct ? PUBLIC_STORE : inviteStore(linkCode)} data-legacy={STORE}
    dangerouslySetInnerHTML={{ __html: entryScript }} />;
}
