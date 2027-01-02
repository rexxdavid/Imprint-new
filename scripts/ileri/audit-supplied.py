"""Audit the two original Ìlérí downloads read-only. Run from the repository root.

python3 scripts/ileri/audit-supplied.py <kit.zip> <extras.zip> > audit.json
Requires pypdf, pypdfium2, Pillow and the normal app dependencies.
Local OCR setup is documented in scripts/local-proof-ocr.cjs.
The output is evidence for review, never an approval or a new manifest.
"""
import hashlib
import io
import json
import os
import re
import subprocess
import sys
from decimal import Decimal
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

import pypdfium2
from PIL import Image
from pypdf import PdfReader


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_bundle(data):
    with ZipFile(io.BytesIO(data)) as bundle:
        names = bundle.namelist()
        require(len(names) == len(set(names)) <= 256, "Duplicate or excessive entries")
        require(sum(entry.file_size for entry in bundle.infolist()) < 160_000_000, "Oversize archive")
        require(all(not name.startswith("/") and ".." not in Path(name).parts for name in names), "Invalid path")
        return {name: bundle.read(name) for name in names if not name.endswith("/")}


def metrics(image):
    image.load()
    extrema = image.getextrema()
    require(any(lo < hi for lo, hi in extrema), "Blank image")
    require(image.getbbox() is not None, "Transparent image")
    return {"width": image.width, "height": image.height, "mode": image.mode}


def inventory(files):
    entries = []
    for path, data in files.items():
        require(data, "Empty file: " + path)
        row = {"path": path, "bytes": len(data), "sha256": digest(data)}
        if path.endswith((".jpg", ".png")):
            with Image.open(io.BytesIO(data)) as image:
                require(image.format == ("JPEG" if path.endswith(".jpg") else "PNG"), "Wrong format")
                row.update(metrics(image))
        elif path.endswith((".txt", ".md", ".json", ".jsonl")):
            data.decode("utf8")
        entries.append(row)
    return entries


def inspect_pdf(data, pages, readings):
    reader = PdfReader(io.BytesIO(data), strict=True)
    doc = pypdfium2.PdfDocument(data)
    require(len(reader.pages) == len(doc) > 0, "PDF page tree mismatch")
    report = []
    for i, page in enumerate(reader.pages, 1):
        resources = page["/Resources"]
        stream = resources["/XObject"]["/PageImage"]
        require(stream["/Filter"] == "/DCTDecode", "Unrecognised page format")
        jpeg = stream.get_data()
        if pages is not None:
            require(jpeg == pages[f"Pages/{i:02}.jpg"], "Case PDF and JPG differ")
        else:
            readings[f"Brand guide/{i:02}.jpg"] = jpeg
        require(b"/PageImage Do" in page.get_contents().get_data(), "Unused page image")
        with Image.open(io.BytesIO(jpeg)) as raw:
            source = metrics(raw)
        rendered = doc[i - 1].render(scale=1)
        report.append({"page": i, "jpeg": digest(jpeg), "embedded": source,
                       "rendered": metrics(rendered.to_pil()), "matchesCaseJpg": True if pages is not None else None,
                       "fonts": len(resources.get("/Font", {})), "textCharacters": len(page.extract_text())})
        rendered.close()
    doc.close()
    if pages is not None:
        require(len(report) == sum(k.startswith("Pages/") for k in pages), "Extra case pages")
    return report


def spend(extras, study):
    logs = [json.loads(line, parse_float=Decimal) for line in extras["spend-log.jsonl"].splitlines()]
    scorecard = extras["FOUNDER_SCORECARD.md"].decode()
    counts, deltas, errors = {}, {}, {}
    total = Decimal(0)
    window = []
    for i, row in enumerate(logs, 1):
        model = row.get("realModel") or row.get("url") or "n/a"
        key = row["provider"] + " / " + model
        group = counts.setdefault(key, {"rows": 0, "sumUSD": Decimal(0)})
        group["rows"] += 1
        group["sumUSD"] += row["cost_usd"]
        total += row["cost_usd"]
        delta = total - row["cumulative_usd"]
        if delta:
            deltas.setdefault(str(delta), []).append(i)
        if row.get("status", 0) >= 400:
            errors[i] = [row["status"], row["cost_usd"]]
        if study["created"] <= row["ts"] <= study["updated"]:
            window.append(i)
    lines = re.findall(r"\| `([^`]+)` \| (\d+) \| \$([\d.]+) \|", scorecard)
    require(set(counts) == {key for key, _, _ in lines}, "Scorecard model groups differ")
    for key, n, cost in lines:
        group = counts[key]
        group["scorecardUSD"] = Decimal(cost)
        group["deltaUSD"] = group["sumUSD"] - Decimal(cost)
        require(group["rows"] == int(n) and round(group["sumUSD"], 4) == Decimal(cost), "Group mismatch")
    n, value = re.search(r"\| \*\*Total\*\* \| \*\*(\d+)\*\* \| \*\*\$([\d.]+)", scorecard).groups()
    require(len(logs) == int(n) and round(total, 4) == Decimal(value), "Scorecard total differs")
    return {"rows": len(logs), "totalUSD": total, "finalCounterUSD": logs[-1]["cumulative_usd"],
            "scorecardUSD": value, "sumLessScorecardUSD": total - Decimal(value),
            "sumOfRoundedGroupsUSD": sum(Decimal(c) for _, _, c in lines),
            "cumulativeShortfallsUSD": deltas, "errorRows": errors, "models": counts,
            "logoStudyRecordedUSD": sum(v["costUSD"] for versions in study["book"].values() for v in versions),
            "studyWindowOnlyNotStageAttribution": {"rows": window,
                "sumUSD": sum(logs[i - 1]["cost_usd"] for i in window)},
            "unattributedRows": sum("stage" not in row for row in logs)}


