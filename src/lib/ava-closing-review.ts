import { confirmSpellings, spellingReview, type AvaMemory } from "./ava-supervisor";

// Older interview versions had no language slot. On resume, offer just
// the missing question. Preserve the original order, skips and spellings.
// No saved state changes until a consented user submits the form.
export function closingMemory(m:AvaMemory):AvaMemory {
  const saved=m.spellings??[];
  if (!m.done || saved.length>=5 || saved.some(s=>s.kind==="language")) return m;
  const language=spellingReview(m).find(s=>s.kind==="language");
  return language ? {...m,spellings:[...saved,language]} : m;
}

// Use the locked state and accept values only for the fields we showed.
export function savePendingSpellings(m:AvaMemory, values:unknown):AvaMemory["spellings"] {
  const rows=closingMemory(m).spellings??[];
  if (rows.length>5) return;
  const pending=rows.filter(s=>s.value===undefined);
  const saved=confirmSpellings({...m,spellings:pending},values);
  if (!saved) return;
  let index=0;
  return rows.map(row=>row.value===undefined ? saved[index++] : row);
}
