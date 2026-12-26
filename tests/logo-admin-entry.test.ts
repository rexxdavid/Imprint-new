import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Admin logo briefs use the completed interview ID and require the server's Identity switch", async () => {
  const page = await readFile("app/admin/page.tsx", "utf8");
  const admin = await readFile("components/AdminApp.tsx", "utf8");
  const report = await readFile("components/AvaAdminReport.tsx", "utf8");
  assert.match(page, /identitySystemEnabled\(\) && process\.env\.IMPRINT_ENABLE_ADMIN_LOGO_TEST !== "0"/);
  assert.match(page, /<AdminApp logoBriefEnabled=\{logoBriefEnabled\}/);
  assert.match(admin, /<AvaAdminReport\s+[^>]*sessionId=\{detail\.session\.id\}[^>]*logoBriefEnabled=\{logoBriefEnabled\}/);
  assert.match(report, /logoBriefEnabled && m\.done && summary\.turns>0 && sessionId/);
  assert.ok(report.includes('`/logo#project=${encodeURIComponent(sessionId)}`'));
  assert.match(report, /page==="Refined Brand DNA" && logoBriefHref/);
  assert.match(report, /href=\{logoBriefHref\} target="_blank" rel="noreferrer">Open logo brief/);
  assert.match(report, /<NamingStudio readOnly [^>]*adminLogoBriefHref=\{logoBriefHref\}/);
});

test("Only the admin review of a confirmed finalist offers the logo brief, with no automatic start", async () => {
  const naming = await readFile("components/naming/NamingStudio.tsx", "utf8");
  const customer = await readFile("components/AvaConsultation.tsx", "utf8");
  assert.doesNotMatch(customer, /adminLogoBriefHref|logo#project=/);
  const review = naming.slice(naming.indexOf('data-testid="naming-complete"'), naming.indexOf("<IdentityComingSoonGate"));
  assert.match(review, /readOnly && adminLogoBriefHref && !token && !initial && !previewResult && !view\.progress/);
  assert.match(review, /winner\.mode===pick\.mode && winner\.saved\.includes\(pick\.index\) && !winner\.rejected\?\.includes\(pick\.index\)/);
  assert.match(review, /href=\{adminLogoBriefHref\} target="_blank" rel="noreferrer">Open logo brief/);
  assert.doesNotMatch(review, /fetch\(|window\.open|location\./);
  assert.match(naming, /<IdentityComingSoonGate token=\{token\} readOnly=\{readOnly\}/);
});
