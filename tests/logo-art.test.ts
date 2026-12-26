import test from "node:test";
import assert from "node:assert/strict";
import { renderLogoArt, supportedLogoName, type LogoArtSpec } from "../src/lib/identity-engine/logo-art";
import { validateProductionSvg } from "../src/lib/identity-engine/production-validator";

const base: LogoArtSpec = {
  name: "Ṣọlá & Ọ̀ṣun", style: "warm", layout: "horizontal", motif: "arch",
  seed: 7, spacing: 0, ink: "#24180F",
};

test("Wordmarks and symbols contain only bounded, production-compatible paths", () => {
  for (const style of ["warm","editorial","kinetic","geometric"] as const) {
    for (const layout of ["horizontal","stacked","monogram","symbol"] as const) {
      const svg=renderLogoArt({...base,style,layout});
      const result=validateProductionSvg(svg);
      assert.equal(result.status, "pass", JSON.stringify(result.checks.filter(c=>!c.passed)));
      assert.doesNotMatch(svg, /<text|<image|<script|style=|transform=|href=|Ṣọlá/i);
      assert.ok(result.viewBox);
      const parts=Array.from(svg.matchAll(/ d="([^"]+)"/g));
      assert.ok(parts.length>0);
      for (const [,d] of parts) {
        assert.match(d,/^M[MLQCZ\d. ]+Z$/);
        for(const [,x,y] of d.matchAll(/([\d.]+) ([\d.]+)/g)){
          assert.ok(+x>0 && +x<result.viewBox.width && +y>0 && +y<result.viewBox.height);
        }
      }
    }
  }
});
test("Accents survive composition, marks canonicalise, digits do not share a glyph", () => {
  const render=(name:string)=>renderLogoArt({...base,name});
  for (const name of ["Àmì","Yorùbá","Ọ̀ṣun","Ẹ̀kọ́","Ṣẹ́gun","Ọlá-ìṣẹ́","Èṣù","Àṣà","Olúwaṣẹ́un","Çáfé","TÓR Lab 02"]) {
    assert.ok(supportedLogoName(name));
    assert.equal(render(name),render(name.normalize("NFD")));
    assert.notEqual(render(name),render(name.normalize("NFD").replace(/\p{M}/gu,"")));
  }
  assert.equal(new Set(Array.from("0123456789",render)).size,10);
  for(const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,-–—:;!?'’‘&+/()#·") {
    assert.equal(validateProductionSvg(render("A"+c+"B")).status,"pass");
  }
});
test("Drawing is repeatable and direction, spacing, motif and layout all matter", () => {
  assert.equal(renderLogoArt(base),renderLogoArt({...base}));
  assert.notEqual(renderLogoArt({...base,spacing:-2}),renderLogoArt({...base,spacing:6}));
  assert.equal(new Set((["warm","editorial","kinetic","geometric"] as const).map(style=>renderLogoArt({...base,style}))).size,4);
  assert.equal(new Set((["horizontal","stacked","monogram","symbol"] as const).map(layout=>renderLogoArt({...base,layout}))).size,4);
  assert.equal(new Set((["arch","orbit","weave","fold","spark","stride"] as const).map(motif=>renderLogoArt({...base,layout:"symbol",motif}))).size,6);
});
test("Unsupported glyphs, untrusted markup, invalid parameters and over-budget art fail explicitly", () => {
  for(const name of ["", "   ", "A😀","東京","A\u200bB","<script>", "A\nB", "A".repeat(49)]){
    assert.equal(supportedLogoName(name),false);
    assert.throws(()=>renderLogoArt({...base,name}));
  }
  assert.throws(()=>renderLogoArt({...base,ink:'#123456" onload="alert(1)'}),/invalid_ink/);
  assert.throws(()=>renderLogoArt({...base,spacing:NaN}),/invalid_parameters/);
  assert.throws(()=>renderLogoArt({...base,seed:Infinity}),/invalid_parameters/);
  assert.throws(()=>renderLogoArt({...base,name:"O".repeat(42)}),/path_budget/);
});
