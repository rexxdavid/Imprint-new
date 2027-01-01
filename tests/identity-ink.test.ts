import assert from "node:assert/strict";
import test from "node:test";
import { validateProductionSvg } from "../src/lib/identity-engine/production-validator";

function drawing(attributes: string, d = "M20 20L80 20L80 80L20 80Z") {
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path '+
    attributes+' d="'+d+'"/></svg>';
}
function finite(svg: string) {
  return validateProductionSvg(svg).checks.find(check => check.id === "finite_coordinates")?.passed;
}

test("Production validation keeps exponent-like ink colours intact", () => {
  for (const ink of ["#1E3962", "#1e3962", "#2E9999", "#1F3962"]) {
    assert.equal(validateProductionSvg(drawing('fill="'+ink+'"')).status, "pass", ink);
    assert.equal(finite(drawing("stroke='"+ink+"'")), true);
    assert.equal(finite(drawing('style="fill:'+ink+';stroke-width:1"')), true);
  }
  assert.equal(finite(drawing('id="piece1E3962" fill="#123456"')), true);
});

test("Exponent overflow and non-finite geometry still fail, including next to ink colours", () => {
  for (const invalid of ["1E3962", "-2e+555", "Infinity", "NaN"]) {
    const svg = drawing('fill="#1E3962"');
    assert.equal(finite(svg.replace("L80", "L"+invalid)), false);
    assert.equal(finite(svg.replace("100 100", invalid+" 100")), false);
    assert.equal(finite(drawing('transform="scale('+invalid+')"')), false);
    assert.equal(finite(drawing('style="fill:#1E3962;stroke-width:'+invalid+'"')), false);
  }
  assert.equal(finite(drawing('fill="#1E3962"', "M2e1 20L8E+1 80L20 80Z")), true);
});
