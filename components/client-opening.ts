import { INTRO_EXIT_MS, INTRO_HOLD_MS } from "../src/lib/client-intro";

type Target = { x: number; y: number; r: number; angle: number; k: number };
type Particle = { x: number; y: number; z: number; wave: number; band: number; target?: Target };
type Geometry = {
  w: number;
  h: number;
  mid: number;
  dim: number;
  dpr: number;
  l: number;
  r: number;
  x: number;
  y: number;
  scale: number;
};

function surface() {
  const points: Particle[] = [];
  for (let row = 0; row < 52; row++) {
    const latitude = Math.PI * ((row + 0.5) / 52 - 0.5);
    const r = Math.cos(latitude);
    const count = Math.round(132 * r);
    for (let index = 0; index < count; index++) {
      const angle = (Math.PI * 2 * index) / count + row * 0.012;
      points.push({
        x: r * Math.cos(angle),
        y: Math.sin(latitude),
        z: r * Math.sin(angle),
        wave: 3 * angle + 5 * latitude,
        band: 11 * latitude - 2 * angle,
      });
    }
  }
  return points;
}

/** Draw the approved Ava opening on the landing screen. No timers or state from the interview. */
export function playOpening(root: HTMLElement, reduced: boolean, onDock: () => void, onEnd: () => void) {
  const q = (s: string) => root.querySelector<HTMLElement>(s)!;
  const veil = q(".introVeil"),
    skip = q(".imSkip"),
    orbit = q(".imOrbit"),
    canvas = root.querySelector("canvas")!;
  const context = canvas.getContext("2d");
  if (!context || typeof ResizeObserver === "undefined") {
    onEnd();
    return () => {};
  }
  const ctx = context;
  const sun = q(".imSun"),
    finger = q(".finger"),
    paths = Array.from(finger.querySelectorAll<SVGPathElement>(".trace"));
  const home = q(".introHead .brand"),
    lock = q(".imLock"),
    dot = q(".imLock b"),
    type = q(".imType span"),
    meter = root.querySelector<SVGCircleElement>(".imSkip circle+circle")!,
    stock = q(".imStock"),
    content = q(".introMain"),
    folio = Array.from(root.querySelectorAll<HTMLElement>(".introFolio i"));
  let frame = 0,
    elapsed = 0,
    prev: number | null = null,
    geom: Geometry | undefined,
    docking = false,
    stopped = false;
  const duration = INTRO_HOLD_MS + INTRO_EXIT_MS;
  const clamp = (x: number) => Math.min(1, Math.max(0, x)),
    smooth = (x: number) => x * x * (3 - 2 * x),
    tween = (a: number, b: number, v: number) => a + (b - a) * v,
    fast = (x: number) => 1 - (1 - x) ** 4;
  const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
  const points = surface(),
    tilt = -0.48,
    ct = Math.cos(tilt),
    st = Math.sin(tilt);
  const polar = (x: number, y: number) => Math.atan2(y, x);
  // Sample the exact nine research ridges. Map nearby groups of the Ava surface
  // to nearby runs of ink so particles flow along an arc instead of crossing the centre.
  function prepare() {
    const lengths = paths.map((p) => p.getTotalLength()),
      sum = lengths.reduce((a, b) => a + b, 0),
      targets: Target[] = [];
    let cursor = 0,
      k = 0;
    for (let j = 0; j < points.length; j++) {
      const dist = ((j + 0.5) * sum) / points.length;
      while (dist > cursor + lengths[k] && k < paths.length - 1) cursor += lengths[k++];
      const v = paths[k].getPointAtLength(dist - cursor);
      const x = (v.x - 142.5) / 285,
        y = (v.y - 132) / 285;
      targets.push({ x, y, k, angle: polar(x, y), r: Math.hypot(x, y) });
    }
    const order = points.map((p) => {
      const a = 0.6,
        side = p.x * Math.cos(a) - p.z * Math.sin(a),
        z = p.x * Math.sin(a) + p.z * Math.cos(a),
        y = p.y * ct - z * st;
      return { p, angle: polar(side, y), r: Math.hypot(side, y) };
    });
    order.sort((a, b) => a.angle - b.angle);
    targets.sort((a, b) => a.angle - b.angle);
    const sector = 86,
      byRadius = (a: { r: number }, b: { r: number }) => a.r - b.r;
    for (let i = 0; i < points.length; i += sector) {
      const src = order.slice(i, i + sector).sort(byRadius),
        dest = targets.slice(i, i + sector).sort(byRadius);
      src.forEach(({ p }, j) => {
        p.target = dest[j];
      });
    }
  }
  function measure() {
    if (!orbit.clientWidth || !veil.clientWidth || !veil.clientHeight) return;
    const w = veil.clientWidth,
      h = veil.clientHeight,
      dim = orbit.clientWidth,
      dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(4400000 / (w * h)));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const l = lock.offsetWidth,
      r = dot.offsetWidth / 2,
      g = home.getBoundingClientRect();
    geom = {
      w,
      h,
      mid: h / 2,
      dim,
      dpr,
      l,
      r,
      x: g.x + g.width * (r / l),
      y: g.y + g.height / 2,
      scale: Math.min((w * 0.69) / l, (h * 0.25) / (r * 2), 6.3),
    };
  }
  function drawSurface(ms: number, mix: number, zoom: number) {
    if (!geom) return;
    const dim = geom.dim * zoom * geom.dpr;
    ctx.resetTransform();
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dim, 0, 0, dim, canvas.width * 0.5, canvas.height * 0.5);
    const a = 0.72 * (Math.min(ms, 1030) / 1000) + 0.1 * Math.sin(ms * 0.0038),
      sn = Math.sin(a),
      co = Math.cos(a);
    const amp = 0.047 + 0.035 * Math.sin(ms * 0.005),
      spin = -0.26 * Math.sin(Math.PI * mix),
      sw = Math.sin(spin),
      cw = Math.cos(spin);

    ctx.fillStyle = "#20241d";
    for (const p of points) {
      const t = p.target!,
        b = smooth(clamp((mix - (0.16 * t.k) / 8) / 0.84)),
        scale = 1 + amp * (Math.sin(p.wave + a * 4) + 0.58 * Math.cos(p.band - a * 6));
      const side = p.x * co - p.z * sn,
        depth = p.x * sn + p.z * co,
        y = p.y * ct - depth * st,
        z = p.y * st + depth * ct;
      const pr = (0.355 * scale * 4) / (4 - z * scale),
        ax = tween(side * pr, t.x, b),
        ay = tween(y * pr, t.y, b);
      const d = tween(0.00435 * (1 + 0.43 * z), 0.0066, b);
      ctx.globalAlpha = tween(0.09 + 0.88 * (z + 1) * 0.5, 0.88, b);
      ctx.fillRect(ax * cw - ay * sw - d / 2, ax * sw + ay * cw - d / 2, d, d);
    }
    ctx.globalAlpha = 1;
  }
  function paint(ms: number) {
    if (!geom) return;
    const { w, h, dim, l, r, x, y, scale } = geom;
    const beat = (start: number, end: number) => clamp((ms - start) / (end - start));
    const pull = fast(beat(0, 1090)),
      morph = beat(820, 1720),
      ink = smooth(beat(1530, 1840)),
      press = ease(beat(2080, 2670)),
      spread = fast(beat(2440, 3310)),
      dock = ease(beat(3560, 4470)),
      open = fast(beat(3830, duration));
    const zoom =
      1 +
      3.0 * (1 - pull) -
      0.075 * Math.sin(Math.PI * beat(540, 1350)) +
      0.044 * Math.sin(Math.PI * beat(1350, 2160));
    const small = ease(beat(860, 1700)),
      core = dim * 0.225,
      stampScale = core / (r * 2);
    const turn = smooth(beat(1270, 1840));
    const s = tween(tween(stampScale, scale, press), 1, dock);
    const cx = tween(w / 2 - (l * 0.5 - r) * scale * spread, x, dock),
      cy = tween(geom.mid, y, dock);
    sun.style.transform = "scale(" + zoom * (1 - 0.695 * small) + ")";
    sun.style.opacity = String(1 - smooth(beat(1490, 1760)));
    if (ms < 1850) drawSurface(ms, morph, zoom);
    canvas.style.opacity = String(1 - ink);
    finger.style.opacity = String(smooth(beat(1450, 1750)) * (1 - smooth(beat(2350, 2630))));
    finger.style.transform =
      "translate(-50%,-50%) rotate(" +
      (-11 * (1 - turn) + press * 35) +
      "deg) scale(" +
      zoom * (1 - 0.69 * press) +
      ")";
    paths.forEach((p, j) => {
      const f = fast(beat(1430 + j * 24, 1840 + j * 24)),
        off = fast(beat(2090 + j * 12, 2530 + j * 12));
      p.style.strokeDasharray = "100";
      p.style.strokeDashoffset = String(100 * (1 - f - off));
    });
    lock.style.transform = "translate(" + (cx - r * s) + "px," + (cy - r * s) + "px) scale(" + s + ")";
    dot.style.transform =
      "scale(" +
      (0.7 + 0.3 * turn + 0.058 * Math.sin(Math.PI * beat(1480, 1810))) +
      ") rotate(" +
      -27 * (1 - turn) +
      "deg)";
    dot.style.opacity = String(smooth(beat(1370, 1660)));
    type.style.transform = "translateX(" + -104 * (1 - spread) + "%)";
    type.style.opacity = String(smooth(beat(2430, 2700)));
    home.style.opacity = "0";
    stock.style.opacity = String(1 - smooth(beat(INTRO_HOLD_MS, 4310)));
    skip.style.opacity = String(1 - smooth(beat(3480, 3870)));
    meter.style.strokeDashoffset = String(100 - clamp(ms / 3680) * 100);
    content.style.transform = "translateY(" + (1 - open) * 40 + "px)";
    content.style.opacity = String(open);
    folio.forEach((card, j) => {
      const k = fast(beat(3780 + 55 * j, 4490 + 35 * j));
      card.style.transform =
        "rotate(" + [-18, 17, -5][j] * k + "deg) translateX(" + [-0.31, 0.32, 0][j] * k + "em)";
    });
  }

  const observe = new ResizeObserver(() => {
    if (!stopped) {
      measure();
      paint(reduced ? 3150 : elapsed);
    }
  });
  function stop() {
    stopped = true;
    cancelAnimationFrame(frame);
    observe.disconnect();
    document.removeEventListener("visibilitychange", visibility);
    home.style.opacity = "";
    content.style.transform = "";
    content.style.opacity = "";
    for (const card of folio) card.style.transform = "";
  }
  function finish() {
    stop();
    onEnd();
  }
  function tick(now: number) {
    if (stopped || document.hidden) return;
    if (prev !== null) elapsed += Math.max(0, Math.min(85, now - prev));
    prev = now;
    if (!geom) measure();
    if (elapsed >= (reduced ? 1400 : duration)) return finish();
    if (!docking && elapsed >= INTRO_HOLD_MS) {
      docking = true;
      onDock();
    }
    paint(reduced ? 3150 : elapsed);
    frame = requestAnimationFrame(tick);
  }
  function visibility() {
    prev = null;
    cancelAnimationFrame(frame);
    if (!stopped && !document.hidden) frame = requestAnimationFrame(tick);
  }
  try {
    if (!reduced) prepare();
    measure();
    paint(reduced ? 3150 : 0);
    observe.observe(veil);
    observe.observe(home);
    observe.observe(orbit);
    document.addEventListener("visibilitychange", visibility);
    visibility();
  } catch {
    finish();
  }
  return stop;
}
