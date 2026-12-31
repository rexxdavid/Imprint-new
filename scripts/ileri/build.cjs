// Build the production client components in an isolated, network-free test page.
const path = require("node:path");
const fs = require("node:fs");
const esbuild = require("esbuild");
const {dest,fixture} = require("./trial.cjs");
const root = path.resolve(__dirname,"../..");
const modules = ["discovery", "identity", "studio", "journey"];
const offline = {name: "offline-fixtures", setup(b) {
  // Reuse the same connected React entry. Only its three local fixture
  // modules change when running a different founder.
  b.onResolve({filter:/^\.\/(?:discovery|identity|studio)(?:-play)?$/},a=>{
    if(a.resolveDir!==__dirname||fixture===__dirname)return;
    const stem=path.resolve(fixture,a.path);
    const file=[".ts",".tsx",".jsx",".js"].map(ext=>stem+ext).find(p=>fs.existsSync(p));
    if(!file)throw Error("Missing offline fixture "+a.path);
    return {path:file};
  });
  b.onResolve({filter: /^\/fonts\//}, a => ({path:path.join(root,"public",a.path)}));
  if (/(identity|journey)\.js$/.test(b.initialOptions.outfile)) {
    b.onResolve({filter:/\/type-research$/},()=>({path:path.join(fixture,"selection.js")}));
    b.onLoad({filter:/palette-study\.ts$/},({path:file})=>({
      contents:fs.readFileSync(file,"utf8").replace("export function paletteStudies(","function catalogue(")
        +'\nimport {paletteStudies} from '+JSON.stringify(path.join(fixture,"selection.js"))+';export {paletteStudies};',loader:"ts"}));
  }
  // Optional speech models are never loaded. A new call fails visibly.
  b.onResolve({filter: /^(kokoro-js|@huggingface\/transformers)$/}, a=>({path:a.path,namespace:"offline"}));
  b.onLoad({filter:/.*/,namespace:"offline"},()=>({contents:
    'export const env={};export function pipeline(){throw Error("No ASR in offline QA")}export const KokoroTTS={from_pretrained:pipeline};'}));
  b.onLoad({filter:/specimen-fonts\.ts$/},()=>({contents:"// Local catalogue supplied by the preview."}));
  b.onResolve({filter:/^@fontsource(-variable)?\//}, a=>({path:a.path,namespace:"font"}));
  b.onLoad({filter:/.*/,namespace:"font"},()=>({contents:"",loader:"css"}));
}};
async function build(name) {
  if (!modules.includes(name)) throw Error("Unknown section");
  fs.mkdirSync(dest,{recursive:true});
  const entries = [
    ...["fraunces","atkinson-hyperlegible"].flatMap(name=>[400,700].map(weight=>
      'import "../../node_modules/@fontsource/'+name+'/latin-'+weight+'.css";')),
    'import "../../app/demo-fonts.css"; import "../../app/globals.css"; import "../../app/journey-tabs.css";',
    'import {createRoot} from "react-dom/client";',
    'import Section from "./'+name+'";import {play} from "./'+name+'-play";',
    'window.play=play;createRoot(document.getElementById("root")).render(<Section/>);'
  ];
  const code = await esbuild.build({
    stdin:{contents:entries.join("\n"),resolveDir:__dirname,loader:"tsx"},bundle:true,
    target:"es2022",platform:"browser",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},
    plugins:[offline],outfile:path.join(dest,name+".js"),write:false,legalComments:"inline",
    loader:{".svg":"dataurl",".png":"dataurl",".woff2":"dataurl",".woff":"dataurl",".ttf":"dataurl",".webp":"dataurl"}
  });
  for (const o of code.outputFiles) {
    fs.writeFileSync(o.path,o.contents);
    console.log(path.basename(o.path),o.contents.length);
  }
}
module.exports={build,modules,dest};
if (require.main===module) (async()=>{for(const n of process.argv.length>2?process.argv.slice(2):["identity","discovery"])await build(n)})().catch(e=>{console.error(e.message);process.exitCode=1});
