"use client";

import { createContext, useContext, useRef, useState } from "react";
import type { AvaDNA } from "../src/lib/ava-supervisor";
import type { AvaMaterialContext, AvaMaterials } from "../src/lib/ava-materials";
import styles from "./ava.module.css";
import { editorDraft, referenceLink, type IntakeDraft } from "./client-intake";

export const IntakeContext = createContext<IntakeDraft | undefined>(undefined);
export const useIntakeDraft = () => useContext(IntakeContext);

const kinds = {
  logo: "Logo", name: "Name", colours: "Colours", typography: "Typography", packaging: "Packaging",
  photography: "Photography", guidelines: "Brand guidelines", website: "Website", social: "Social media", other: "Other",
};
const decisions = { undecided: "Not decided yet", keep: "Keep", refine: "Refine", replace: "Replace" };
const formats: Record<string, string> = { "image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WebP", "application/pdf": "PDF" };
type Asset = AvaMaterialContext["assets"][number];
type Decision = NonNullable<AvaDNA["assetDecisions"]>[number];
type Draft = Asset & { id: number; file?: File };
export type Upload = Asset & { file: File };

function AssetNote({ item, decision }: { item: Asset & { type?: string }; decision?: Decision }) {
  const { kind, disposition, note } = decision ?? item;
  const status = {
    not_reviewed: "File not reviewed", provisional: "Visual review to confirm",
    notes_only: "Founder’s notes only", failed: "File needs human review",
  };
  return <article>
    <strong>{kinds[kind === "photos" ? "photography" : kind as keyof typeof kinds]}</strong>
    <span>{decisions[disposition || "undecided"]}</span>
    {item.type && <small>Attached · {formats[item.type] || item.type}</small>}
    <p>{note}</p>
    {decision && <>
      <p><b>Direction</b> {decision.action}</p>
      <small>{status[decision.reviewStatus]}</small>
      {decision.openQuestion && <p><b>To resolve</b> {decision.openQuestion}</p>}
    </>}
  </article>;
}

type ReviewProps = {
  providerLabel?:string;
  preparing?: boolean;
  disabled?: boolean;
  receipts?: { mode: string; outcome: string }[];
  onReview?: (index: number) => void;
};

function FileReview({ item, index, more, question, preparing, disabled, receipts, onReview,providerLabel }: ReviewProps & {
  item: AvaMaterials["uploads"][number]; index: number; more: boolean; question?: string | null;
}) {
  const [consent, setConsent] = useState(false);
  if (item.review && !item.reviewFailed) return (
    <section className={styles.observations} data-testid={`ava-observations-${index}`}>
      <strong>Ava’s observations · To confirm</strong>
      <ul>{item.review.observations.map((note, i) => <li key={i}>{note}</li>)}</ul>
      {!preparing && item.review.question !== question && <p>{item.review.question}</p>}
      <small>Provisional interpretation. Please check it against the original file.</small>
    </section>
  );
  if (!onReview) return null;
  if (item.reviewFailed || receipts?.some(receipt => receipt.mode === `file:${index}`))
    return <p role="status" className={styles.notice} data-testid={`ava-review-failed-${index}`}>
      I couldn’t read this file reliably. {more ? "Try a clearer upload, describe the important parts in your answer, or continue with your notes." :
        "Describe the important parts in your answer or continue with your notes."} Your file and decision are saved.
    </p>;
  return (
    <div className={styles.fileReview}>
      <label>
        <input type="checkbox" data-testid={`ava-review-consent-${index}`} checked={consent} disabled={disabled}
          onChange={event => setConsent(event.target.checked)} />
        I agree to send this file to {providerLabel||"the selected AI provider"} for visual review. Providers may retain data for safety.
      </label>
      <div className={styles.actions}>
        <button type="button" disabled={disabled || !consent} data-testid={`ava-review-file-${index}`}
          onClick={() => { setConsent(false); onReview(index); }}>Review with Ava</button>
        <small>Optional · One attempt per file</small>
      </div>
    </div>
  );
}

export function SavedMaterials({ value, dna, ...review }: ReviewProps & { value: AvaMaterials; dna?: AvaDNA }) {
  const choices = dna?.assetDecisions;
  return (
    <details open={!!choices?.length || !!review.preparing} className={styles.savedMaterials} data-testid="ava-saved-materials">
      <summary>Brand materials <span>{value.stage === "new" ? "New brand" : "Established brand"}</span></summary>
      <p>{dna?.materialAttribution || "Founder’s notes · IMPRINT does not visit these websites."}</p>
      <article><strong>Business</strong><p>{value.business}</p></article>
      {value.keep && <article><strong>What stays</strong><p>{value.keep}</p></article>}
      {value.change && <article><strong>What changes</strong><p>{value.change}</p></article>}
      {value.references.map((ref, index) => {
        const link = referenceLink(ref.url);
        return <article key={index}>
          <strong>Reference {index + 1}</strong>
          {link && <a href={link} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{ref.url}</a>}
          {ref.admire && <p><b>Admire</b> {ref.admire}</p>}
          {ref.avoid && <p><b>Avoid</b> {ref.avoid}</p>}
        </article>;
      })}
      {!!choices?.length && <h3>Asset decisions</h3>}
      {value.assets.map((item, index) => <AssetNote key={index} item={item} decision={choices?.[index]} />)}
      {value.uploads.map((item, index) => {
        const choice = choices?.[value.assets.length + index];
        return <div key={index}>
          <AssetNote item={item} decision={choice} />
          <FileReview item={item} index={index} more={value.uploads.length < 3} question={choice?.openQuestion} {...review} />
        </div>;
      })}
    </details>
  );
}

