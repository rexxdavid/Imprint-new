// Read only the results of local browser runs. A clean render does not
// establish design equivalence, editorial approval or external availability.
const fs=require("node:fs"),path=require("node:path");
const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {dest}=require("./build.cjs");
const {compareMotion,flight}=require("./motion-parity.cjs");
const {checkMotionAssets}=require("./motion-assets.cjs");
const read=f=>fs.readFileSync(path.resolve(dest,f),"utf8");
const json=f=>JSON.parse(read(f));
const hash=s=>createHash("sha256").update(s).digest("hex");
const trial=require("./trial.cjs");
const viewer=read(trial.comparison);
const data=JSON.parse(viewer.split('id="data" type="application/json">')[1].split("</script>")[0]);
const {rows,sequence}=data;
const expected=json("../studio/verification.json"),archive=fs.readFileSync(path.resolve(dest,"../studio/verified.zip"));
assert.equal(hash(archive),expected.zipDigest);
assert.equal(expected.productionCount,51);
assert.equal(expected.kitFileCount,25+expected.productionCount);
assert.equal(expected.vector,hash(read("../studio/Logo.svg")));
assert.equal(expected.approvedLogo,hash(fs.readFileSync(path.resolve(dest,"../studio/Logo.png"))));
assert.equal(expected.casePages,11);
assert.equal(archive.readUInt16LE(archive.length-12),expected.kitFileCount);
assert.equal(rows.length,120);
assert.equal(rows.filter(r=>!r.extra).length,83);
assert.equal(rows.filter(r=>!r.extra&&r.kind==="motion").length,27);
assert.equal(new Set(sequence).size,120);
const audit=json("audit.json");
assert.equal(audit.length,240);
const measured=new Map(audit.map(m=>[m.width+"/"+m.id,m]));
assert.equal(measured.size,240);
const summary={sha256:hash(viewer),rows:rows.length,paired:0,moving:0,headings:0,matched:0,controls:0};
function signature(samples,column){
  return new Set(samples.map(pair=>[pair[column].ink,pair[column].stamp].join(":"))).size;
}
const perWidth={};
for(const [width,height] of [[1366,800],[390,844]]){
  const dimensions=id=>measured.get(width+"/"+id).samples.at(-1)[1];
  assert.deepEqual(dimensions("studio-bag").bar,dimensions("studio-curtain").bar,"Motion header shifted");
  const coordinates=tabs=>tabs.map(({selected,bg,clipped,...box})=>box);
  const layout=coordinates(dimensions("studio-set").tabGeometry);
  assert.deepEqual(dimensions("studio-set").tabLabels.map(t=>[t.title,t.short]),trial.tabs);
  for(const id of ["studio-case-0","studio-story","studio-guide","studio-files"]){
    assert.deepEqual(dimensions(id).tabLabels,[],id+" should not abbreviate reveal tabs");
  }
  for(const id of ["studio-set","studio-item-0","studio-item-1","studio-item-2","studio-case-0","studio-story","studio-guide","studio-files"]){
    const {tabGeometry:tabs,bar}=dimensions(id);
    assert.deepEqual(bar,dimensions("studio-set").bar,id+" stage bar");
    assert.equal(tabs.length,4);
    assert.equal(tabs.filter(t=>t.selected).length,1);
    assert.deepEqual(coordinates(tabs),layout,id+" tabs moved");
    for(const t of tabs){
      assert.ok(!t.clipped&&t.height>=44&&t.width>=44&&t.radius==="32px",id+" tab size");
      assert.equal(t.bg,t.selected?"rgb(32, 36, 29)":"rgba(0, 0, 0, 0)");
    }
  }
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
    // Check the live positions independently of the portable viewer's resize.
    if(step.label==="name-flight"||step.label==="name-wordflight"){
      const saved=body.match(/data-recorded-motion="([^"]+)"/);
      assert.ok(saved,"Missing original fingerprint flight");
      const {landing,departure,frames}=JSON.parse(saved[1].replaceAll("&quot;",'"'));
      const original=flight({destination:landing,frames:frames.map(({offset,...f})=>({...f,at:offset}))},step.label==="name-wordflight");
      assert.ok(departure.width>0&&Math.abs(original[0].scale-departure.width/285)<.00001,"Wrong fingerprint start size");
    }
    if(/^name-(flight|results|wordflight|words|saved|detail|confirm)$/.test(step.label)){
      assert.doesNotMatch(body,/Current rounds|naming-history|naming-mode-|Yorùbá · 10 body care names/i);
    }
    if(trial.coffee){
      const words=body.replace(/<[^>]*>/g," ").replace(/\s+/g," ");
      assert.doesNotMatch(words,/Ìlérí|Tola Adeyemi|shea-baobab|body oils|hand balm|Port Harcourt|Calabar|amber glass|skincare|Yorùbá/i,"Unrelated founder in "+step.label);
      if(/^(identity|studio)-/.test(step.label))assert.doesNotMatch(words,/cold brew/i,"Unapproved offer in "+step.label);
      if(["name-done","identity-founder","identity-studio","studio-story","studio-files"].includes(step.label))
        assert.match(words,/Dawnfold/,step.label);
    }else if(/^(identity|studio)-/.test(step.label))assert.doesNotMatch(body,/Tola Adeyemi|Hand balm/i);
    if(["identity-founder","identity-logo-approved","identity-studio"].includes(step.label)){
      const svg=decodeURIComponent(body.match(/src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/)[1]);
      assert.equal(hash(svg),expected.vector);
      assert.ok(archive.includes(Buffer.from(svg)),"Archived vector differs");
    }
    if(step.label==="identity-production")assert.ok(body.includes("Planned files <span>"+expected.productionCount+"</span>"));
    if(step.label==="studio-files")assert.ok(body.includes(expected.kitFileCount+" files · ZIP"));
    const m=measured.get(width+"/"+step.label);
    assert.ok(m);
    for(const label of dimensions(step.label).tabLabels){
      assert.ok(label.named&&label.fullVisible===(width===1366)&&label.shortVisible===(width===390),
        step.label+" · "+label.title+" · wrong tab label at "+width);
    }
    assert.equal(m.problem,"",step.label);
    assert.equal(m.samples.length,row.id==="identity-to-type"?10:row.kind==="motion"?5:1,step.label);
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
      compareMotion(m);
      summary.moving++;
    }
  }
  assert.equal(counts.small,0);
  assert.equal(counts.overflow,0);
  for(const key of ["headings","matched","controls"])summary[key]+=counts[key];
}
assert.equal(summary.matched,summary.headings,"Comparable heading sizes must match the demo");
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
