// PeloVox Cast receiver (3.2). Messages from the phone on NS (JSON):
//   {t:"setup", instructor, rosterKey, day, cap, bra, hybrid, title, ftp, intervals:[{z,ms}], perf?}
//   {t:"perf", seq, last, chunk}            performance JSON in pieces (Cast messages are limited to 64 KB)
//   {t:"state", v:{...VisualInput}, hud:{...}} a few times a second
//   {t:"end"}
// Open with ?demo=1 in a desktop browser to see it without a phone (simulated numbers, labelled SIMULATED).
"use strict";
const NS = "urn:x-cast:app.pelovox.ride";
const ZC = ["#6b7a99", "#6b7a99", "#2bb3c0", "#5cc46b", "#f2c23a", "#f08a32", "#e5484d", "#c04fd6"];
const $ = id => document.getElementById(id);
const demo = new URLSearchParams(location.search).has("demo");
const core = window["pelovox-visual"].app.pelovox.visual.core;

let stage = null, gl = null, prog = null, U = {}, bufs = [], setup = null, perfParts = [];
let st = null, stAt = 0;            // last state and when it arrived (performance.now())
let wall0 = performance.now(), lastFrame = performance.now();

// ------------------------------------------------------------------ messages
function onMessage(m) {
  if (!m || !m.t) return;
  if (m.t === "setup") { setup = m; perfParts = []; if (!m.perfFollows) build(null); }
  else if (m.t === "perf") { perfParts[m.seq] = m.chunk; if (m.last) build(perfParts.join("")); }
  else if (m.t === "state") { st = m; stAt = performance.now(); hud(m.hud || {}); $("wait").style.display = stage ? "none" : "flex"; }
  else if (m.t === "end") { st = null; $("wait").style.display = "flex"; $("waitMsg").textContent = "Ride finished. Nice work."; }
}

if (demo) startDemo();
else {
  const ctx = cast.framework.CastReceiverContext.getInstance();
  ctx.addCustomMessageListener(NS, e => onMessage(e.data));
  const o = new cast.framework.CastReceiverOptions();
  o.disableIdleTimeout = true;                       // a ride is long and has no media session
  o.customNamespaces = { [NS]: cast.framework.system.MessageType.JSON };
  ctx.start(o);
}

// ------------------------------------------------------------------ studio
function build(perfJson) {
  const s = setup;
  try {
    stage = new core.CastStage(window.PELOVOX_LIBRARY, perfJson, s.instructor || "tucker", s.rosterKey || "cast", s.day || 0,
      s.cap | 0, s.bra | 0, s.hybrid !== false, s.riders == null ? 6 : s.riders | 0);
  } catch (e) { $("waitMsg").textContent = "Studio could not start: " + e; return; }
  $("title").textContent = s.title || "";
  timeline(s.intervals || []);
  initGl();
}

function sh(t, src) { const x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x);
  if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; }

function initGl() {
  const c = $("c");
  gl = c.getContext("webgl", { antialias: true }) || c.getContext("experimental-webgl");
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, stage.vertexShader)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, stage.fragmentShader));
  ["aPos", "aNor", "aCol", "aBone"].forEach((n, i) => gl.bindAttribLocation(prog, i, n)); gl.linkProgram(prog);
  for (const n of ["uViewProj", "uBones", "uCam", "uZone", "uKeyDir", "uKeyCol", "uFillDir", "uFillCol", "uSky", "uGround", "uFog", "uFogRange", "uViewport", "uPool"])
    U[n] = gl.getUniformLocation(prog, n);
  bufs = [[stage.studioVerts(), stage.studioIdx()], [stage.actorVerts(), stage.actorIdx()], [stage.riderVerts(), stage.riderIdx()]].map(([v, i]) => {
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(i), gl.STATIC_DRAW);
    return { vb, ib, n: i.length };
  });
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
  $("wait").style.display = "none";
  requestAnimationFrame(draw);
}

