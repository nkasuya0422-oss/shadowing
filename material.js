"use strict";
/* Audio and text calculations, no DOM. For マイ教材 (the learner's own audio + text): splitting text into
   sentences, finding where each sentence is in the audio, changing speed without changing pitch, and
   reading the title tag. For recordings: cutting a take into sentences. Works in the browser and in Node (for tests). */
(function (root) {

/* ---------- text → sentences ---------- */
const NO_BREAK = /(?:^|[\s("“‘'])(?:Mr|Mrs|Ms|Dr|Prof|St|Mt|vs|e\.g|i\.e|U\.S|U\.K|No|Fig|Jan|Feb|Aug|Sept|Oct|Nov|Dec|[A-Z])\.$/;
function splitText(text) {
  const t = text.replace(/[①-⑳]/g, " ").replace(/-[ \t]*\n\s*/g, "-").replace(/\s+/g, " ").trim();
  const out = [];
  let from = 0;
  const re = /[.!?…]+["'”’)\]]*(?=\s+["'“‘(\[]*[A-Z0-9])/g;
  for (let m; (m = re.exec(t)); ) {
    const end = m.index + m[0].length;
    if (m[0] === "." && NO_BREAK.test(t.slice(from, end)) && !/\bI\.$/.test(t.slice(from, end))) continue;
    out.push(t.slice(from, end).trim()); from = end;
  }
  out.push(t.slice(from).trim());
  return out.filter(s => /[A-Za-z0-9]/.test(s));
}
/* "英文 | 和訳" one per line, or plain English that is split into sentences */
function parseSentences(raw) {
  if (raw.includes("|")) return raw.split(/\n+/).map(line => {
    const [en, ja] = line.split("|").map(x => (x || "").trim());
    return {en: en.replace(/^\d+[.)]\s*/, ""), ja: ja || ""};
  }).filter(s => s.en);
  return splitText(raw).map(en => ({en, ja: ""}));
}

/* ---------- where the voice is ---------- */
/* stretches of voice in seconds; gaps shorter than minGap are part of normal speech (closures of t, k, p…) */
function voiced(pcm, sr, minGap) {
  const F = Math.round(sr * 0.01), db = [];
  for (let i = 0; i + F <= pcm.length; i += F) { let e = 0; for (let k = i; k < i + F; k++) e += pcm[k] * pcm[k]; db.push(10 * Math.log10(e / F + 1e-10)); }
  if (!db.length) return [];
  const s = db.slice().sort((a, b) => a - b), floor = s[Math.floor(s.length * 0.03)], loud = s[Math.floor(s.length * 0.95)];
  const th = Math.max(loud - 34, Math.min(floor + 10, loud - 18));
  const segs = [];
  db.forEach((v, i) => {
    if (v < th) return;
    const a = i * 0.01, b = a + 0.01, last = segs[segs.length - 1];
    if (last && a - last.b < minGap) last.b = b; else segs.push({a, b});
  });
  return segs.filter(x => x.b - x.a >= 0.05);                        // clicks and breaths
}
/* roughly how long a sentence takes to say */
function weight(en) {
  return en.replace(/[^A-Za-z0-9]/g, "").replace(/\d/g, "xxxx").length + en.split(/\s+/).length;
}
/* Finds the N+1 boundaries of N sentences. Pauses inside a sentence are often as long as those between
   sentences, so the length of the text decides and the length of the pause helps.
   Returns {bounds, sure, pauses}: bounds and pauses in seconds, sure[i] = the start of sentence i is reliable. */
function fitSentences(pcm, sr, texts) {
  const N = texts.length, dur = pcm.length / sr, w = texts.map(weight);
  const wide = voiced(pcm, sr, 0.14);
  const mid = (segs, j) => (segs[j].b + segs[j + 1].a) / 2;
  const pauses = wide.slice(1).map((_, j) => mid(wide, j));
  if (!N || !wide.length) return {bounds: [0, dur], sure: [false], pauses};
  let segs = wide;
  if (segs.length < N) segs = voiced(pcm, sr, 0.05);
  const M = segs.length, len = segs.map(s => s.b - s.a);
  const gap = segs.map((s, j) => j ? s.a - segs[j - 1].b : 9);       // the pause before piece j
  if (M < N) {                                                       // hardly any pauses: share the time out by length
    const total = w.reduce((a, b) => a + b, 0), a0 = segs[0].a, z = segs[M - 1].b;
    let c = 0; const bounds = [Math.max(0, a0 - 0.1)];
    w.forEach(x => { c += x; bounds.push(a0 + (z - a0) * c / total); });
    bounds[N] = Math.min(dur, z + 0.3);
    return {bounds, sure: w.map((_, i) => i === 0), pauses};
  }
  const C = [0], G = [0];                                            // running voice time, and the price of long pauses kept inside a sentence
  for (let j = 0; j < M; j++) { C.push(C[j] + len[j]); G.push(G[j] + Math.max(0, gap[j] - 0.45) * 4); }
  const starts = [0];                                                // a track may open with its number or title
  for (let j = 1; j < M && segs[j].a < 8 && M - j >= N; j++) if (gap[j] >= 0.8 && C[j] < 3.5) starts.push(j);
  let best = null;
  starts.forEach(s0 => {
    const unit = (C[M] - C[s0]) / w.reduce((a, b) => a + b, 0);
    const cost = (i, a, b) => {                                      // sentence i spoken by pieces a..b-1
      const want = w[i] * unit, off = (C[b] - C[a] - want) / (0.13 * want + 0.2);
      return off * off + (G[b] - G[a + 1]) + (a > s0 ? 2 * (1 - Math.min(gap[a] / 0.7, 1)) : 0);
    };
    let prev = new Array(M + 1).fill(Infinity); prev[s0] = 0;
    const back = [];
    for (let i = 0; i < N; i++) {
      const cur = new Array(M + 1).fill(Infinity), from = new Array(M + 1).fill(-1);
      for (let b = s0 + i + 1; b <= M - (N - 1 - i); b++) for (let a = s0 + i; a < b; a++) {
        const c = prev[a] + cost(i, a, b); if (c < cur[b]) { cur[b] = c; from[b] = a; }
      }
      back.push(from); prev = cur;
    }
    const total = prev[M] + (s0 ? 1 : 0);
    if (best && total >= best.total) return;
    const at = [M]; for (let i = N - 1; i >= 0; i--) at.unshift(back[i][at[0]]);
    best = {total, at, cost};
  });
  const at = best.at;
  const bounds = at.map((j, i) => i === N ? Math.min(dur, segs[M - 1].b + 0.3) : j ? mid(segs, j - 1) : Math.max(0, segs[0].a - 0.15));
  // reliable = moving this boundary to another pause would make both neighbours fit clearly worse
  const sure = at.slice(0, N).map((j, i) => {
    if (!i) return true;
    const here = best.cost(i - 1, at[i - 1], j) + best.cost(i, j, at[i + 1]);
    for (let k = at[i - 1] + 1; k < at[i + 1]; k++)
      if (k !== j && best.cost(i - 1, at[i - 1], k) + best.cost(i, k, at[i + 1]) < here + 1.5) return false;
    return true;
  });
  return {bounds, sure, pauses};
}
/* the part of [a, b] that has voice, with a little room so soft first and last sounds are kept */
function trim(pcm, sr, a, b) {
  const i = Math.max(0, Math.floor(a * sr)), j = Math.min(pcm.length, Math.ceil(b * sr));
  const v = voiced(pcm.subarray(i, j), sr, 0.14);
  if (!v.length) return {a, b};
  return {a: Math.max(a, a + v[0].a - 0.1), b: Math.min(b, a + v[v.length - 1].b + 0.15)};
}

/* ---------- cutting a take into sentences ---------- */
/* starts[i] = when the model began sentence i. A shadowing learner runs behind by an amount that differs from person
   to person, so cutting at fixed times loses the last words or lets the next sentence in. Find the learner's usual
   delay from where pauses end, then cut in the learner's own pauses. Returns [{a, b}]. */
function splitTake(pcm, sr, starts) {
  const dur = pcm.length / sr, N = starts.length;
  const fixed = i => ({a: Math.max(0, starts[i] - 0.15), b: Math.min(dur, i < N - 1 ? starts[i + 1] + 0.7 : dur)});
  const segs = starts.map((_, i) => fixed(i)), v = voiced(pcm, sr, 0.1);
  if (N < 2 || v.length < 2) return segs;
  const on = v.map((s, j) => ({t: s.a, gap: Math.min(j ? s.a - v[j - 1].b : 0.6, 0.6)}));   // where voice comes back after a pause
  let delay = 0, top = 0;
  for (let L = 0.05; L <= 2.5; L += 0.05) {
    let sum = 0;
    starts.forEach(s => { let m = 0; on.forEach(o => { const d = Math.abs(o.t - s - L); if (d < 0.5) m = Math.max(m, o.gap * (1 - d / 0.5)); }); sum += m; });
    sum *= 1 - 0.06 * L;                                             // between equally good fits, the shorter delay
    if (sum > top) { top = sum; delay = L; }
  }
  if (top < 0.08 * N) return segs;                                   // no clear pattern (the model may have leaked into the microphone)
  for (let i = 1; i < N; i++) {
    let best = null;
    on.forEach(o => {
      const d = o.t - starts[i] - delay; if (d < -0.9 || d > 1.3 || o.t < starts[i] - 0.1) return;
      const c = o.gap - 0.35 * Math.abs(d); if (!best || c > best.c) best = {c, t: o.t, gap: o.gap};
    });
    if (!best || best.t <= segs[i - 1].a + 0.3) continue;
    const cut = best.t - Math.min(0.12, best.gap / 2);
    segs[i - 1].b = cut; segs[i].a = cut;
  }
  return segs;
}

/* ---------- how clear a recording is ---------- */
/* The highest frequency (kHz) that carries any voice. Bluetooth earphones in call mode stop at about 4, 8 or 12;
   a phone's own microphone goes on to 14 or more. s, f and th sounds live up there. */
function voiceTop(pcm, sr){
  const N = 1024, hop = Math.max(N, Math.floor(pcm.length / 1500)), bands = Math.floor(sr / 2000), all = Array.from({length: bands}, () => []);
  const re = new Float32Array(N), im = new Float32Array(N);
  for (let at = 0; at + N <= pcm.length; at += hop){
    for (let i = 0; i < N; i++){                                    // Hann window, bit-reversed order
      let r = 0; for (let b = 1, k = i; b < N; b <<= 1, k >>= 1) r = r << 1 | k & 1;
      re[r] = pcm[at + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[r] = 0;
    }
    for (let len = 2; len <= N; len <<= 1) for (let k = 0; k < len / 2; k++){
      const wr = Math.cos(2 * Math.PI * k / len), wi = -Math.sin(2 * Math.PI * k / len);
      for (let i = k; i < N; i += len){
        const j = i + len / 2, xr = re[j] * wr - im[j] * wi, xi = re[j] * wi + im[j] * wr;
        re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi;
      }
    }
    const e = new Float64Array(bands), n = new Float64Array(bands);
    for (let i = 1; i < N / 2; i++){ const b = Math.floor(i * sr / N / 1000); if (b < bands){ e[b] += re[i] * re[i] + im[i] * im[i]; n[b]++; } }
    for (let b = 0; b < bands; b++) all[b].push(e[b] / (n[b] || 1));
  }
  if (!all.length || all[0].length < 10) return null;
  const loud = all.map(v => v.sort((x, y) => x - y)[Math.floor(v.length * 0.98)]), ref = Math.max(...loud.slice(0, 4));
  if (!(ref > 0)) return null;
  let top = 0;
  while (top < bands && loud[top] > ref * 1e-6) top++;              // 60 dB below the voice = nothing there
  return top;
}

/* ---------- voice pitch ---------- */
/* Pitch every 10 ms in semitones above 55 Hz (12 = one octave), null where there is no voice. Semitones, so that
   a low and a high voice can be compared. YIN: the lag at which the wave best repeats itself. */
function pitchTrack(pcm, sr){
  const D = Math.max(1, Math.round(sr / 8000)), r = sr / D, n = Math.floor(pcm.length / D), x = new Float32Array(n);
  for (let i = 0; i < n; i++){ let e = 0; for (let k = 0; k < D; k++) e += pcm[i * D + k]; x[i] = e / D; }
  const W = Math.round(r * 0.032), lo = Math.floor(r / 420), hi = Math.ceil(r / 65), hop = r / 100, out = [], pow = [];
  const d = new Float32Array(hi + 2);
  for (let f = 0; Math.round(f * hop) + W + hi + 1 <= n; f++){
    const at = Math.round(f * hop); let e = 0; for (let i = 0; i < W; i++) e += x[at + i] * x[at + i];
    pow.push(e / W); out.push(null);
  }
  const loud = pow.slice().sort((p, q) => p - q)[Math.floor(pow.length * 0.95)] || 0;
  for (let f = 0; f < out.length; f++){
    if (pow[f] < loud * 1e-3 || !loud) continue;                    // 30 dB below the loud parts: breath or background
    const at = Math.round(f * hop); let sum = 0, pick = 0;
    for (let L = 1; L <= hi + 1; L++){
      let e = 0; for (let i = 0; i < W; i++){ const v = x[at + i] - x[at + i + L]; e += v * v; }
      sum += e; d[L] = sum ? e * L / sum : 1;
      if (L > lo + 1 && !pick && d[L-1] < 0.18 && d[L] >= d[L-1]) pick = L - 1;
      if (pick) break;
    }
    if (pick <= lo) continue;
    const a = d[pick-1], b = d[pick], c = d[pick+1], q = a + c - 2 * b, L = pick + (q > 0 ? 0.5 * (a - c) / q : 0);
    out[f] = 12 * Math.log2(r / L / 55);
  }
  const mid = median(out.filter(v => v != null));
  return out.map((v, f) => {                                        // drop lone frames and jumps to a wrong octave
    if (v == null || Math.abs(v - mid) > 14) return null;
    const near = out.slice(Math.max(0, f - 2), f + 3).filter(u => u != null);
    return near.length >= 3 ? median(near) : null;
  });
}
const median = a => { const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length ? (b.length % 2 ? b[m] : (b[m-1] + b[m]) / 2) : null; };
/* how high each word goes, from its position in the audio ({off, dur} in seconds): sets w.st, in semitones above the
   middle of the whole clip. A word with hardly any voice in it gets none. */
function addPitch(pcm, words, sr){
  const t = pitchTrack(pcm, sr), mid = median(t.filter(v => v != null));
  words.forEach(w => {
    if (w.err === "Omission" || !(w.dur > 0) || mid == null) return;
    const v = t.slice(Math.max(0, Math.floor(w.off * 100) - 1), Math.ceil((w.off + w.dur) * 100)).filter(u => u != null).sort((p, q) => p - q);
    if (v.length >= 4) w.st = +(v[Math.floor((v.length - 1) * 0.85)] - mid).toFixed(1);
  });
  return words;
}

/* ---------- speed without changing pitch (WSOLA) ---------- */
function stretch(x, rate, sr) {
  if (Math.abs(rate - 1) < 0.01) return x;
  const H = Math.round(sr * 0.016), W = 2 * H, S = Math.round(sr * 0.01);
  const win = new Float32Array(W); for (let i = 0; i < W; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / W);
  const n = Math.round(x.length / rate), out = new Float32Array(n + W);
  const at = i => i >= 0 && i < x.length ? x[i] : 0;
  const match = (p, q, step) => {                                    // how alike the audio at p and q is
    let xy = 0, xx = 1e-9;
    for (let k = 0; k < H; k += step) { const u = at(p + k); xy += u * at(q + k); xx += u * u; }
    return xy / Math.sqrt(xx);
  };
  let prev = 0;
  for (let o = 0; o < n; o += H) {
    const goal = Math.round(o * rate);
    let pos = goal;
    if (o) {
      const next = prev + H;                                         // what would follow naturally
      let top = -Infinity;
      for (let d = -S; d <= S; d += 6) { const m = match(goal + d, next, 6); if (m > top) { top = m; pos = goal + d; } }
      const c = pos; top = -Infinity;
      for (let d = -5; d <= 5; d++) { const m = match(c + d, next, 2); if (m > top) { top = m; pos = c + d; } }
    }
    for (let k = 0; k < W; k++) out[o + k] += at(pos + k) * (o || k >= H ? win[k] : 1);
    prev = pos;
  }
  return out.subarray(0, n);
}

/* ---------- title from the ID3v2 tag ---------- */
function id3Title(bytes) {
  const d = bytes;
  if (!(d[0] === 0x49 && d[1] === 0x44 && d[2] === 0x33)) return "";
  const ver = d[3], short = ver === 2, head = short ? 6 : 10;
  const end = Math.min(d.length, 10 + ((d[6] << 21) | (d[7] << 14) | (d[8] << 7) | d[9]));
  for (let p = 10; p + head < end && d[p]; ) {
    const id = String.fromCharCode(...d.subarray(p, p + (short ? 3 : 4)));
    const size = short ? (d[p+3] << 16) | (d[p+4] << 8) | d[p+5]
      : ver === 4 ? (d[p+4] << 21) | (d[p+5] << 14) | (d[p+6] << 7) | d[p+7] : ((d[p+4] << 24) | (d[p+5] << 16) | (d[p+6] << 8) | d[p+7]) >>> 0;
    if (id === "TT2" || id === "TIT2") {
      const enc = d[p + head], body = d.subarray(p + head + 1, Math.min(end, p + head + size));
      const be = enc === 2 || (body[0] === 0xfe && body[1] === 0xff);
      // tags marked Latin-1 from Japanese software usually hold Shift_JIS
      const name = enc === 3 ? "utf-8" : enc === 0 ? "shift_jis" : be ? "utf-16be" : "utf-16le";
      try { return new TextDecoder(name).decode(body).split("\0")[0].replace(/^\ufeff/, "").trim(); } catch (e) { return ""; }
    }
    p += head + size;
  }
  return "";
}

const api = {splitText, parseSentences, voiced, fitSentences, trim, splitTake, voiceTop, pitchTrack, addPitch, stretch, id3Title};
if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Material = api;
})(typeof window !== "undefined" ? window : globalThis);
