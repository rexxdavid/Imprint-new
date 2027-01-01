import test from "node:test";
import assert from "node:assert/strict";
import { colourCode, emptyMaterial, editorDraft, referenceLink } from "../components/client-intake";
import { materialEvidence, parseMaterials } from "../src/lib/ava-materials";

test("a fresh folder is empty and adding a kept name preserves spelling and accents", () => {
  assert.deepEqual(editorDraft({}), {rows:[],references:[]});
  assert.deepEqual(editorDraft({name:{...emptyMaterial("name"),value:"  Àmì  "}}).rows,
    [{kind:"name", disposition:"keep", note:"Àmì"}]);
  assert.equal(colourCode("Ff7a0D"),"#FF7A0D");
  assert.equal(colourCode("#fcfcff"),"#FCFCFF");
  assert.equal(colourCode("#ddd"),null);
  assert.equal(colourCode("url(javascript:1)"),null);
});

test("draft files stay separate from Ava notes, and each protected detail reaches the editor", () => {
  const file=new File(["a"],"private-source.png",{type:"image/png"});
  const {rows,references}=editorDraft({
    logo:{...emptyMaterial("logo"),value:"An open book",disposition:"refine",preserve:"the original spine",uploads:[file]},
    colours:{...emptyMaterial("colours"),value:"#F5BC22 #BD4922"},
    typography:{...emptyMaterial("typography"),value:"Instrument Sans",disposition:"undecided"},
    other:{...emptyMaterial("other"),value:"Photographs of the binding",reference:"https://example.com/work"}
  });
  assert.equal(rows[0].file,file);
  assert.equal(rows[0].note,"An open book Keep the original spine");
  assert.equal(rows[1].disposition,"keep");
  assert.equal(rows[2].disposition,"undecided");
  const materials=parseMaterials({stage:"established",business:"Book repairs",keep:"",change:"",
    assets:rows.map(({file:_,...asset})=>asset),references});
  const evidence=JSON.stringify(materialEvidence(materials));
  assert.ok(evidence.includes("Inspiration only. Photographs of the binding"));
  assert.doesNotMatch(evidence,/private-source|example\.com/);
  assert.equal(referenceLink("https://example.com/work"),"https://example.com/work");
  assert.equal(referenceLink("https://example.com/?key=1"),null);
  assert.equal(referenceLink("ftp://files.example.com/work"),null);
});