const ident = (() => { const n = 37, b = new Float32Array(n * 12); for (let i = 0; i < n; i++) { b[i * 12] = 1; b[i * 12 + 5] = 1; b[i * 12 + 10] = 1; } return b; })();
function bind(k) { const S = 44, m = bufs[k]; gl.bindBuffer(gl.ARRAY_BUFFER, m.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, S, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, S, 24); gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, S, 40); }
function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov * Math.PI / 360); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; }
function look(e, c) { let fx = c[0] - e[0], fy = c[1] - e[1], fz = c[2] - e[2], l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
  let sx = -fz, sy = 0, sz = fx; l = Math.hypot(sx, sz); sx /= l; sz /= l; const ux = sy * fz - sz * fy, uy = sz * fx - sx * fz, uz = sx * fy - sy * fx;
  return [sx, ux, -fx, 0, sy, uy, -fy, 0, sz, uz, -fz, 0, -(sx * e[0] + sy * e[1] + sz * e[2]), -(ux * e[0] + uy * e[1] + uz * e[2]), fx * e[0] + fy * e[1] + fz * e[2], 1]; }
function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; }

function draw(now) {
  requestAnimationFrame(draw);
  const c = $("c"), W = c.clientWidth * (window.devicePixelRatio || 1), H = c.clientHeight * (window.devicePixelRatio || 1);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
  const v = (st && st.v) || {};
  // ride time from the phone, carried forward between messages while running (never more than 1 s)
  const rideMs = (v.rideMs || 0) + (v.state === 1 ? Math.min(1000, now - stAt) : 0);
  stage.setInput(rideMs, v.state | 0, v.ii | 0, v.z || 1, v.nz | 0, v.toNext == null ? -1 : v.toNext, v.cue || null, v.clip || null,
    v.cueStart == null ? -1 : v.cueStart, v.cueDur | 0, v.rk || null, v.rclip || null, v.rStart == null ? -1 : v.rStart, v.rDur | 0,
    v.nextCue == null ? -1 : v.nextCue, v.vm || null, !!v.vc, v.vs | 0, v.rid || null);
  stage.frame(rideMs, (now - wall0) / 1000, dt);
  const L = stage.light(), eye = stage.eye(), tgt = stage.target();
  gl.viewport(0, 0, W, H); gl.clearColor(L[18], L[19], L[20], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.useProgram(prog);
  gl.uniformMatrix4fv(U.uViewProj, false, new Float32Array(mul(persp(stage.fov, W / H, 0.08, 40), look(eye, tgt))));
  gl.uniform3fv(U.uCam, eye); gl.uniform3fv(U.uZone, stage.zoneRgb());
  gl.uniform3f(U.uKeyDir, L[0], L[1], L[2]); gl.uniform3f(U.uKeyCol, L[3], L[4], L[5]); gl.uniform3f(U.uFillDir, L[6], L[7], L[8]); gl.uniform3f(U.uFillCol, L[9], L[10], L[11]);
  gl.uniform3f(U.uSky, L[12], L[13], L[14]); gl.uniform3f(U.uGround, L[15], L[16], L[17]); gl.uniform3f(U.uFog, L[18], L[19], L[20]); gl.uniform2f(U.uFogRange, L[21], L[22]);
  gl.uniform2f(U.uViewport, W, H); gl.uniform1f(U.uPool, L[23]);
  bind(0); gl.uniform4fv(U.uBones, ident); gl.drawElements(gl.TRIANGLES, bufs[0].n, gl.UNSIGNED_SHORT, 0);
  if (stage.riderCount > 0) { bind(2); for (let k = 0; k < stage.riderCount; k++) {
    gl.uniform4fv(U.uBones, stage.riderBones(k));
    gl.drawElements(gl.TRIANGLES, stage.riderShown(k) ? stage.riderCountShown(k) : stage.riderCountBikeOnly(k), gl.UNSIGNED_SHORT, stage.riderFirst(k) * 2); } }
  bind(1); gl.uniform4fv(U.uBones, stage.instructorBones()); gl.drawElements(gl.TRIANGLES, bufs[1].n, gl.UNSIGNED_SHORT, 0);
  if (st && st.hud) clocks(st.hud, now);
}

// ------------------------------------------------------------------ ride screen numbers
function mmss(ms) { if (ms == null || ms < 0) return "--:--"; const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : String(m).padStart(2, "0")) + ":" + String(x).padStart(2, "0"); }
function n(x) { return x == null ? "--" : String(Math.round(x)); }
function timeline(ivs) {
  const tl = $("tl"); [...tl.querySelectorAll("div")].forEach(d => d.remove());
  const total = ivs.reduce((a, b) => a + b.ms, 0) || 1;
  for (const iv of ivs) { const d = document.createElement("div"); d.style.flex = String(iv.ms / total); d.style.background = ZC[iv.z] || "#555"; tl.insertBefore(d, $("tlpos")); }
}
function clocks(h, now) {
  const run = st.v && st.v.state === 1, adv = run ? Math.min(1000, now - stAt) : 0;
  $("el").textContent = mmss(h.elapsed + adv); $("rem").textContent = mmss(h.remaining == null ? null : Math.max(0, h.remaining - adv));
  $("ivl").textContent = mmss(h.ivLeft == null ? null : Math.max(0, h.ivLeft - adv));
  if (setup && setup.intervals) { const tot = setup.intervals.reduce((a, b) => a + b.ms, 0); $("tlpos").style.left = (Math.min(1, (h.elapsed + adv) / tot) * 100) + "%"; }
}
function hud(h) {
  $("zoneName").textContent = "ZONE " + (h.zone || "-"); $("zoneName").style.color = ZC[h.zone] || "#fff";
  $("zoneSub").textContent = h.ivName || "";
  $("cad").textContent = n(h.cad); $("w").textContent = n(h.w); $("aw").textContent = n(h.avgW); $("ac").textContent = n(h.avgCad);
  $("kj").textContent = n(h.kj); $("hrv").textContent = n(h.hr);
  $("song").textContent = h.song || "--"; $("artist").textContent = h.artist || "";
  $("ergL").textContent = h.ergOn ? "Resistance · ERG" : "Resistance · Manual";
  $("ergT").textContent = h.ergOn ? (h.erg == null ? "-- W" : h.erg + " W") : "Zone " + (h.zone || "-");
  $("ergS").textContent = h.ergState || (h.ergOn ? "" : "Adjust resistance yourself");
  const s = $("status"); s.textContent = h.status || "LIVE";
  s.style.background = h.status === "SIMULATED" ? "#b98cff" : h.status === "LIVE" ? "#5cc46b" : "#f2c23a";
}

