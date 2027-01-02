import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EntryGuard, entryScript } from "../components/EntryGuard";
import { clientLocationKey } from "../src/lib/client-navigation";
import { PUBLIC_LOCATION, PUBLIC_STORE, STORE, inviteStore } from "../src/lib/client-resume";
import { intakeDraftKey } from "../components/intake-cache";
import { INTRO_SEEN_KEY } from "../src/lib/client-intro";

type Store = Record<string, string> | "blocked";
function returning(tab: Store, shared: Store, linkCode = "") {
  const element = EntryGuard({avaInvitation: true, linkCode});
  const data = Object.fromEntries(Object.entries(element.props as Record<string,unknown>)
    .filter(([k]) => k.startsWith("data-"))
    .map(([k,v]) => [k.slice(5).replace(/-([a-z])/g, (_,c) => c.toUpperCase()),v]));
  function storage(source: Store) {
    return {getItem(key: string) {
      if (source === "blocked") throw new Error("No storage permission");
      return source[key] ?? null;
    }};
  }
  runInNewContext(entryScript, {document:{currentScript:{dataset:data}},
    sessionStorage:storage(tab), localStorage:storage(shared)});
  return data.resume === "true";
}
const where = clientLocationKey(PUBLIC_LOCATION);
const shortcut = (linkCode = "") => JSON.stringify({token:"synthetic",linkCode});

test("Opening is visible on a fresh visit, including a reload before Start", () => {
  assert.equal(returning({},{}),false);
  assert.equal(returning({[INTRO_SEEN_KEY]:"1"},{}),false);
  assert.equal(returning("blocked","blocked"),false);
  assert.equal(returning({},{[STORE]:"{"}),false);
  assert.equal(returning({},{[STORE]:shortcut("invite")}),false);
});

test("Intake, pending files, Meet Ava and active sessions hide the opening before hydration", () => {
  assert.equal(returning({[where]:JSON.stringify({version:1,screen:"discovery"})},{}),true);
  assert.equal(returning({[intakeDraftKey]:'{"pending":{"kind":"logo"}}'},{}),true);
  assert.equal(returning({[intakeDraftKey]:'{"items":{},"ready":true}'},{}),true);
  assert.equal(returning({[where]:JSON.stringify({version:1,screen:"session",sessionId:"test"})},"blocked"),true);
  assert.equal(returning("blocked",{[PUBLIC_STORE]:shortcut()}),true);
  assert.equal(returning({},{[STORE]:shortcut()}),true);
});

test("Resume hints respect invitation scope and never interpolate a code into executable script", () => {
  assert.equal(returning({[where]:"1",[intakeDraftKey]:"1"},{[PUBLIC_STORE]:shortcut()},"ABCD"),false);
  assert.equal(returning({},{[inviteStore("ABCD")]:shortcut("ABCD")},"ABCD"),true);
  assert.equal(returning({},{[STORE]:shortcut("ABCD")},"ABCD"),true);
  assert.equal(returning({},{[STORE]:shortcut("ABCD")},"EFGH"),false);
  const html=renderToStaticMarkup(createElement(EntryGuard,{avaInvitation:true,linkCode:'"></script><script>unsafe()'}));
  assert.equal(html.match(/<script/g)?.length,1);
  assert.equal(html.split(">")[1].startsWith("(function(el)"),true);
  assert.equal(html.endsWith(entryScript+"</script>"),true);
});
