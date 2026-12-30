import assert from "node:assert/strict";
import test from "node:test";
import {namingNoteOptions} from "../components/naming/note-suggestions";

const prefs={notes:"Use my own spelling, please.",styles:["Warm","Playful"],freedom:"inspired" as const};
const scope={balance:"balanced" as const,marksRequired:true};

test("Naming note previews preserve existing words and reflect chosen qualities in order",()=>{
  const ideas=namingNoteOptions(prefs,scope,false,false);
  assert.ok(ideas.length>1);
  assert.match(ideas[0],/warm and playful/);
  assert.ok(ideas.every(note=>note.startsWith(prefs.notes+" ")&&note.length<=220));
  assert.doesNotMatch(ideas.join(" "),/child|tone marks/);
  assert.match(namingNoteOptions(prefs,scope,true,false).join(" "),/child/);
  assert.match(namingNoteOptions(prefs,scope,false,true).join(" "),/tone marks/);
});

test("Ava never clips a founder’s words or repeats an accepted suggestion",()=>{
  const first=namingNoteOptions(prefs,scope,false,false)[0];
  for (const option of namingNoteOptions({...prefs,notes:first},scope,false,false)) {
    assert.equal(option.match(/warm and playful/g)?.length,1);
  }
  assert.deepEqual(namingNoteOptions({...prefs,notes:"a".repeat(219)},scope,false,false),[]);
});