def node(source, payload):
    # Keep the worker offline. No credentials, project environment or shell.
    env = {k: os.environ[k] for k in ("PATH", "IMPRINT_LOCAL_OCR_MODULES") if k in os.environ}
    return json.loads(subprocess.run(["node", "--import", "tsx", "-e", source], input=payload,
                                     env=env, timeout=30, stdout=subprocess.PIPE, check=True).stdout)


def inspect_original(kit_zip, extra_zip):
    kit, extras = read_bundle(kit_zip), read_bundle(extra_zip)
    history = read_bundle(extras["Logo_case_study_from_Identity.zip"])
    identity = json.loads(kit["Identity/Identity.json"])
    study = json.loads(history["process.json"], parse_float=Decimal)
    require(identity["name"] == study["brief"]["name"], "Inconsistent brand")
    evidence = {"brand": identity["name"], "kitSha256": digest(kit_zip), "extrasSha256": digest(extra_zip),
                "kit": inventory(kit), "extras": inventory(extras), "history": inventory(history)}
    references = []
    for versions in study["book"].values():
        for v in versions:
            for record in [v, v["development"]["rough"], v["development"]["master"]]:
                path = record["original"]
                require(digest(history[path]) == record["sha256"], "Study mismatch: " + path)
                references.append(path)
    evidence["verifiedStudyImages"] = references
    evidence["savedChoice"] = study["choice"]
    evidence["promiseThreadMatches"] = [k for k in references if history[k] == extras["Promise_Thread_logo.png"]]
    evidence["spend"] = spend(extras, study)
    evidence["linkedApplications"] = [a[k] for a in identity["applications"] for k in ("inUse", "layoutSketch")]
    evidence["linkedVisuals"] = [f"Visuals/{i+1:02}.png" for i in range(len(identity["visuals"]))]
    require(all(k in kit for k in evidence["linkedApplications"] + evidence["linkedVisuals"]), "Missing visual")
    evidence["fonts"] = identity["fonts"]
    evidence["colours"] = identity["colours"]
    evidence["productionFolders"] = sorted({name.split("/")[0] for name in kit if "/" in name})
    evidence["productionExtras"] = [k for k in kit if k.lower().endswith((".eps", ".ico", ".webp"))]
    pictures = {k: b for k, b in kit.items() if k.endswith((".png", ".jpg"))}
    evidence["case"] = inspect_pdf(kit["Case study.pdf"], kit, pictures)
    evidence["guide"] = inspect_pdf(kit["Brand guide.pdf"], None, pictures)
    svg = kit["Identity/Logo.svg"]
    root = ElementTree.fromstring(svg)
    require(root.tag == "{http://www.w3.org/2000/svg}svg" and len(root) > 0 and all(
        a.tag.endswith("}path") and set(a.attrib) <= {"fill", "fill-rule", "d"} and
        re.fullmatch("#[0-9a-fA-F]{6}", a.attrib["fill"]) for a in root), "Not a path logo")
    import base64
    evidence["logoAndCopy"] = node("""
      const sharp=require("sharp");
      const {deliveryCopyIssue}=require("./src/lib/studio-live/publication.ts");
      const {svg,png,identity}=JSON.parse(require("fs").readFileSync(0));
      (async()=>{
        const fromSvg=await sharp(Buffer.from(svg)).resize(1400,900,{fit:"contain",background:"#ffffff00"})
          .ensureAlpha().raw().toBuffer();
        const pixels=await sharp(Buffer.from(png,"base64")).ensureAlpha().raw().toBuffer();
        console.log(JSON.stringify({sameRGBA:fromSvg.equals(pixels),
          visualIssues:identity.visuals.map(v=>deliveryCopyIssue(v.purpose)??null)}));
      })();
    """, json.dumps({"svg": svg.decode(), "png": base64.b64encode(kit["Identity/Logo.png"]).decode(),
                     "identity": identity}).encode())
    if os.environ.get("IMPRINT_LOCAL_OCR_MODULES"):
        evidence["ocr"] = {name: node("""
          const {readProofText}=require("./src/lib/studio-live/proof-inspection.ts");
          const {deliveryCopyIssue}=require("./src/lib/studio-live/publication.ts");
          readProofText(require("fs").readFileSync(0)).then(s=>console.log(JSON.stringify({
            characters:s.length,issue:deliveryCopyIssue(s)??null,sceneBrief:/show the/i.test(s)
          })));
        """, data) for name, data in pictures.items()}
    return evidence


if __name__ == "__main__":
    require(len(sys.argv) == 3, "Provide the historical kit and extras ZIP paths")
    print(json.dumps(inspect_original(*(Path(path).read_bytes() for path in sys.argv[1:])),
                     indent=2, default=str, ensure_ascii=False))