type Props = {
  initial?: AvaMaterials;
  busy: boolean;
  cancel: () => void;
  save: (context: AvaMaterialContext, uploads: Upload[]) => Promise<number>;
};

export function MaterialsEditor({ initial, busy, cancel, save }: Props) {
  const intake = useIntakeDraft();
  // Only seed a new editor. Saved server state always wins on restore or partial upload.
  const [seed] = useState(() => editorDraft(initial ? {} : intake ?? {}));
  const [stage, setStage] = useState<AvaMaterialContext["stage"] | "">(initial?.stage ?? "");
  const [business, setBusiness] = useState(initial?.business ?? "");
  const [keep, setKeep] = useState(initial?.keep ?? "");
  const [change, setChange] = useState(initial?.change ?? "");
  const [refs, setRefs] = useState(initial?.references ?? seed.references);
  const [assets, setAssets] = useState<Draft[]>((initial?.assets ?? seed.rows).map((item, id) => ({ ...item, id })));
  const ids = useRef(assets.length);
  const [message, setMessage] = useState("");
  const attached = initial?.uploads ?? [];
  const patch = (id: number, fields: Partial<Draft>) =>
    setAssets(rows => rows.map(item => item.id === id ? { ...item, ...fields } : item));

  async function submit() {
    if (!stage || !business.trim()) return setMessage("Choose a brand stage and briefly describe the business.");
    const notes = [business, keep, change, ...refs.flatMap(item => [item.admire, item.avoid]), ...assets.map(item => item.note)];
    if (notes.some(note => /https?:\/\/|www\./i.test(note))) return setMessage("Put website links in the reference URL fields only.");
    for (const [i, ref] of refs.entries()) {
      if (!referenceLink(ref.url)) return setMessage(`Use a public HTTPS website for reference ${i + 1}. Remove any credentials, port, query or fragment.`);
      if (!ref.admire.trim() && !ref.avoid.trim()) return setMessage(`Tell me what to admire or avoid in reference ${i + 1}.`);
    }
    const uploads: Upload[] = [];
    const descriptions: Asset[] = [];
    for (const [i, item] of assets.entries()) {
      if (!item.note.trim()) return setMessage(`Add a description for brand asset ${i + 1}.`);
      const { kind, disposition, note, file } = item;
      if (!file) descriptions.push({ kind, disposition, note });
      else {
        if (!Object.hasOwn(formats, file.type) || !file.size || file.size > 1_000_000)
          return setMessage(`Choose a PNG, JPEG, WebP or PDF up to 1 MB for brand asset ${i + 1}.`);
        uploads.push({ kind, disposition, note, file });
      }
    }
    if (descriptions.length > 6 || uploads.length + attached.length > 3)
      return setMessage("You can save six descriptions without files and three with files.");
    setMessage("");
    const saved = await save({ stage, business, keep, change, references: refs, assets: descriptions }, uploads);
    // Already accepted uploads must never be resent when another file fails.
    if (saved) {
      const accepted = uploads.slice(0, saved);
      setAssets(rows => rows.filter(item => !item.file || !accepted.some(entry => entry.file === item.file)));
    }
  }

  return (
    <form className={styles.materials} autoComplete="off" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className={styles.overline}>Optional · Brand discovery</div>
      <h1>{intake && !initial ? "A little about your business" : "Existing brand & references"}</h1>
      <p>Give me a little context before we talk. I’ll use your descriptions. IMPRINT saves links without visiting them or sending them to Ava. Files are sent to the provider named in the review permission only when you separately authorise a visual review.</p>
      <fieldset disabled={busy}>
        <label>Brand stage
          <select required data-testid="ava-stage" value={stage} onChange={event => setStage(event.target.value as typeof stage)}>
            <option value="">Choose a stage</option>
            <option value="new">New brand</option>
            <option value="established">Established brand</option>
          </select>
        </label>
        <label>What does the business do?
          <textarea data-testid="ava-business" rows={3} maxLength={600} required value={business}
            onChange={event => setBusiness(event.target.value)} placeholder="What do you offer, and who is it for?" />
        </label>
        <div className={styles.notePair}>
          <label>What should stay?
            <textarea data-testid="ava-keep" rows={3} maxLength={600} value={keep} onChange={event => setKeep(event.target.value)} />
          </label>
          <label>What should change?
            <textarea data-testid="ava-change" rows={3} maxLength={600} value={change} onChange={event => setChange(event.target.value)} />
          </label>
        </div>

        <h2>Brands you admire</h2>
        <p>Add up to three public HTTPS links. Leave out tracking parameters. Tell me what draws you in or what you’d avoid.</p>
        {refs.map((ref, i) => {
          function update(field: keyof typeof ref, value: string) {
            setRefs(items => items.map((item, j) => j === i ? { ...item, [field]: value } : item));
          }
          return <section key={i}>
            <div className={styles.tools}>
              <h3>Reference {i + 1}</h3>
              <button type="button" aria-label={`Remove reference ${i + 1}`} onClick={() => setRefs(items => items.filter((_, j) => i !== j))}>Remove</button>
            </div>
            <label>Website
              <input type="url" required maxLength={300} data-testid={`ava-reference-url-${i}`} value={ref.url}
                placeholder="https://example.com" onChange={event => update("url", event.target.value)} />
            </label>
            <div className={styles.notePair}>
              <label>What do you admire?
                <textarea rows={3} data-testid={`ava-admire-${i}`} value={ref.admire} maxLength={300} onChange={event => update("admire", event.target.value)} />
              </label>
              <label>What should we avoid?
                <textarea rows={3} data-testid={`ava-avoid-${i}`} value={ref.avoid} maxLength={300} onChange={event => update("avoid", event.target.value)} />
              </label>
            </div>
          </section>;
        })}
        {refs.length < 3 && <button type="button" data-testid="ava-add-reference"
          onClick={() => setRefs(items => [...items, { url: "", admire: "", avoid: "" }])}>+ Add a reference</button>}

        <h2>Brand assets</h2>
        <p>Describe up to six items and attach up to three additional files. Choose PNG, JPEG, WebP or PDF files up to 1 MB each. Remove private details and metadata first.</p>
        {attached.length > 0 && <div className={styles.savedMaterials}>
          <strong>Already attached</strong>
          {attached.map((item, i) => <AssetNote key={i} item={item} />)}
        </div>}
        {assets.map((item, i) => (
          <section key={item.id}>
            <div className={styles.tools}>
              <h3>Asset {i + 1}</h3>
              <button type="button" aria-label={`Remove asset ${i + 1}`}
                onClick={() => setAssets(rows => rows.filter(row => row.id !== item.id))}>Remove</button>
            </div>
            <div className={styles.notePair}>
              <label>Type
                <select data-testid={`ava-kind-${i}`} value={item.kind === "photos" ? "photography" : item.kind} onChange={event => patch(item.id, { kind: event.target.value as Asset["kind"] })}>
                  {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              <label>What should happen?
                <select data-testid={`ava-disposition-${i}`} value={item.disposition || "undecided"}
                  onChange={event => patch(item.id, { disposition: event.target.value as Asset["disposition"] })}>
                  {Object.entries(decisions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
            </div>
            <label>Your description
              <textarea data-testid={`ava-note-${i}`} maxLength={300} required rows={3} value={item.note}
                placeholder="Describe the asset and why it matters." onChange={event => patch(item.id, { note: event.target.value })} />
            </label>
            {item.file && <p>Selected file · {item.file.name}</p>}
            {attached.length < 3 && <label>{item.file ? "Choose a replacement file" : "Attach a file (optional)"}
              <input data-testid={`ava-file-${i}`} type="file" accept="image/png,image/jpeg,image/webp,application/pdf"
                onChange={event => patch(item.id, { file: event.target.files?.[0] })} />
            </label>}
            {item.file && <button type="button" data-testid={`ava-detach-${i}`}
              onClick={() => patch(item.id, { file: undefined, id: ids.current++ })}>
              Remove file and keep notes
            </button>}
          </section>
        ))}
        {assets.length + attached.length < 9 && <button type="button" data-testid="ava-add-asset" onClick={() => {
          const id = ids.current++;
          setAssets(rows => [...rows, { id, kind: "logo", disposition: "undecided", note: "" }]);
        }}>+ Add an asset</button>}
      </fieldset>
      {message && <p role="alert" className={styles.notice}>{message}</p>}
      <small>You can edit notes until your first answer. Once saved, attached files and their descriptions stay with this conversation.</small>
      <div className={styles.actions}>
        <button type="submit" className={styles.primary} data-testid="ava-save-materials" disabled={busy}>
          {busy ? "Saving…" : "Save & check materials"}
        </button>
        <button type="button" data-testid="ava-cancel-materials" disabled={busy} onClick={cancel}>{initial ? "Cancel" : "Skip and start with Ava"}</button>
      </div>
    </form>
  );
}
