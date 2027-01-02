// Build the real Ava React screen with the microphone and optional
// model loaders isolated. This runs without a browser or provider.
const assert = require("node:assert/strict");
const { JSDOM } = require(process.env.JSDOM_MODULE || "jsdom");
const { build } = require("esbuild");

let bundle;
async function boot() {
  const result = await build({
    stdin: { resolveDir: __dirname, loader: "tsx", contents: `
      import {createRoot} from "react-dom/client";
      import Ava from "../../components/AvaConsultation";
      const root = createRoot(document.getElementById("app"));
      window.renderAva = key => root.render(<Ava key={key} token="offline" onExit={()=>{}}/>);
    ` },
    bundle: true, write: false, outfile: "voice.js", jsx: "automatic", target: "es2022",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "offline", setup(b) {
      b.onLoad({ filter: /\/ava-audio\.ts$/ }, () => ({ contents: `
        export const AUDIO_LIMIT_SECONDS=60;
        export class ConversationAudio { close() {} }
        export class AvaAudio {
          constructor(hooks) { this.hooks=hooks; }
          start(options) {
            window.starts.push(options);
            window.voice=this.hooks;
            // The opening's microphone prompt, scheduled speech and actual
            // listening window are separate events in both transports.
            if (!options.greeting) this.hooks.onPhase("listening");
          }
          resumePlayback() { this.hooks.onPlaybackBlocked(false); }
          cancel() { window.stops++; this.hooks.onPhase("idle"); }
        }
      ` }));
      b.onLoad({ filter: /specimen-fonts\.ts$/ }, () => ({ contents: "" }));
      b.onResolve({ filter: /^(kokoro-js|@huggingface\/transformers)$/ }, a => ({ path: a.path, namespace: "disabled" }));
      b.onLoad({ filter: /.*/, namespace: "disabled" }, () => ({ contents:
        'export const env={}; export function pipeline(){throw Error("unexpected provider")} export const KokoroTTS={from_pretrained:pipeline};' }));
    } }],
  });
  bundle = result.outputFiles.find(file => file.path.endsWith(".js")).text;
}

const wait = () => new Promise(resolve => setTimeout(resolve, 15));
async function until(check) {
  for (let i=0; i<80; ++i) { if (check()) return; await wait(); }
  assert.ok(check(), String(check));
}

function mountAva(t, mockFetch) {
  const dom = new JSDOM('<div id="app"></div>', { runScripts: "outside-only", pretendToBeVisual: true, url: "https://offline.invalid/" });
  t.after(() => dom.window.close());
  const w = dom.window;
  const get = id => w.document.querySelector('[data-testid="ava-' + id + '"]');
  // Render the real sphere element and phase changes without a graphics device.
  w.HTMLCanvasElement.prototype.getContext = () => null;
  w.scrollTo = w.Element.prototype.scrollIntoView = () => {};
  const dialog=w.HTMLDialogElement.prototype;
  dialog.showModal??=function(){this.setAttribute("open","")};
  dialog.close??=function(){this.removeAttribute("open")};
  w.Element.prototype.scrollTo??=()=>{};
  w.matchMedia = () => ({ matches:false, addEventListener(){}, removeEventListener(){} });
  w.crypto.randomUUID = () => "00000000-0000-4000-8000-000000000001";
  Object.assign(w,{ AbortSignal, AbortController, TextEncoder, TextDecoder, starts:[], stops:0 });
  w.fetch = mockFetch ?? (() => { throw Error("unexpected network request"); });
  w.eval(bundle);
  return { w, get };
}

module.exports = { boot, mountAva, wait, until };
