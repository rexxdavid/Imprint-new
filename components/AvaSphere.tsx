"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { AudioPhase } from "./ava-audio";
import styles from "./ava.module.css";

const motion = {
  idle:      { speed: .15, ripple: .025, light: "#d6f36a" },
  listening: { speed: .25, ripple: .045, light: "#9cf7de" },
  thinking:  { speed: .78, ripple: .072, light: "#b6bcff" },
  speaking:  { speed: .31, ripple: .05,  light: "#e6fd91" },
};

// Rings of particles distributed on a unit sphere, denser near the equator.
function surface() {
  const points = [];
  for (let row = 0; row < 52; row++) {
    const latitude = Math.PI * ((row + .5) / 52 - .5);
    const r = Math.cos(latitude);
    const count = Math.round(132 * r);
    for (let index = 0; index < count; index++) {
      const angle = Math.PI * 2 * index / count + row * .012;
      points.push({
        x: r * Math.cos(angle), y: Math.sin(latitude), z: r * Math.sin(angle),
        wave: 3 * angle + 5 * latitude, band: 11 * latitude - 2 * angle,
      });
    }
  }
  return points;
}

export function AvaSphere({ phase, level }: { phase: AudioPhase; level: RefObject<number> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const angle = useRef(0);
  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext("2d");
    if (!node || !ctx) return;
    const points = surface();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const { speed, ripple, light } = motion[phase];
    let frame = 0, last = 0, size = 0, envelope = 0;
    const tilt = -.48;
    const cosTilt = Math.cos(tilt), sinTilt = Math.sin(tilt);

    function draw(time: number) {
      if (!node || !ctx || document.hidden || !size) return;
      const dt = Math.min(.065, (time - last) / 1000);
      if (!reduce.matches) {
        frame = requestAnimationFrame(draw);
        if (dt < (phase === "idle" ? .032 : .015)) return;
        angle.current += speed * dt;
      }
      last = time;
      const signal = phase === "listening" || phase === "speaking" ? level.current : 0;
      envelope += (Math.max(0, Math.min(1, signal)) - envelope) * .32;
      const t = angle.current, sin = Math.sin(t), cos = Math.cos(t);
      const radius = size * (.356 + envelope * .024);
      const amplitude = ripple + envelope * .085;
      const center = size / 2;
      ctx.clearRect(0, 0, size, size);
      const gradient = ctx.createLinearGradient(0, size * .18, 0, size * .91);
      gradient.addColorStop(0, light);
      gradient.addColorStop(.46, phase === "thinking" ? "#9edcfb" : "#d4ff9e");
      gradient.addColorStop(1, "#58c2ae");
      ctx.fillStyle = gradient;
      for (const p of points) {
        const scale = 1 + amplitude * (Math.sin(p.wave + t * 4) + .58 * Math.cos(p.band - t * 6));
        const side = p.x * cos - p.z * sin;
        const depth = p.x * sin + p.z * cos;
        const y = p.y * cosTilt - depth * sinTilt;
        const z = p.y * sinTilt + depth * cosTilt;
        const project = radius * scale * 4 / (4 - z * scale);
        const dot = Math.max(.75, size * .0049 * (1 + .43 * z));
        ctx.globalAlpha = .15 + .78 * (z + 1) * .5;
        ctx.fillRect(center + side * project - dot / 2, center + y * project - dot / 2, dot, dot);
      }
      ctx.globalAlpha = 1;
    }

    function resize() {
      if (!node || !ctx) return;
      cancelAnimationFrame(frame);
      size = node.getBoundingClientRect().width;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      node.width = node.height = Math.round(size * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      last = 0;
      draw(performance.now());
    }
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    reduce.addEventListener("change", resize);
    document.addEventListener("visibilitychange", resize);
    resize();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      reduce.removeEventListener("change", resize);
      document.removeEventListener("visibilitychange", resize);
    };
  }, [phase, level]);
  return <canvas ref={canvas} className={styles.sphere} data-testid="ava-sphere" data-state={phase} aria-hidden="true" />;
}