// ------------------------------------------------------------------ desktop demo (?demo=1): simulated, labelled
function startDemo() {
  const ivs = [{ z: 1, ms: 300000 }, { z: 2, ms: 600000 }, { z: 3, ms: 240000 }, { z: 2, ms: 300000 }, { z: 3, ms: 240000 }, { z: 1, ms: 120000 }];
  onMessage({ t: "setup", instructor: "tucker", rosterKey: "demo", day: 20424, hybrid: true, title: "Demo · 30 min Power Zone Endurance", intervals: ivs });
  const t0 = performance.now();
  setInterval(() => {
    const ms = performance.now() - t0; let a = 0, i = 0; while (i < ivs.length - 1 && a + ivs[i].ms <= ms) { a += ivs[i].ms; i++; }
    const z = ivs[i].z, w = [0, 120, 200, 260][z] + Math.round(Math.sin(ms / 3000) * 8);
    onMessage({ t: "state", v: { rideMs: ms, state: 1, ii: i, z, nz: (ivs[i + 1] || {}).z | 0, toNext: a + ivs[i].ms - ms, rid: "demo" },
      hud: { elapsed: ms, remaining: ivs.reduce((x, y) => x + y.ms, 0) - ms, ivLeft: a + ivs[i].ms - ms, zone: z, ivName: ["", "Warm-up", "Endurance", "Tempo"][z],
        w, cad: 88, hr: 120 + z * 8, avgW: 190, avgCad: 89, kj: Math.round(ms / 1000 * 0.19), ergOn: true, erg: w, ergState: "Automatic resistance",
        song: "Demo track", artist: "PeloVox", status: "SIMULATED" } });
  }, 250);
}
