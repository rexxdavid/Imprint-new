// Build from the original-demo side of the user's 83-scene comparison index.
// The other side always comes from a locally completed browser run.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const esbuild=require("esbuild"),{dest}=require("./build.cjs");
const trial=require("./trial.cjs");
const read=file=>fs.readFileSync(file,"utf8");
const js=read(process.argv[2]).split('id="data" type="application/json">')[1].split("</script>")[0];
const ref=JSON.parse(js);
assert.equal(ref.rows.length,83);
const parts=[],seen=new Map();
function insert(s){
  if(!seen.has(s)){seen.set(s,parts.length);parts.push(s)}
  return seen.get(s);
}
const reuse=ids=>ids.map(i=>insert(ref.parts[i]));
const split=s=>s.split(/(data:[^,\s]{1,100};base64,[\w+/=]{120,})/g).filter(Boolean).map(insert);
const fonts=reuse(ref.fonts);
const rows=ref.rows.map(({id,title,group,kind,ms,demo})=>({id,title,group,kind,ms,demo:reuse(demo)}));
const originals=rows.length;
assert.deepEqual(rows[49].demo,rows[50].demo,"Core references changed. Check the founder action separately.");
// The split scene index included the paired SVGs but lost the demo's shared
// Studio keyframes at the boundary between Identity and Studio. Carry the
// exact keyframes from the complete demo, and preserve a raw view too.
const source=read(process.argv[4]);
const begin=source.indexOf(".paired .tile,.paired .tile .shape");
const end=source.indexOf(".paired .curtain,",begin);
assert(begin>0&&end>begin&&end-begin<2400);
const motion=source.slice(begin,end);
assert(motion.includes("@keyframes inspectProof")&&motion.includes("@keyframes liftCard"));
for(const r of rows.filter(r=>["identity-to-review","studio-core","studio-core-pick"].includes(r.id))){
  r.shared=insert("<style>"+motion+"</style>");
}
const labels={
  "name-flight":"Illustrated name reveal","name-results":"Name choices",
  "name-wordflight":"Words-only name reveal",
  "foundation-consent":"Ava · Consent","identity-consent":"Logo · Consent",
  "foundation-check":"A final clarification","foundation-closing":"Closing Review",
  "identity-logo-approved":"Approve the identity system","identity-core":"First Studio visit",
  "identity-studio":"Return to your approved identity",
  "identity-queued":"Track C · awaiting review","identity-signed":"Track C · reviewer response",
  "identity-type-revisit":"Typography from Review","identity-saved-type":"Saved typography",
  "identity-saved-colour":"Saved colours","identity-saved-logo":"Saved logo",
  "identity-founder":"Founder approval","studio-files":"Brand files","studio-case-0":"Case study · 01 / Cover",
  "studio-case-6":"Case study · 07 / Typography II","studio-case-7":"Case study · 08 / Core elements",
  "studio-case-8":"Case study · 09 / First application","studio-case-9":"Case study · 10 / Second application",
  "studio-case-10":"Case study · 11 / Third application",
  "foundation-concept":"Proposed extension","foundation-heroes":"Confirm both hero products",
  "foundation-add-details":"Correct missing details","foundation-correction":"Correct the saved sales channels",
  "studio-revised":"Revised counter card","studio-pending-review":"Private delivery review",
  "studio-saved-note":"Saved design feedback","studio-applying":"Updating the application",
  "studio-core-pick":"Core elements · second reference","studio-core-confirm":"Start Core elements","studio-checking":"Checking the files","studio-assembly":"Assembling the kit",
  "studio-planning":"Planning applications","studio-applications":"Preparing applications",
  "identity-logoDone":"Logo selected","identity-typeDone":"Type selected"
};
const notes={
  "foundation-correction":"After saving the price and sales channels, the founder reopens the answer and adds stockists.",
  "foundation-heroes":"Both body oils and shea-baobab balms lead. The hand balm stays a proposed extension.",
  "foundation-concept":"The proposal needs a rationale, category, price tier, materials and a link to the story. It stays out of current offers.",
  "name-evidence":"Check the revised sales channels and both location statements. Only Port Harcourt is the launch market.",
  "identity-brief":"The chosen spelling, founder’s original first-person statements and corrected channels carry through from Naming.",
  "studio-pending-review":"The package stays private until an independent review decision is simulated. Checking the status alone cannot release it.",
  "foundation-opening":"Compare the sphere, fingerprint and final landing on a shared 4.56-second clock.",
  "foundation-hello-name":"This alternate path keeps an existing name. The main Ìlérí trial goes through Naming.",
  "foundation-speech":"The test reaches the voice controls, then continues in writing. Microphone and paid speech services stay off.",
  "foundation-recap":"Ava keeps the founder’s original answers. The additional checks include repeated corrections before research.",
  "foundation-check":"The founder’s Lagos background, first stockists in Port Harcourt and later plans for Calabar are separate facts.",
  "name-study":"The fingerprint is the only visible progress signal for Ìlérí. Step updates are announced to screen readers. Pause and Stop remain available in the app.",
  "name-flight":"The demo sends the print into a toy train. Ìlérí uses a skincare bottle. Both use a 1.68-second flight.",
  "name-wordflight":"The second reveal is intentionally words-only. Watch where the print settles.",
  "name-done":"The selected spelling carries all three accents into the logo brief.",
  "identity-to-type":"The check fades away before the A appears. The original reference on the left remains unchanged.",
  "identity-type-revisit":"Tap Typography in Review to compare the fonts. Returning without saving preserves your proof.",
  "identity-saved-type":"The original name and body sample use the two approved fonts. All four saved tabs share one selected style.",
  "identity-logos":"All three directions use the supplied Identity study. The selected lettering includes the thread underline.",
  "identity-types":"Fraunces and Atkinson Hyperlegible are the selected pair. The logo-only path skips a separate symbol.",
  "studio-bag":"The approved Ìlérí logo prints onto the bag as the tag swings into place.",
  "studio-curtain":"The curtains open to reveal the same approved Ìlérí artwork that appears on the bag and in the kit.",
  "studio-core":"The original tiles introduce Core elements. The local Studio opens with the selected brand name.",
  "studio-core-pick":"The original index lists the same tile animation twice. Both captures come from one transition. Play journey shows it once.",
  "studio-core-confirm":"The founder checks the approved identity and explicitly starts Core elements. Opening Studio never starts a job.",
  "identity-to-review":"The magnifier checks the chosen paper and logo before the review opens.",
  "identity-signed":"A separate simulated reviewer signs this proof. The founder still needs to approve it.",
  "identity-founder":"The registered proof uses the exact SVG and colours that were sent to review.",
  "identity-logo-approved":"Approving the logo by itself keeps Studio locked. The founder now checks the full system.",
  "identity-core":"Both founder approvals are recorded before Core elements opens with the submitted artwork.",
  "identity-approved":"The founder saves the chosen direction. Review and sign-off have their own checkpoints.",
  "studio-case-1":"On mobile the story now shows the approved opening image and headline. The moodboard has its own page.",
  "studio-files":"The local review ZIP includes the 51 promised production files. The 25-file original omitted them."
};
Object.assign(notes,trial.notes);
if(trial.coffee)labels["studio-revised"]="Revised drip bags";
const snippet=s=>'<script>'+s.replace(/<\/script/gi,"<\\/script")+'</script>';
// Reuse the application’s canvas math. The shared scrubber supplies its clock.
const opening=esbuild.buildSync({stdin:{contents:read("components/client-opening.ts")
  .replace("g = home.getBoundingClientRect();",`box = home.getBoundingClientRect(),
      factor = Number(getComputedStyle(document.documentElement).getPropertyValue("--panel-scale"))||1,
      g = {x:box.x/factor,y:box.y/factor,width:box.width/factor,height:box.height/factor};`)
  .replace("    visibility();",`    window.__seekAva=(ms)=>{
      veil.hidden=false;elapsed=ms;paint(ms);
      const done=ms>=duration;
      root.dataset.introPhase=done?"ready":ms>=INTRO_HOLD_MS?"dissolving":"intro";
      veil.hidden=done;
      home.style.opacity=done?"":"0";
      if(done){content.style.transform="";content.style.opacity="";for(const card of folio)card.style.transform=""}
    };`),
  resolveDir:path.resolve("components"),loader:"ts"},minify:true,bundle:true,write:false,globalName:"avenue"}).outputFiles[0].text;
