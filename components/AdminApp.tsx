"use client";

import { useEffect, useState, type FormEvent } from "react";

type SessionRow = { id: string; name: string; email: string; startedAt: string; completedAt: string | null; phase: string; progress: number; total: number; linkLabel: string; extractionSource?: string; llmError?: string };
type Asset = { label: string; exists: boolean; approved: boolean; disposition: string | null; detail: string };
type Answer = {
  id: number;
  question: string;
  answer: string;
  source: string;
  sub_answers: { price?: string; channel?: string } | null;
  extracted_fields: { label: string; confidence: number; value: string; fromQuestion: number }[];
  missing_fields: string[];
  follow_ups: { prompt: string; answer: string }[];
  skip_reason: string;
};
type Detail = {
  session: SessionRow & { mode: string };
  record: {
    schema: string;
    creative_freedom: string;
    brand_status: { startingFromScratch: boolean; assets: Asset[] };
    proposed_route: { label: string }[];
    route_note: string;
    research_flags: { topic: string; note: string }[];
    suggestions: { text: string }[];
    answers: Answer[];
    respondent: string;
    respondent_email: string;
  };
  text: string;
  files: { id: string; kind: string; assetKey: string; filename: string; mime: string; questionId: number | null }[];
};

async function adminFetch(path: string, method = "GET", body?: unknown) {
  const response = await fetch(path, {
    method,
    credentials: "include",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

export function AdminApp() {
  const [authed, setAuthed] = useState(false);
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [links, setLinks] = useState<{ code: string; label: string; path: string }[]>([]);
  const [label, setLabel] = useState("");
  const [copied, setCopied] = useState("");
  const [diagnostic, setDiagnostic] = useState<{ extractionSource: string; llmError: string; name: string } | null>(null);

  async function refresh() {
    const [sessionData, linkData, diagnosticData] = await Promise.all([
      adminFetch("/api/admin/sessions"),
      adminFetch("/api/admin/links"),
      adminFetch("/api/admin/diagnostic"),
    ]);
    setSessions(sessionData.sessions);
    setLinks(linkData.links);
    setDiagnostic(diagnosticData);
  }

  useEffect(() => {
    adminFetch("/api/admin/sessions")
      .then((data) => {
        setAuthed(true);
        setSessions(data.sessions);
        return Promise.all([adminFetch("/api/admin/links"), adminFetch("/api/admin/diagnostic")]);
      })
      .then(([linkData, diagnosticData]) => {
        setLinks(linkData.links);
        setDiagnostic(diagnosticData);
      })
      .catch(() => setAuthed(false));
  }, []);

  async function login(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await adminFetch("/api/admin/login", "POST", { key });
      setKey("");
      setAuthed(true);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    }
  }

  async function openSession(id: string) {
    setDetail(await adminFetch(`/api/admin/sessions/${id}`));
  }

  async function makeLink(event: FormEvent) {
    event.preventDefault();
    const data = await adminFetch("/api/admin/links", "POST", { label });
    setLabel("");
    setLinks((current) => [data.link, ...current]);
    const url = `${window.location.origin}${data.link.path}`;
    await navigator.clipboard.writeText(url).catch(() => undefined);
    setCopied(url);
  }

  function download(kind: "json" | "txt") {
    if (!detail) return;
    const content = kind === "json" ? JSON.stringify(detail.record, null, 2) : detail.text;
    const blob = new Blob([content], { type: kind === "json" ? "application/json" : "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `IMPRINT_${detail.session.id}.${kind === "json" ? "json" : "txt"}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function removeSession(id: string) {
    if (!confirm("Delete this interview and its answers?")) return;
    await adminFetch(`/api/admin/sessions/${id}`, "DELETE");
    setDetail(null);
    await refresh();
  }

  async function copyText() {
    if (!detail) return;
    await navigator.clipboard.writeText(detail.text);
    setCopied("Answers copied.");
  }

  if (!authed) {
    return (
      <main className="admin-wrap">
        <div className="wordmark">imprint.</div>
        <h1>Studio desk</h1>
        <p>This page is for Imprint. Clients use the interview link.</p>
        <form className="panel" onSubmit={login}>
          <label className="field">Studio key<input type="password" value={key} onChange={(event) => setKey(event.target.value)} autoComplete="current-password" /></label>
          <button className="primary" type="submit">Open</button>
          {error && <p className="status">{error}</p>}
        </form>
      </main>
    );
  }

  return (
    <main className="admin-wrap">
      <div className="wordmark">imprint.</div>
      <h1>Discovery interviews</h1>
      <p>The open client link is this site's home page. A named link is optional.</p>
      {diagnostic && (
        <div className="notice">
          Last extraction: {diagnostic.extractionSource || "none yet"}
          {diagnostic.name ? ` · ${diagnostic.name}` : ""}.
          {diagnostic.llmError ? ` Last model error: ${diagnostic.llmError}` : " No model error stored."}
        </div>
      )}
      <form className="actions" onSubmit={makeLink}>
        <input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Client or project label" aria-label="Link label" />
        <button className="primary" type="submit">Create client link</button>
      </form>
      {copied && <p className="status">{copied}</p>}
      <div className="session-list" style={{ margin: "12px 0 28px" }}>
        {links.map((link) => <div key={link.code} className="link-row notice">{link.label || "Untitled"} · {link.path || `/i/${link.code}`}</div>)}
      </div>
      <div className="layout">
        <div className="session-list">
          {sessions.length === 0 && <p>No interviews yet.</p>}
          {sessions.map((session) => (
            <button key={session.id} onClick={() => void openSession(session.id)}>
              <strong>{session.name || session.linkLabel || "Unnamed client"}</strong>
              <span className="bar-note">{session.progress}/{session.total} · {session.completedAt ? "Completed" : session.phase} · {new Date(session.startedAt).toLocaleString()}</span>
            </button>
          ))}
        </div>
        {detail && (
          <section className="panel">
            <div className="eyebrow">{detail.record.schema}</div>
            <h2>{detail.session.name || "Unnamed client"}</h2>
            <p>{detail.session.email} {detail.session.linkLabel && `· ${detail.session.linkLabel}`}</p>
            <p>Creative freedom: {detail.record.creative_freedom || "Not chosen"}</p>
            <p>Extraction: {detail.session.extractionSource || "rules"}{detail.session.llmError ? ` · ${detail.session.llmError}` : ""}</p>
            <h3>Brand status</h3>
            {detail.record.brand_status.startingFromScratch && <p>Starting from scratch.</p>}
            <ul>
              {detail.record.brand_status.assets.map((asset) => (
                <li key={asset.label}>{asset.label}: {asset.exists ? `exists, ${asset.approved ? "approved" : "not approved"}, ${asset.disposition}` : "not in place"}{asset.detail ? ` — ${asset.detail}` : ""}</li>
              ))}
            </ul>
            <h3>Proposed route</h3>
            <ol>{detail.record.proposed_route.map((step) => <li key={step.label}>{step.label}</li>)}</ol>
            <p className="bar-note">{detail.record.route_note}</p>
            {detail.record.research_flags.length > 0 && <div className="notice">{detail.record.research_flags.map((flag) => flag.note).join(" ")}</div>}
            {detail.record.suggestions.map((item) => <div key={item.text} className="notice">Suggestion, not a confirmed answer: {item.text}</div>)}
            {detail.files.length > 0 && (
              <p>{detail.files.map((file) => <a key={file.id} href={`/api/admin/files/${file.id}`}>{file.filename || file.kind} </a>)}</p>
            )}
            <div className="footer-actions">
              <button className="primary" type="button" onClick={() => download("json")}>Export JSON</button>
              <button type="button" onClick={() => download("txt")}>Download text</button>
              <button type="button" onClick={() => void copyText()}>Copy text</button>
              <button type="button" onClick={() => void removeSession(detail.session.id)}>Delete session</button>
            </div>
            {detail.record.answers.map((item) => (
              <article key={item.id} className="q-card">
                <div className="qnum">{String(item.id).padStart(2, "0")} · {item.source}{item.skip_reason ? " · not asked" : ""}</div>
                <h3>{item.question}</h3>
                <p style={{ color: "var(--ink)" }}>{item.answer || item.skip_reason || "No answer yet"}</p>
                {item.sub_answers && (item.sub_answers.price || item.sub_answers.channel) && <p>Price: {item.sub_answers.price || "—"} · Where they buy: {item.sub_answers.channel || "—"}</p>}
                {item.follow_ups.map((follow) => <p key={follow.prompt}>Follow-up: {follow.prompt} — {follow.answer}</p>)}
                {item.extracted_fields.length > 0 && <p className="bar-note">{item.extracted_fields.map((field) => `${field.label} ${Math.round(field.confidence * 100)}%`).join(" · ")}</p>}
                {item.missing_fields.length > 0 && <p className="bar-note">Still thin: {item.missing_fields.join(", ")}</p>}
              </article>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
