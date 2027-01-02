"use client";

import {StudioEntry} from "../studio-live/StudioJourney";
import LogoLab from "./LogoLab";
import { useState } from "react";
import type { CustomerWorkspaceView } from "../../src/lib/identity-engine/identity-view";
import s from "./identity-workspace.module.css";

type Props = {
  view: CustomerWorkspaceView;
  token?: string;
  onView?: (view: CustomerWorkspaceView) => void;
};

function inkOn(hex: string): string {
  const value = hex.replace("#", "");
  if (value.length !== 6) return "#111111";
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 150 ? "#111111" : "#FFFFFF";
}

async function post(path: string, body: unknown, token?: string) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = "Bearer " + token;
  const response = await fetch(path, { method: "POST", credentials: "include", cache: "no-store", headers, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Request failed.");
  return data as CustomerWorkspaceView;
}

export default function IdentityWorkspace({ view, token, onView }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [engine, setEngine] = useState("logo");
  const [element, setElement] = useState("");
  const [mustChange, setMustChange] = useState("");
  const [mustStay, setMustStay] = useState("approved name spelling");

  async function approve(kind: "logo_direction" | "identity_system") {
    setBusy(true); setError("");
    try {
      const next = await post("/api/identity/approve", { kind, revision: view.revision }, token);
      onView?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval could not be recorded.");
    } finally {
      setBusy(false);
    }
  }

  async function refine() {
    setBusy(true); setError("");
    try {
      const next = await post("/api/identity/refine", {
        revision: view.revision,
        engine,
        element,
        must_change: mustChange,
        must_stay_intact: mustStay.split(",").map((item) => item.trim()).filter(Boolean),
      }, token);
      onView?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refinement could not be recorded.");
    } finally {
      setBusy(false);
    }
  }

  if (!view.logo.present && !view.approvals.logo_direction && !view.approvals.identity_system &&
    !view.typography.present && !view.colour.present) return <LogoLab token={token} />;

  const language = view.visual_language;
  return <article className={s.lab} data-testid="identity-workspace" data-presentation="editorial-lab-02">
    <p className={s.kicker}>Identity workspace · Lab 02</p>
    <h1>{view.brand.approved_name ?? "Identity in progress"}</h1>
    <p className={s.lead}>This workspace follows the recorded identity checkpoints. A stage appears only after it has been stored. Technical status is labelled separately from the creative direction.</p>

    <nav className={s.progress} aria-label="Identity progress" data-testid="identity-progress">
      {view.progress.stages.map((stage) => (
        <span key={stage.id} data-complete={String(stage.complete)} data-current={String(stage.current)}>
          {stage.label}{stage.complete ? " · recorded" : stage.current ? " · current" : " · not yet recorded"}
        </span>
      ))}
    </nav>

    <section className={s.section} data-testid="identity-brand-anchor">
      <p className={s.kicker}>01 · Brand DNA and Name Intelligence</p>
      <h2>The brief this identity must belong to</h2>
      {view.brand.audience && <p>Audience · {view.brand.audience}</p>}
      {view.brand.positioning && <p>Positioning · {view.brand.positioning}</p>}
      {!!view.brand.personality.length && <p>Personality · {view.brand.personality.join(", ")}</p>}
      {view.brand.industry && <p>Industry · {view.brand.industry}</p>}
      {view.brand.name_intelligence ? <>
        <p>Literal meaning · {view.brand.name_intelligence.literal.join(", ") || "Not recorded"}</p>
        <p>Implied meaning · {view.brand.name_intelligence.implied.join(", ") || "Not recorded"}</p>
        <p>Emotional associations · {view.brand.name_intelligence.emotional.join(", ") || "Not recorded"}</p>
        <p>Conceptual territories · {view.brand.name_intelligence.territories.join(", ") || "Not recorded"}</p>
        {!!view.brand.name_intelligence.literal_traps.length && <p>Literal traps to avoid · {view.brand.name_intelligence.literal_traps.map((trap) => trap.trap).join(", ")}</p>}
      </> : <p className={s.note}>Name Intelligence has not been stored yet.</p>}
    </section>

    <section className={s.section} data-testid="identity-logo">
      <p className={s.kicker}>02 · Logo direction</p>
      <h2>{view.logo.concept_name ?? "Logo direction not yet recorded"}</h2>
      <p><span className={s.badge} data-testid="identity-logo-status">{view.logo.status}</span></p>
      {view.logo.story && <p className={s.story}>{view.logo.story}</p>}
      {view.logo.svg_renderable && view.logo.svg
        ? <div className={s.mark} data-testid="identity-logo-mark" dangerouslySetInnerHTML={{ __html: view.logo.svg }} />
        : <p className={s.note}>{view.logo.present ? "A logo record exists, but no renderable production artwork is stored for this checkpoint." : "No logo artwork has been stored yet."}</p>}
      {!view.logo.production_ready_claimed && <p className={s.note}>This mark is not described as production-ready. Current technical status: {view.logo.status}.</p>}
      {view.logo.needs_review && <p className={s.note}>Upstream information changed. This direction is marked needs_review and is preserved.</p>}
    </section>

    <section className={s.section} data-testid="identity-typography">
      <p className={s.kicker}>03 · Typography specimen</p>
      <h2>Declared families and licence status</h2>
      {view.typography.present ? <>
        {view.typography.pairing_rationale && <p>{view.typography.pairing_rationale}</p>}
        {view.typography.roles.map((role) => (
          <div className={s.specimen} key={role.role}>
            <p className={s.kicker}>{role.role}</p>
            <strong style={{ fontFamily: '"' + role.family + '", serif' }}>{role.family}</strong>
            <p className={s.note}>Licence {role.licence_type} · {role.licence_verified ? "verified" : "unverified"} · {role.availability}{role.commercial_clearance_required ? " · commercial clearance required" : ""}</p>
            <p>{role.justification}</p>
          </div>
        ))}
        {view.typography.calibration_verification && <p className={s.note}>Calibration typography verification: {view.typography.calibration_verification}.</p>}
      </> : <p className={s.note}>Typography has not been stored yet.</p>}
    </section>

    <section className={s.section} data-testid="identity-colour">
      <p className={s.kicker}>04 · Colour architecture</p>
      <h2>Proportional roles, not a forced swatch row</h2>
      {view.colour.present ? <>
        {view.colour.architecture_rationale && <p>{view.colour.architecture_rationale}</p>}
        {view.colour.proportions_note && <p>{view.colour.proportions_note}</p>}
        <div className={s.board} data-testid="identity-colour-board">
          {view.colour.roles.map((role) => (
            <div className={s.block} key={role.hex + role.role} style={{ flex: Math.max(role.usage_proportion_pct, 1), background: role.hex, color: inkOn(role.hex) }}>
              <strong>{role.name}</strong>
              <span>{role.hex}</span>
              <span>{role.usage_proportion_pct}%</span>
              <span>CMYK approx {role.cmyk_approx.join("/")}</span>
            </div>
          ))}
        </div>
        <p className={s.note}>{view.colour.cmyk_note} Pantone: {view.colour.pantone_status === "not_provided" || view.colour.pantone_status === "absent" ? "not provided" : view.colour.pantone_status}.</p>
        <ul className={s.pairs}>
          {view.colour.approved_pairs.map((pair) => (
            <li key={pair.use + pair.fg + pair.bg}>{pair.use}: {pair.fg} on {pair.bg} — {pair.contrast_ratio.toFixed(3)}:1 ({pair.wcag})</li>
          ))}
        </ul>
      </> : <p className={s.note}>Colour architecture has not been stored yet.</p>}
    </section>

    <section className={s.section} data-testid="identity-visual-language">
      <p className={s.kicker}>05 · Visual language</p>
      <h2>How the identity behaves beyond the logo</h2>
      {language ? <>
        <p>{language.photography_imagery_direction}</p>
        <p>Treatment · {language.treatment}</p>
        <p>Whitespace · {language.whitespace_visual_density}</p>
        <p className={s.note}>Supporting graphics are optional. {language.supporting_graphic_devices.rationale}</p>
        {!!language.supporting_graphic_devices.devices.length && <p>Recorded devices · {language.supporting_graphic_devices.devices.join(", ")}</p>}
        {!!language.prohibited_decorative_elements.length && <p>Prohibited · {language.prohibited_decorative_elements.join(", ")}</p>}
        {!!language.brand_specific_visual_rules.length && <ul className={s.rules}>{language.brand_specific_visual_rules.map((rule) => <li key={rule}>{rule}</li>)}</ul>}
      </> : <p className={s.note}>Visual language has not been stored yet. Supporting graphics remain optional.</p>}
    </section>

    <section className={s.section} data-testid="identity-approvals">
      <p className={s.kicker}>06 · Approval and scoped refinement</p>
      <h2>Customer decisions</h2>
      <p>Logo direction · {view.approvals.logo_direction ? "approved" : "awaiting approval"}</p>
      <p>Identity system · {view.approvals.identity_system ? "approved" : "awaiting approval"}</p>
      {view.approvals.logo_block_reason && !view.approvals.logo_direction && <p className={s.note}>Logo approval is held: {view.approvals.logo_block_reason}.</p>}
      {view.approvals.system_block_reason && !view.approvals.identity_system && <p className={s.note}>System approval is held: {view.approvals.system_block_reason}.</p>}
      <div className={s.actions}>
        <button className={s.primary} data-testid="identity-approve-logo" disabled={busy || !view.approvals.can_approve_logo} onClick={() => void approve("logo_direction")}>Approve logo direction</button>
        <button data-testid="identity-approve-system" disabled={busy || !view.approvals.can_approve_system} onClick={() => void approve("identity_system")}>Approve identity system</button>
      </div>
      {view.approvals.identity_system && view.approvals.logo_direction && view.brand.approved_name && !busy &&
        <StudioEntry name={view.brand.approved_name} token={token} className={s.primary}/>}
      <div className={s.refine}>
        <h3>Scoped refinement · {view.refinement.used} / {view.refinement.max}</h3>
        <p className={s.note}>Each request names the engine, the element, what must change, and what must stay intact. The session cap is ${view.refinement.cap_usd.toFixed(0)}. Remaining budget ${view.refinement.remaining_usd.toFixed(2)}.</p>
        {view.refinement.block_reason && <p className={s.note}>Refinement is held: {view.refinement.block_reason}.</p>}
        <label>Engine<select value={engine} onChange={(event) => setEngine(event.target.value)}><option value="logo">Logo</option><option value="typography">Typography</option><option value="colour">Colour</option><option value="visual_language">Visual language</option><option value="system">System</option></select></label>
        <label>Element<input value={element} onChange={(event) => setElement(event.target.value)} /></label>
        <label>What must change<textarea value={mustChange} onChange={(event) => setMustChange(event.target.value)} /></label>
        <label>What must stay intact<input value={mustStay} onChange={(event) => setMustStay(event.target.value)} /></label>
        <button data-testid="identity-refine" disabled={busy || !view.refinement.can_request || !element.trim() || !mustChange.trim()} onClick={() => void refine()}>Request scoped refinement</button>
      </div>
      {error && <p className={s.error} role="alert">{error}</p>}
    </section>
  </article>;
}