const intro=snippet(opening+'\naddEventListener("load",()=>avenue.playOpening(document.querySelector("#introRoot"),false,()=>{},()=>{}))');
const {checkMotionAssets}=require("./motion-assets.cjs");
const {approvedLogo}=JSON.parse(read(path.resolve(dest,"../studio/verification.json")));
const captured=new Set();
const sequence=[];
for(const part of ["journey"]){
  const css=split(read(path.join(dest,part+".css")));
  for(const width of [1366,390]){
    const folder=path.join(dest,part+"-"+width);
    const run=JSON.parse(read(path.join(folder,"run.json")));
    assert.equal(run.length,120);
    if(!sequence.length)sequence.push(...run.map(r=>r.label));
    else assert.deepEqual(run.map(r=>r.label),sequence,"Mismatched navigation paths");
    assert.equal(run.at(-1).label,"studio-files");
    for(const m of run){
      const id=m.label;
      assert.equal(m.width,width);
      let row=rows.find(r=>r.id===id);
      if(!row){
        const title=id.replace(/^[^-]+-/,"").replaceAll("-"," ");
        row={id,group:"Extra steps",title:title[0].toUpperCase()+title.slice(1),kind:m.animations.length>2&&!["foundation-correction","foundation-spelling"].includes(id)?"motion":"screen",ms:2400};
        rows.push(row);
      }
      const key=width===390?"appMobile":"app";
      assert(!row[key],"Duplicate "+id);
      const body=read(path.join(folder,id+".html"));
      assert.match(body,/^<body/);
      checkMotionAssets(id,body,approvedLogo);
      assert.doesNotMatch(body,/<script\b|<iframe\b|\son[a-z]+="/i);
      const page=[insert('<!doctype html><html lang="en"><head><meta charset="utf-8"><style>'),...css,
        insert('</style></head>'),...split(body),insert(id==="foundation-opening"?intro:""),insert("</html>")];
      row[key]=page;
      captured.add(id);
    }
  }
}
for(const r of rows){
  assert(r.app&&r.appMobile,"Missing a viewport for "+r.id);
  r.title=labels[r.id]||r.title.replace(/^(Direction \d\d|Moodboard \d|Design) · .+$/,"$1").replace(/(\w)([A-Z])/g,"$1 $2");
  if(r.id.startsWith("studio-item-"))r.title="Application "+(1+Number(r.id.at(-1)));
  r.note=notes[r.id]||(r.demo?("Compare the "+r.group+" layout and controls. The reference uses its original sample brand. The local view uses the Ìlérí trial."):"This additional checkpoint has no corresponding screen in the original demo.");
  r.note=r.note.replaceAll("Ìlérí",trial.brand);
  if(!r.demo){
    r.extra=true;
    r.demo=[insert('<!doctype html><html><head></head><body style="background:#f1f0e9;display:grid;place-content:center;height:100vh;margin:0;color:#626355;font:500 clamp(14px,2vw,26px) Instrument Sans,Arial,sans-serif;text-align:center">No separate demo screen<br>for this additional step</body></html>')];
  }
}
const json=JSON.stringify({parts,rows,fonts,originals,sequence,notices:[read(process.argv[3]),...["fraunces","atkinson-hyperlegible"].map(f=>read("node_modules/@fontsource/"+f+"/LICENSE"))].join("\n\n")}).replaceAll("<","\\u003c");
const template=read(path.join(__dirname,"viewer.html")).replaceAll("Ìlérí",trial.brand);
const html=template.replace("__DATA__",()=>json);
const file=trial.comparison;
fs.mkdirSync(path.dirname(file),{recursive:true});
fs.writeFileSync(file,html);
console.log("Saved",file,fs.statSync(file).size,"bytes,",captured.size,"states at each size");
