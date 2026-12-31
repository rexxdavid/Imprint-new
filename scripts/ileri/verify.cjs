// Read only the results of local browser runs. A clean render does not
// establish design equivalence, editorial approval or external availability.
const fs=require("node:fs"),path=require("node:path");
const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {dest}=require("./build.cjs");
const {checkMotionAssets}=require("./motion-assets.cjs");
const read=f=>fs.readFileSync(path.resolve(dest,f),"utf8");
const json=f=>JSON.parse(read(f));
const hash=s=>createHash("sha256").update(s).digest("hex");
const viewer=read("../../outputs/IMPRINT_Ileri_Comparison.html");
const data=JSON.parse(viewer.split('id="data" type="application/json">')[1].split("</script>")[0]);
const {rows,sequence}=data;
const expected=json("../studio/verification.json"),archive=fs.readFileSync(path.resolve(dest,"../studio/verified.zip"));
assert.equal(hash(archive),expected.zipDigest);
assert.equal(expected.kitFileCount,26);
assert.equal(expected.casePages,11);
assert.equal(archive.readUInt16LE(archive.length-12),expected.kitFileCount);
assert.equal(rows.length,115);
assert.equal(rows.filter(r=>!r.extra).length,83);
assert.equal(rows.filter(r=>!r.extra&&r.kind==="motion").length,27);
assert.equal(new Set(sequence).size,115);
const audit=json("audit.json");
assert.equal(audit.length,230);
const measured=new Map(audit.map(m=>[m.width+"/"+m.id,m]));
assert.equal(measured.size,230);
const summary={sha256:hash(viewer),rows:rows.length,paired:0,moving:0,headings:0,matched:0,controls:0};
function signature(samples,column){
  return new Set(samples.map(pair=>[pair[column].ink,pair[column].stamp].join(":"))).size;
}
const perWidth={};
for(const [width,height] of [[1366,800],[390,844]]){
  const folder="journey-"+width+"/",run=json(folder+"run.json");
  assert.deepEqual(run.map(r=>r.label),sequence);
  const counts={headings:0,matched:0,controls:0,small:0,overflow:0};
  perWidth[width]=counts;
  for(const step of run){
    assert.equal(step.height,height);
    assert.equal(step.width,width);
    counts.controls+=step.controls;
    counts.small+=step.small.length;
    counts.overflow+=step.overflow;
    const body=read(folder+step.label+".html");
    const row=rows.find(r=>r.id===step.label);
    assert.ok(row,"Missing scene "+step.label);
    const contents=row[width===390?"appMobile":"app"].map(i=>data.parts[i]).join("");
    checkMotionAssets(step.label,contents,expected.approvedLogo);
    assert.ok(contents.includes(body),"Stale capture "+step.label);
    if(/^(identity|studio)-/.test(step.label))assert.doesNotMatch(body,/Tola Adeyemi|Hand balm/i);
    if(["identity-founder","identity-logo-approved","identity-studio"].includes(step.label)){
      const svg=decodeURIComponent(body.match(/src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/)[1]);
      assert.equal(hash(svg),expected.vector);
      assert.ok(archive.includes(Buffer.from(svg)),"Archived vector differs");
    }
    if(step.label==="studio-files")assert.ok(body.includes(expected.kitFileCount+" files · ZIP"));
    const m=measured.get(width+"/"+step.label);
    assert.ok(m);
    assert.equal(m.problem,"",step.label);
    assert.equal(m.samples.length,row.kind==="motion"?5:1,step.label);
    for(const pair of m.samples){
      assert.equal(pair.length,2);
      for(const side of pair){
        assert.deepEqual([side.wide,side.tall,side.excess,side.broken],[width,height,0,0],step.label);
      }
    }
    if(["studio-bag","studio-curtain"].includes(row.id)){
      const mark=row.id==="studio-bag"?"bag":"reveal";
      assert.equal(m.samples[0][1].visibleMark,null,"Mark should enter with the animation");
      for(const sample of m.samples.slice(-2))assert.equal(sample[1].visibleMark,mark,"Logo did not appear in "+row.id);
    }
    if(row.extra)continue;
    summary.paired++;
    const [a,b]=m.samples.at(-1);
    if(a.heading&&b.heading){
      counts.headings++;
      if(a.heading===b.heading)counts.matched++;
    }
    if(row.kind==="motion"){
      assert.ok([0,1].every(i=>signature(m.samples,i)>1),"No motion in "+step.label);
      summary.moving++;
    }
  }
  assert.equal(counts.small,0);
  assert.equal(counts.overflow,0);
  for(const key of ["headings","matched","controls"])summary[key]+=counts[key];
}
const lines=["| # | Scene | Desktop px | Mobile px | Replay ms | Motion samples D · M |",
             "| --- | --- | --- | --- | --- | --- |"];
for(const [i,r] of rows.entries()){
  const [d,m]=[1366,390].map(w=>measured.get(w+"/"+r.id));
  const pair=(a,f)=>[r.extra?"–":f(a,0),f(a,1)].join(" / ");
  const sizes=a=>pair(a,(x,j)=>x.samples.at(-1)[j].heading||"–");
  const motion=a=>pair(a,(x,j)=>signature(x.samples,j));
  const moving=r.kind==="motion";
  lines.push(["",i+1,r.group+" · "+r.title,sizes(d),sizes(m),moving?d.ms:"–",
    moving?motion(d)+" · "+motion(m):"–",""].join(" | ").trim());
}
fs.writeFileSync(path.join(dest,"rows.md"),lines.join("\n")+"\n");
fs.writeFileSync(path.join(dest,"summary.json"),JSON.stringify({summary,perWidth},null,2));
console.log({summary,perWidth});
