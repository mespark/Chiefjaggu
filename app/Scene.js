"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";

const G = 64, SPAN = 9;

// A sheet of 64x64 "pixels". Idle: it ripples. Analysing: a scan line sweeps it.
// Done: it takes the colours of the uploaded file and rises where the file has grain.
export default function Scene({ terrain, busy }) {
  const host = useRef(null);
  const live = useRef({});
  live.current.terrain = terrain;
  live.current.busy = busy;

  useEffect(() => {
    const el = host.current, reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
    cam.position.set(0, 4.2, 10); cam.lookAt(0, 0, 0);
    const n = G * G, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    const ice = [0.72, 0.95, 0.84], amber = [0.72, 0.94, 0.3];
    for (let i = 0; i < n; i++) {
      pos[i * 3] = ((i % G) / (G - 1) - 0.5) * SPAN;
      pos[i * 3 + 2] = (Math.floor(i / G) / (G - 1) - 0.5) * SPAN;
      col.set(ice, i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const sheet = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.075, vertexColors: true, sizeAttenuation: true }));
    scene.add(sheet);

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix();
      sheet.position.x = w / h > 1.3 ? 2.6 : 0; sheet.position.y = w / h > 1.3 ? 0 : 1.6;
    };
    resize(); const ro = new ResizeObserver(resize); ro.observe(el);
    let tx = 0; const move = (e) => { tx = (e.clientX / innerWidth - 0.5) * 0.5; };
    addEventListener("pointermove", move);

    let raf, t0 = performance.now(), scan = 0;
    const frame = () => {
      const t = reduce ? 0 : (performance.now() - t0) / 1000, { terrain: tr, busy: b } = live.current;
      scan = b ? (scan + 0.012) % 1 : 0;
      for (let i = 0; i < n; i++) {
        const x = pos[i * 3], z = pos[i * 3 + 2];
        const idle = 0.32 * Math.sin(x * 1.2 + t) * Math.cos(z * 1.1 + t * 0.8);
        const target = tr && !b ? tr.h[i] * 1.8 : idle;
        pos[i * 3 + 1] += (target - pos[i * 3 + 1]) * 0.08;
        const onScan = b && Math.abs(z / SPAN + 0.5 - scan) < 0.025;
        const tgt = onScan ? amber : tr && !b ? [tr.c[i * 3] / 255, tr.c[i * 3 + 1] / 255, tr.c[i * 3 + 2] / 255] : ice;
        for (let c = 0; c < 3; c++) col[i * 3 + c] += (tgt[c] - col[i * 3 + c]) * 0.12;
        if (onScan) pos[i * 3 + 1] += 0.25;
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
      sheet.rotation.y += (tx - sheet.rotation.y) * 0.05;
      renderer.render(scene, cam); raf = requestAnimationFrame(frame);
    };
    frame();
    return () => { cancelAnimationFrame(raf); ro.disconnect(); removeEventListener("pointermove", move); geo.dispose(); renderer.dispose(); renderer.domElement.remove(); };
  }, []);

  return <div ref={host} className="scene" aria-hidden="true" />;
}
