import * as React from "react";
import type {ReviewHandoff as Packet} from "../src/lib/review-handoff";

export function ReviewHandoff({packet}: {packet?: Packet}) {
  if (!packet) return null;
  return <section className="studio-card studio-enter" aria-label="Discovery review handoff">
    <div className="studio-card-head"><div><h2>Ready for the next review</h2><p>Source evidence, open questions and retained assets in one handoff. Not an approved brief.</p></div><span className="studio-state new">Approval required</span></div>
    <div className="studio-card-body">
      <p>{packet.wording.confirmed} wording confirmations · {packet.wording.pending} still pending</p>
      <p className="studio-note">Review state: {packet.wording.state}. Fingerprint: <code>{packet.revision.slice(0, 12)}</code>. This identifies a snapshot, not an approval.</p>
      <div className="studio-banner error"><strong>Creative production remains on hold.</strong><ul>{packet.gates.map(gate => <li key={gate}>{gate}</li>)}</ul></div>
      {!!packet.clientClarifications.length && <><h3>Questions to clarify</h3><ul>{packet.clientClarifications.map((question, i) => <li key={i}>{question}</li>)}</ul></>}
      <h3>Current assessment</h3><p className="studio-note">{packet.assessment.origin} / {packet.assessment.state}. These are assessment proposals, not verified facts.</p>
      {!packet.assessment.usableForReview && <p>No current assessment is available. An empty queue does not establish that discovery is complete.</p>}
      {packet.assessment.client.map((task, i) => <div className="studio-answer-extra" key={"client:" + i}><strong>{task.field}{task.blocking ? " — proposed blocker" : ""}</strong><p>{task.note}</p>{task.question && <p>{task.question}</p>}<small>Evidence: {task.evidenceIds.join(", ") || "No references supplied"}</small></div>)}
      {!!packet.assessment.research.length && <><h3>Research queue</h3>{packet.assessment.research.map((task, i) => <div className="studio-answer-extra" key={"research:" + i}><strong>{task.field}</strong><p>{task.note}</p><small>Evidence: {task.evidenceIds.join(", ") || "No references supplied"}</small></div>)}</>}
      {!!packet.retainedAssets.length && <><h3>Assets the client asked us to keep</h3><p>Retrieve the exact files and verify them before use. These preferences do not prove that files have been supplied.</p>{packet.retainedAssets.map((asset, i) => <div className="studio-list-row" key={i}><strong>{asset.label}</strong><small>{asset.detail || "Exact file audit required"}</small></div>)}</>}
    </div>
  </section>;
}
