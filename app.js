"use strict";
/* Shadowing PWA
   練習: model audio in earphones + mic recording (own voice only, no scoring)
   提出: the chosen take is cut per sentence, sent to Azure pronunciation assessment,
         and turned into Japanese feedback on linking, weak forms, reductions and sounds (coach.js). */

const EXAMPLES = [
  {title:"Weekend plans", level:"中級", sentences:[
    {en:"I'm thinking about going hiking this weekend.", ja:"今週末、ハイキングに行こうかなと思ってる。"},
    {en:"The forecast says it's going to be sunny on Saturday.", ja:"予報だと土曜日は晴れるらしい。"},
    {en:"If it rains, I'll probably just stay home and catch up on some reading.", ja:"雨なら、たぶん家でたまった本を読むよ。"},
    {en:"Do you want to come along?", ja:"一緒に来る？"},
    {en:"We could grab lunch at that little place near the station afterwards.", ja:"そのあと駅の近くの小さなお店でランチしてもいいね。"}
  ]},
  {title:"Ordering at a café", level:"初級", sentences:[
    {en:"Hi, can I get a medium latte, please?", ja:"こんにちは、ラテのMをお願いできますか？"},
    {en:"Could you make it with oat milk?", ja:"オーツミルクにしてもらえますか？"},
    {en:"For here, please.", ja:"店内で。"},
    {en:"Oh, and one of those blueberry muffins, too.", ja:"あ、あとそのブルーベリーマフィンも一つ。"}
  ]},
  {title:"Introducing yourself at work", level:"上級", sentences:[
    {en:"I've been working in sales for about five years now.", ja:"営業の仕事をして5年ほどになります。"},
    {en:"Most of my experience is in building long-term relationships with clients.", ja:"経験の多くは、顧客との長期的な関係づくりです。"},
    {en:"Recently, I've gotten more interested in using data to back up my decisions.", ja:"最近は、データで判断を裏付けることに関心が高まっています。"},
    {en:"That's a big part of why I'm looking for a new challenge.", ja:"それが新しい挑戦を探している大きな理由です。"}
  ]}
];

const CLAUDE_PROMPT = `シャドーイング用の英語教材を作ってください。
- レベル: 中級（日常会話）
- トピック: おまかせ
- 6文、自然な話し言葉のアメリカ英語（短縮形やよく使う句動詞を含める）
- 1行に1文、「英文 | 和訳」の形式で、それ以外は何も書かないでください。`;

const AZ_VOICES = [
  ["en-US-AvaMultilingualNeural","Ava（アメリカ・女性）"], ["en-US-AndrewMultilingualNeural","Andrew（アメリカ・男性）"],
  ["en-US-EmmaMultilingualNeural","Emma（アメリカ・女性）"], ["en-US-BrianMultilingualNeural","Brian（アメリカ・男性）"],
  ["en-US-JennyNeural","Jenny（アメリカ・女性）"], ["en-US-GuyNeural","Guy（アメリカ・男性）"],
  ["en-GB-SoniaNeural","Sonia（イギリス・女性）"], ["en-GB-RyanNeural","Ryan（イギリス・男性）"],
  ["en-AU-NatashaNeural","Natasha（オーストラリア・女性）"]
];

const $ = id => document.getElementById(id);
const store = {
  get(k, d){ try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch(e){ return d; } },
  set(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch(e){ return false; } }
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const wait = ms => new Promise(r => setTimeout(r, ms));

let current = store.get("script", null) || EXAMPLES[0];
let modelFile = null, modelUrl = null;
const az = () => { const c = store.get("azure", null); return c && c.key && c.region ? c : null; };

/* ---------- tabs ---------- */
document.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => showTab(b.dataset.p)));
function showTab(p){
  document.querySelectorAll(".tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.p === p)));
  ["src","practice","report","versant","settings"].forEach(k => $("p-"+k).hidden = k !== p);
  document.querySelector(".dock").hidden = p === "versant";
  if (p !== "practice"){ stopOne(); hushTakes(); recDone(); }
  if (p !== "src") stopCut();
  if (p !== "report" && document.querySelector(".pick .playing")){ stopModel(); setAudioSession("auto"); }
  if (window.Versant){ if (p === "versant") window.Versant.show(); else if (showTab.last === "versant") window.Versant.cancel(); }
  showTab.last = p;
  window.scrollTo(0, 0);
}

/* ---------- annotated sentence rendering ---------- */
const LINKS = new Set(["link","flap","hdrop","double"]);
const GROUPS = new Set(["reduce","tyou","dyou"]);
/* judge: optional {tok:[{acc,err}], marks:{"i-j":status}} */
function sentenceEl(text, judge){
  const toks = Coach.tokenize(text), marks = Coach.annotate(toks);
  const el = document.createElement("div"); el.className = "en";
  const byStart = {}, linkAfter = {}, goneAt = {}, weakAt = {};
  marks.forEach(m => {
    if (GROUPS.has(m.type)) byStart[m.i] = m;
    else if (LINKS.has(m.type)) linkAfter[m.i] = m;
    else if (m.type === "elide" || m.type === "stopt") goneAt[m.i] = true;
    else if (m.type === "weak") weakAt[m.i] = m;
  });
  const tokHTML = i => {
    const t = toks[i]; let raw = esc(t.raw);
    if (goneAt[i]) raw = raw.replace(/([td])([^a-zA-Z]*)$/, '<span class="gone">$1</span>$2');
    let cls = "tk";
    if (weakAt[i]) cls += " weak";
    const j = judge && judge.tok[i];
    if (j) { if (!j.acc && j.acc !== 0 || j.err === "Omission") cls += " s-ng"; else if (j.acc < 50) cls += " s-ng"; else if (j.acc < 75) cls += " s-warn"; }
    return `<span class="${cls}">${raw}</span>`;
  };
  const sep = i => {
    const m = linkAfter[i];
    if (m) { const st = judge && judge.marks[`${m.i}-${m.j}`]; return `<span class="lk"${st === "ng" ? ' style="color:var(--miss)"' : ""}>‿</span>`; }
    return " ";
  };
  let html = "";
  for (let i = 0; i < toks.length; i++){
    const g = byStart[i];
    if (g){
      let inner = "";
      for (let k = g.i; k <= g.j; k++) inner += tokHTML(k) + (k < g.j ? '<span class="lk">‿</span>' : "");
      const st = judge && judge.marks[`${g.i}-${g.j}`];
      html += `<ruby class="tk red"${st === "ng" ? ' style="text-decoration-color:var(--miss)"' : ""}>${inner}<rt>${esc(g.reading)}</rt></ruby>`;
      i = g.j;
    } else if (weakAt[i]) {
      html += `<ruby>${tokHTML(i)}<rt>${esc(weakAt[i].reading)}</rt></ruby>`;
    } else html += tokHTML(i);
    if (i < toks.length - 1) html += sep(i);
  }
  el.innerHTML = html;
  return el;
}

/* ---------- script ---------- */
function setScript(s){
  if (session) return;
  stopOne();
  if (repeating) stopRepeat();
  repIdx = 0;
  current = s; store.set("script", s);
  render();
}
function render(){
  $("curTitle").textContent = current.title;
  syncVoiceField(); renderMats(); renderDaily(); renderRound();
  if (typeof renderIssues === "function") try { renderIssues(); } catch(e){}
  const box = $("script"); box.innerHTML = "";
  current.sentences.forEach((s, i) => {
    const d = document.createElement("div");
    d.className = "sent"; d.id = "sent-" + i;
    d.innerHTML = `<span class="no">${String(i+1).padStart(2,"0")}</span><span></span>`;
    d.children[1].appendChild(sentenceEl(s.en));
    if (i === repIdx) d.classList.add("sel");
    d.addEventListener("click", () => onSentenceTap(i));
    if (s.ja){ const j = document.createElement("div"); j.className = "ja"; j.textContent = s.ja; d.children[1].appendChild(j); }
    const c = document.createElement("div"); c.className = "sctl";
    c.innerHTML = '<button type="button" class="s-play"></button><button type="button" class="s-loop"></button>';
    c.children[0].addEventListener("click", e => { e.stopPropagation(); playOne(i); });
    c.children[1].addEventListener("click", e => { e.stopPropagation(); loopOne(i); });
    d.children[1].appendChild(c);
    box.appendChild(d);
  });
  syncSentBtns();
  const ex = $("examples"); ex.innerHTML = "";
  EXAMPLES.forEach(e => {
    const b = document.createElement("button");
    b.className = "ex" + (e.title === current.title ? " on" : "");
    b.innerHTML = "<span></span><span class='chip'></span>";
    b.children[0].textContent = `${e.title}（${e.sentences.length}文）`;
    b.children[1].textContent = e.level;
    b.addEventListener("click", () => choose(e));
    ex.appendChild(b);
  });
}
function mark(i){ document.querySelectorAll(".sent").forEach((el,k) => el.classList.toggle("now", k === i)); }

const applyView = () => {
  $("script").classList.toggle("blind", $("blind").checked);
  $("script").classList.toggle("hideja", $("hideJa").checked);
  $("script").classList.toggle("plain", !$("marksOn").checked);
  $("legend").hidden = !$("marksOn").checked;
  store.set("view", {marks: $("marksOn").checked, blind: $("blind").checked, hideJa: $("hideJa").checked});
};
(() => { const v = store.get("view", null); if (v){ $("marksOn").checked = v.marks; $("blind").checked = v.blind; $("hideJa").checked = v.hideJa; } })();
["marksOn","blind","hideJa"].forEach(id => $(id).addEventListener("change", applyView));

$("ownBtn").addEventListener("click", () => {
  const raw = $("own").value.trim(); if (!raw) return;
  const sentences = Material.parseSentences(raw);
  if (!sentences.length) return;
  choose({title: sentences[0].en.split(/\s+/).slice(0,4).join(" ") + "…", level:"", sentences});
});
$("promptBtn").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(CLAUDE_PROMPT); $("promptMsg").textContent = "コピーしました。Claudeのチャットに貼って、返ってきた文をここに貼り付けてください。"; }
  catch(e){ $("own").value = CLAUDE_PROMPT; $("promptMsg").textContent = "コピーできなかったので上の欄に入れました。選択してコピーしてください。"; }
});

/* ---------- model audio file ---------- */
$("audioFile").addEventListener("change", e => {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  if (modelUrl) URL.revokeObjectURL(modelUrl);
  stopOne(); if (repOnly) stopRepeat();
  modelFile = f; modelUrl = URL.createObjectURL(f);
  $("script").classList.add("file-model");
  $("audioName").textContent = "お手本: " + f.name;
  $("audioClear").hidden = false; syncVoiceField();
});
$("audioClear").addEventListener("click", clearModelFile);
function clearModelFile(){
  if (modelUrl) URL.revokeObjectURL(modelUrl);
  modelFile = null; modelUrl = null; $("audioFile").value = "";
  $("script").classList.remove("file-model");
  $("audioName").textContent = "未選択（合成音声を使用）";
  $("audioClear").hidden = true; syncVoiceField();
}

/* ---------- マイ教材: the learner's own audio and text. Kept only on this device (IndexedDB), never uploaded
   to the repository. Each sentence becomes a clip cut from the recording, so repeat, per-sentence play,
   recording and scoring work the same way as with an Azure voice. ---------- */
const usingMat = () => !modelUrl && !!current.mat;
function syncVoiceField(){ $("voiceField").hidden = !!modelUrl || !!current.mat; }
const matDB = () => new Promise((res, rej) => {
  const q = indexedDB.open("shadowing", 1);
  q.onupgradeneeded = () => { q.result.createObjectStore("meta", {keyPath: "id"}); q.result.createObjectStore("audio"); };
  q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
});
async function matTx(write, fn){
  const db = await matDB();
  return new Promise((res, rej) => {
    const t = db.transaction(["meta", "audio"], write ? "readwrite" : "readonly"), r = fn(t.objectStore("meta"), t.objectStore("audio"));
    t.oncomplete = () => { db.close(); res(r && r.result); };
    t.onabort = t.onerror = () => { db.close(); rej(t.error || new Error("matdb")); };
  });
}
let mats = [];
const byTitle = (a, b) => a.title.localeCompare(b.title, "ja", {numeric: true});
const matsReady = matTx(false, meta => meta.getAll()).then(list => { mats = list.sort(byTitle); }).catch(() => {});
const matOf = id => mats.find(m => m.id === id);
const matScript = m => ({title: m.title, level: "マイ教材", mat: m.id, sentences: m.sentences});
const saveMat = m => matTx(true, meta => meta.put(m));

const MAT_SR = 24000;
async function matDecode(ab){
  const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, MAT_SR);
  const buf = await new Promise((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p && p.catch) p.catch(rej); });
  const x = buf.getChannelData(0); if (buf.numberOfChannels < 2) return x;
  const y = buf.getChannelData(1), out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = (x[i] + y[i]) / 2;
  return out;
}
let matAudio = {id: null, pcm: null};                             // one decoded recording at a time, to spare memory
async function matPcm(id){
  if (matAudio.id === id) return matAudio.pcm;
  const ab = await matTx(false, (_, audio) => audio.get(id)); if (!ab) throw new Error("mat-gone");
  const pcm = matDecode(ab); matAudio = {id, pcm};                // parallel callers share the same promise
  try { return await pcm; } catch(e){ matAudio = {id: null, pcm: null}; throw new Error("mat-decode"); }
}
const matClips = new Map();
/* one sentence at the given speed, as the URL of a WAV (rate 1 = as recorded) */
async function matClip(id, i, rate){
  await matsReady;
  const m = matOf(id); if (!m || !m.bounds || !m.sentences[i]) throw new Error("mat-gone");
  const k = `${id}|${m.bounds[i]}|${m.bounds[i+1]}|${rate}`;
  if (matClips.has(k)) return matClips.get(k);
  const pcm = await matPcm(id), t = Material.trim(pcm, MAT_SR, m.bounds[i], m.bounds[i+1]);
  await wait(0);                                                   // let the screen update between sentences
  const url = URL.createObjectURL(wav(Material.stretch(pcm.subarray(Math.floor(t.a * MAT_SR), Math.floor(t.b * MAT_SR)), rate, MAT_SR), MAT_SR));
  matClips.set(k, url);
  for (const [old, u] of matClips){                                // newest clips only
    if (matClips.size <= Math.max(40, m.sentences.length + 5)) break;
    matClips.delete(old); bufCache.delete(u); URL.revokeObjectURL(u);
  }
  return url;
}
/* the model voice of sentence i, whichever kind the current material uses */
const modelClip = (i, voice, rate) => usingMat() ? matClip(current.mat, i, rate) : azClip(current.sentences[i].en, voice, rate);

const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
function renderMats(){
  const box = $("mats"); box.innerHTML = "";
  mats.forEach(m => {
    const d = document.createElement("div"); d.className = "mrow";
    d.innerHTML = `<button class="ex"><span><span class="t"></span><div class="sub"></div></span></button><button class="btn ghost small">編集</button>`;
    d.children[0].classList.toggle("on", current.mat === m.id);
    const check = m.bounds ? m.sure.filter(x => !x).length : 0;
    d.querySelector(".t").textContent = m.title;
    d.querySelector(".sub").textContent = m.bounds ? `${roundTag(matScript(m))}${m.sentences.length}文・${mmss(m.dur)}${check ? `・区切りの確認 ${check}か所` : ""}` : `${mmss(m.dur)}・英文を入れると使えます`;
    d.children[0].addEventListener("click", () => { if (!m.bounds){ openMat(m.id); return; } clearModelFile(); choose(matScript(m)); });
    d.children[1].addEventListener("click", () => openMat(m.id));
    box.appendChild(d);
  });
}
const matMsg = (t, err) => { $("matMsg").textContent = t; $("matMsg").className = err ? "err" : "sub"; };
$("matFiles").addEventListener("change", async e => {
  const files = [...e.target.files]; e.target.value = ""; if (!files.length) return;
  await matsReady;
  let added = 0, same = 0; const failed = [];
  for (const f of files){
    matMsg(`取り込み中… ${added + same + failed.length + 1}/${files.length}`);
    if (mats.some(m => m.file === f.name && m.size === f.size)){ same++; continue; }
    try {
      const ab = await f.arrayBuffer(), title = Material.id3Title(new Uint8Array(ab)) || f.name.replace(/\.[^.]+$/, "");
      const pcm = await matDecode(ab.slice(0));                    // decoding empties the buffer it is given
      const m = {id: "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title, file: f.name, size: f.size, dur: pcm.length / MAT_SR, text: "", sentences: [], bounds: null, sure: [], pauses: []};
      await matTx(true, (meta, audio) => { meta.put(m); audio.put(ab, m.id); });
      mats.push(m); added++;
    } catch(err){ failed.push(f.name); }
  }
  mats.sort(byTitle); renderMats();
  matMsg([added ? `${added}本を取り込みました。それぞれに英文を入れてください。` : "", same ? `${same}本は取り込み済みでした。` : "", failed.length ? `取り込めなかったファイル: ${failed.join("、")}` : ""].join(""), !!failed.length);
  try { navigator.storage && navigator.storage.persist && await navigator.storage.persist(); } catch(err){}
});

let editId = null, editRun = 0, cutOn = false;
/* text pasted but not saved is easy to lose, so ask before leaving it */
function leaveEdit(){
  const m = matOf(editId), text = $("matText").value.trim();
  return !m || !text || text === m.text || confirm("英文がまだ保存されていません。保存せずに閉じますか？");
}
function stopCut(){ if (!cutOn) return; cutOn = false; editRun++; stopModel(); setAudioSession("auto"); }
function openMat(id){
  const m = matOf(id); if (!m || session || (id !== editId && !leaveEdit())) return;
  if (repeating) stopRepeat(); stopOne(); stopCut(); stopModel();
  editId = id; $("matEdit").hidden = false;
  $("matTitle").value = m.title; $("matText").value = m.text; editMsg("");
  renderCuts(); $("matEdit").scrollIntoView({behavior: "smooth", block: "start"});
}
function closeMat(){ stopCut(); editId = null; $("matEdit").hidden = true; }
const editMsg = (t, err) => { $("matEditMsg").textContent = t; $("matEditMsg").className = err ? "err" : "sub"; };
/* the practice screen follows edits to the material it is showing */
function matChanged(m){ renderMats(); if (current.mat === m.id && m.bounds) setScript(matScript(m)); }
$("matSave").addEventListener("click", async () => {
  const m = matOf(editId); if (!m) return;
  const text = $("matText").value.trim(), title = $("matTitle").value.trim() || m.title;
  const sentences = Material.parseSentences(text);
  if (!sentences.length){ editMsg("英文を入れてください。", true); return; }
  if (m.bounds && text === m.text){                                // only the title changed: keep hand-made corrections
    m.title = title;
    try { await saveMat(m); } catch(e){ editMsg("保存できませんでした。iPhoneの空き容量を確認してください。", true); return; }
    mats.sort(byTitle); matChanged(m); editMsg("保存しました。"); return;
  }
  if (m.bounds && m.edited && !confirm("英文が変わったので、文の区切りを作り直します。手で直した区切りは消えます。よろしいですか？")) return;
  $("matSave").disabled = true; editMsg("音声に合わせて文を区切っています…");
  try {
    const pcm = await matPcm(m.id); await wait(30);
    const r = Material.fitSentences(pcm, MAT_SR, sentences.map(s => s.en));
    Object.assign(m, {title, text, sentences, bounds: r.bounds, sure: r.sure, pauses: r.pauses, edited: false});
    await saveMat(m); mats.sort(byTitle); matChanged(m); renderCuts();
    const n = r.sure.filter(x => !x).length;
    editMsg(`${sentences.length}文に区切りました。` + (n ? `「要確認」の${n}文を聞いて、ずれていたら始まりを直してください。` : "いくつか聞いて、ずれていないか確かめてください。"));
  } catch(e){ editMsg("区切れませんでした。音声を取り込み直してください。", true); }
  $("matSave").disabled = false;
});
$("matClose").addEventListener("click", () => { if (!leaveEdit()) return; closeMat(); $("matCard").scrollIntoView({behavior: "smooth", block: "start"}); });
$("matUse").addEventListener("click", () => { const m = matOf(editId); if (!m || !m.bounds || !leaveEdit()) return; closeMat(); clearModelFile(); choose(matScript(m)); });
$("matDelete").addEventListener("click", async () => {
  const m = matOf(editId); if (!m || !confirm(`「${m.title}」を削除します。音声・英文・区切りがこのiPhoneから消えます。`)) return;
  try { await matTx(true, (meta, audio) => { meta.delete(m.id); audio.delete(m.id); }); } catch(e){ editMsg("削除できませんでした。", true); return; }
  mats = mats.filter(x => x !== m); closeMat();
  if (matAudio.id === m.id) matAudio = {id: null, pcm: null};
  if (current.mat === m.id) setScript(EXAMPLES[0]); else renderMats();
  matMsg("削除しました。");
});
/* the editor's list: listen to each sentence and move where it starts (which is also where the one before it ends) */
function renderCuts(){
  const m = matOf(editId), box = $("matCuts"); box.innerHTML = "";
  $("matUse").hidden = !m || !m.bounds; if (!m || !m.bounds) return;
  m.sentences.forEach((s, i) => {
    const d = document.createElement("div"); d.className = "cut";
    d.innerHTML = `<div class="row"><span class="no">${String(i + 1).padStart(2, "0")}</span><span class="sub tm"></span><span class="chip" hidden>要確認</span></div><div class="ct"></div>
      <button class="btn ghost small" data-a="play">▶\uFE0E この文を聞く</button>
      <div class="cutctl"><button data-a="prev">≪ 前の間</button><button data-a="back">−0.1秒</button><button data-a="fwd">＋0.1秒</button><button data-a="next">次の間 ≫</button></div>`;
    d.querySelector(".tm").textContent = `始まり ${m.bounds[i].toFixed(1)}秒`;
    d.querySelector(".chip").hidden = m.sure[i]; d.querySelector(".ct").textContent = s.en;
    d.querySelector('[data-a="play"]').addEventListener("click", () => playCut(i));
    d.querySelectorAll(".cutctl button").forEach(b => b.addEventListener("click", () => moveCut(i, b.dataset.a)));
    box.appendChild(d);
  });
}
async function playCut(i, sec){
  const m = matOf(editId); if (!m || session) return;
  if (repeating) stopRepeat();
  stopModel(); setAudioSession("playback"); unlockAudio(); const run = ++editRun; cutOn = true;
  try {
    const url = await matClip(m.id, i, 1); if (run !== editRun) return;
    playUrl(url, 1, () => { if (sec) setTimeout(() => { if (run === editRun) stopModel(); }, sec * 1000); }, () => run === editRun)
      .catch(() => editMsg("再生できませんでした。もう一度押してください。", true)).then(() => { if (run === editRun) stopCut(); });
    if (!sec && !m.sure[i]){ m.sure[i] = true; saveMat(m).catch(() => {}); renderMats(); }   // listened to: no longer needs checking
  } catch(e){ if (run === editRun) stopCut(); editMsg("再生できませんでした。もう一度押してください。", true); }
}
async function moveCut(i, how){
  const m = matOf(editId); if (!m) return;
  const now = m.bounds[i], lo = i ? m.bounds[i-1] + 0.3 : 0, hi = m.bounds[i+1] - 0.3;
  const to = how === "back" ? now - 0.1 : how === "fwd" ? now + 0.1
    : how === "prev" ? m.pauses.filter(p => p < now - 0.05).pop() : m.pauses.find(p => p > now + 0.05);
  if (to == null || to < lo || to > hi){ editMsg("これ以上は動かせません。となりの文の区切りを先に直してください。", true); return; }
  m.bounds[i] = +to.toFixed(3); m.sure[i] = true; m.edited = true; editMsg("");
  const row = $("matCuts").children[i];
  row.querySelector(".tm").textContent = `始まり ${m.bounds[i].toFixed(1)}秒`; row.querySelector(".chip").hidden = true;
  playCut(i, 2);
  try { await saveMat(m); renderMats(); } catch(e){ editMsg("保存できませんでした。", true); }
}

/* ---------- voices: Azure neural if configured, otherwise the device's natural voices ---------- */
const synth = window.speechSynthesis;
let deviceVoices = [];
const NATURAL = /\b(Samantha|Ava|Allison|Susan|Zoe|Nicky|Joelle|Noelle|Evan|Nathan|Tom|Aaron|Alex|Daniel|Kate|Serena|Arthur|Martha|Oliver|Karen|Lee|Catherine|Gordon|Moira|Tessa|Rishi|Fiona|Google|Aria|Jenny|Guy)\b/i;
const ROBOTIC = /\b(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Junior|Kathy|Organ|Ralph|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley|Victoria)\b/i;
function loadVoices(){
  const sel = $("voice"), keep = store.get("voice", "");
  sel.innerHTML = "";
  if (az()){
    AZ_VOICES.forEach(([id, name]) => { const o = document.createElement("option"); o.value = "az:" + id; o.textContent = name; sel.appendChild(o); });
    $("voiceHint").hidden = true;
  } else if (synth){
    const en = synth.getVoices().filter(v => /^en([-_]|$)/i.test(v.lang) && !ROBOTIC.test(v.name));
    deviceVoices = en.filter(v => NATURAL.test(v.name)); if (!deviceVoices.length) deviceVoices = en;
    deviceVoices.sort((a,b) => (/en[-_]US/i.test(a.lang)?0:1) - (/en[-_]US/i.test(b.lang)?0:1));
    deviceVoices.forEach(v => { const o = document.createElement("option"); o.value = "dev:" + v.name; o.textContent = `${v.name}（${v.lang}）`; sel.appendChild(o); });
    if (!deviceVoices.length) sel.innerHTML = "<option value=''>標準の英語音声</option>";
    $("voiceHint").hidden = false;
  }
  if (keep && sel.querySelector(`option[value="${CSS.escape(keep)}"]`)) sel.value = keep;
}
if (synth) synth.onvoiceschanged = loadVoices;
$("voice").addEventListener("change", e => store.set("voice", e.target.value));
$("rate").value = store.get("rate", 0.9);
const showRate = () => $("rateOut").textContent = Number($("rate").value).toFixed(2) + "×";
showRate();
$("rate").addEventListener("input", () => { showRate(); store.set("rate", Number($("rate").value)); });

/* Azure TTS clips, cached per voice/rate/text */
const clipCache = new Map();
const xml = s => String(s).replace(/[<>&'"]/g, c => ({"<":"&lt;",">":"&gt;","&":"&amp;","'":"&apos;",'"':"&quot;"}[c]));
async function azClip(text, voice, rate){
  const k = `${voice}|${rate}|${text}`;
  if (clipCache.has(k)) return clipCache.get(k);
  const c = az(); if (!c) throw new Error("nokey");
  const pct = Math.round((rate - 1) * 100);
  const ssml = `<speak version="1.0" xml:lang="en-US"><voice name="${voice}"><prosody rate="${pct >= 0 ? "+" : ""}${pct}%">${xml(text)}</prosody></voice></speak>`;
  const res = await fetch(`https://${c.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {"Ocp-Apim-Subscription-Key": c.key, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3"},
    body: ssml
  });
  if (!res.ok) throw new Error("tts " + res.status);
  const url = URL.createObjectURL(await res.blob());
  clipCache.set(k, url);
  return url;
}
const usingAzureVoice = () => !modelUrl && $("voice").value.startsWith("az:");
async function prepareModel(list = current.sentences){
  if (!usingMat() && !usingAzureVoice()) return;
  const v = $("voice").value.slice(3), r = Number($("rate").value);
  let done = 0;
  await Promise.all(list.map(async s => { await modelClip(current.sentences.indexOf(s), v, r); $("status").textContent = `準備 ${++done}/${list.length}`; }));
}

function speakDevice(text, onStart){
  return new Promise((res, rej) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US"; u.rate = Number($("rate").value);
    const v = deviceVoices.find(x => "dev:" + x.name === $("voice").value); if (v){ u.voice = v; u.lang = v.lang; }
    let started = false;
    u.onstart = () => { started = true; onStart && onStart(); };
    u.onend = () => started ? res() : rej(new Error("tts-device"));
    u.onerror = e => (e && e.error === "interrupted" || e && e.error === "canceled") ? res() : rej(new Error("tts-device"));
    synth.speak(u);
  });
}
/* Model playback goes through Web Audio. The AudioContext is created/resumed inside the tap,
   and once running it keeps playing even after the microphone starts (an <audio> element on
   iOS loses its permission when recording begins, which made takes stop after a few seconds). */
let actx = null, currentSrc = null;
const bufCache = new Map();
function unlockAudio(){
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!actx) actx = new AC();
    if (actx.state !== "running") actx.resume();
    const b = actx.createBuffer(1, 1, 22050), src = actx.createBufferSource();
    src.buffer = b; src.connect(actx.destination); src.start(0);
  } catch(e){}
  if (synth && $("voice").value.startsWith("dev:")){ try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; synth.speak(u); } catch(e){} }
}
async function getBuf(url){
  if (bufCache.has(url)) return bufCache.get(url);
  const ab = await (await fetch(url)).arrayBuffer();
  const buf = await new Promise((res, rej) => actx.decodeAudioData(ab, res, rej));
  bufCache.set(url, buf);
  return buf;
}
async function playUrl(url, rate, onStart, alive){
  if (!actx) unlockAudio();
  if (actx.state !== "running"){ try { await actx.resume(); } catch(e){} }
  if (actx.state !== "running") throw new Error("play");
  const buf = await getBuf(url);
  if (alive && !alive()) return;
  return playBuf(buf, rate, onStart);
}
function playBuf(buf, rate, onStart){
  return new Promise(res => {
    const src = actx.createBufferSource();
    src.buffer = buf; src.playbackRate.value = rate || 1;
    src.connect(actx.destination);
    src.onended = () => { if (currentSrc === src) currentSrc = null; res(); };
    currentSrc = src; src.start();
    onStart && onStart();
  });
}

/* clips cut from a recording end right after the voice, while Azure's carry silence, so the pause is made up here */
const betweenSents = () => usingMat() ? 0.65 : 0.3;
/* plays the model; onSentence(i) fires as each sentence actually starts */
let playToken = 0;
async function playModel(onSentence, from = 0, only = false){
  const token = ++playToken;
  if (modelUrl){ await playUrl(modelUrl, Number($("rate").value), () => onSentence && onSentence(0)); return; }
  const v = $("voice").value, r = Number($("rate").value);
  const last = only ? from : current.sentences.length - 1;
  for (let i = from; i <= last; i++){
    if (token !== playToken) return;
    const text = current.sentences[i].en, start = () => onSentence && onSentence(i);
    if (usingMat() || v.startsWith("az:")) await playUrl(await modelClip(i, v.slice(3), r), 0, start, () => token === playToken);
    else if (synth) await speakDevice(text, start);
    else throw new Error("tts");
    if (token !== playToken) return;
    await wait(betweenSents() * 1000);
  }
}
function stopModel(){
  playToken++;
  try { synth && synth.cancel(); } catch(e){}
  if (currentSrc){ try { currentSrc.stop(); } catch(e){} currentSrc = null; }
}

let previewing = false;
$("previewBtn").addEventListener("click", async () => {
  if (session) return;
  if (!previewing) unlockAudio();
  if (previewing){ stopModel(); return; }
  previewing = true; $("previewBtn").textContent = "■ 止める";
  try { await prepareModel(); await playModel(mark); }
  catch(e){ $("status").textContent = "再生できません"; azError(e); }
  previewing = false; mark(-1); $("previewBtn").textContent = "お手本だけ聞く"; $("status").textContent = "待機中";
});

/* ---------- recording (own voice only) ---------- */
let session = null, micStream = null, wakeLock = null;
const takes = [];
let overlaid = null;                                   // {a}: the recording now playing together with the model
function pickMime(){
  if (!window.MediaRecorder) return null;
  for (const t of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/aac"])
    if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) return t;
  return "";
}
/* turn the mic fully off after each take so iOS's orange recording indicator goes away */
function releaseMic(){
  if (micStream){ micStream.getTracks().forEach(t => { try { t.stop(); } catch(e){} }); micStream = null; }
}
document.addEventListener("visibilitychange", () => { if (document.hidden && !session) releaseMic(); });
window.addEventListener("pagehide", () => releaseMic());
/* raw = the voice as it is: noise reduction and auto volume shave off weak vowels and final consonants,
   which are exactly what shadowing is judged on. Needs earphones, or the model leaks into the take. */
let micKind = "";
/* phone = the iPhone's own microphone even with earphones connected. Bluetooth earphones drop to a call-quality
   connection while their microphone is in use, which makes the recording muffled. Microphones can be told apart only
   after one has been opened, so the first take opens twice; if the iPhone's cannot be opened, whichever iOS picks is used. */
async function getMic(raw = false, phone = false){
  const kind = `${raw}|${phone}`, md = navigator.mediaDevices, clean = !raw;
  if (micStream && micKind === kind && micStream.getAudioTracks().some(t => t.readyState === "live")) return micStream;
  releaseMic(); micKind = kind;
  const open = id => md.getUserMedia({audio: Object.assign({echoCancellation:clean, noiseSuppression:clean, autoGainControl:clean}, id ? {deviceId:{exact:id}} : {})});
  const phoneId = async () => {
    try {
      const l = (await md.enumerateDevices()).filter(d => d.kind === "audioinput"), own = l.find(d => d.deviceId && /iPhone|iPad|内蔵|built-?in/i.test(d.label));
      return l.length > 1 && own ? own.deviceId : "";
    } catch(e){ return ""; }
  };
  let id = phone ? await phoneId() : "";
  if (!id){
    micStream = await open();
    if (!phone || !(id = await phoneId())) return micStream;
    releaseMic();
  }
  try { micStream = await open(id); } catch(e){ micStream = await open(); }
  return micStream;
}
$("noPhones").checked = store.get("noPhones", false);
$("micPick").value = store.get("micPick", "phone");
const syncMicPick = () => { $("micField").hidden = $("noPhones").checked; };
syncMicPick();
$("noPhones").addEventListener("change", e => { store.set("noPhones", e.target.checked); syncMicPick(); });
$("micPick").addEventListener("change", e => store.set("micPick", e.target.value));

async function startSession(){
  if (session) return;
  stopModel(); previewing = false; recDone();
  $("recBtn").disabled = true;
  try { $("status").textContent = "準備中"; await prepareModel(); }
  catch(e){ $("recBtn").disabled = false; $("status").textContent = "待機中"; azError(e); return; }
  let stream;
  const phoneMic = !$("noPhones").checked && $("micPick").value === "phone";
  try { stream = await getMic(!$("noPhones").checked, phoneMic); }
  catch(e){ $("recBtn").disabled = false; $("status").textContent = "マイク不可"; toast("マイクを使えませんでした。iPhoneの 設定 → Safari → マイク を「許可」にして、もう一度試してください。"); return; }
  if (actx && actx.state !== "running"){ try { await actx.resume(); } catch(e){} }
  const mime = pickMime();
  if (mime === null){ $("recBtn").disabled = false; toast("このブラウザは録音に対応していません。"); return; }

  const s = {chunks: [], starts: [], stopping: false, script: JSON.parse(JSON.stringify(current)), rate: Number($("rate").value), file: !!modelUrl, modelUrl, voice: $("voice").value,
    phoneMic, mic: (stream.getAudioTracks()[0] || {}).label || ""};
  session = s; $("recBtn").disabled = false; setRecUI(true);
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch(e){}
  s.rec = mime ? new MediaRecorder(stream, {mimeType: mime}) : new MediaRecorder(stream);
  s.rec.ondataavailable = e => { if (e.data && e.data.size) s.chunks.push(e.data); };
  s.rec.start(250); s.t0 = performance.now();
  $("status").textContent = "録音中";
  await wait(600);
  try {
    await playModel(i => { s.starts[i] = (performance.now() - s.t0) / 1000; mark(i); $("status").textContent = `${i+1}/${current.sentences.length}文`; });
  } catch(e){
    if (session === s){ await finishSession(); alertInline(String(e && e.message) === "tts-device"
      ? "iPhoneの読み上げ音声は録音中に鳴らせないことがあります。設定タブでAzureのキーを入れて、Azureの声で試してください。"
      : "お手本を再生できませんでした。イヤホンの接続と音量を確認して、もう一度赤いボタンを押してください。"); }
    return;
  }
  if (session !== s) return;
  $("status").textContent = "まとめ中";
  await wait(1500);
  if (session === s) finishSession();
}
async function finishSession(){
  const s = session; if (!s || s.stopping) return;
  s.stopping = true; stopModel(); mark(-1);
  s.end = (performance.now() - s.t0) / 1000;
  if (s.rec && s.rec.state !== "inactive") await new Promise(res => { s.rec.onstop = res; try { s.rec.stop(); } catch(e){ res(); } });
  try { wakeLock && wakeLock.release(); } catch(e){} wakeLock = null;
  releaseMic(); setAudioSession("auto");
  session = null; setRecUI(false);
  if (!s.chunks.length){ toast("録音できませんでした。マイクの許可を確認してください。"); return; }
  if (s.starts.length === s.script.sentences.length) practised(s.script);       // recorded to the last sentence
  const blob = new Blob(s.chunks, {type: s.chunks[0].type || "audio/mp4"});
  const heard = await listenable(blob), url = URL.createObjectURL(heard.blob), sec = heard.sec || s.end;
  takes.unshift({id: Date.now(), blob, url, starts: s.starts, end: s.end, script: s.script, rate: s.rate, file: s.file, modelUrl: s.modelUrl, voice: s.voice, mic: s.mic, phoneMic: s.phoneMic, top: heard.top, sec,
    when: new Date().toLocaleTimeString("ja-JP", {hour:"2-digit", minute:"2-digit"})});
  while (takes.length > 5){ const t = takes.pop(); URL.revokeObjectURL(t.url); }
  renderTakes();
  recDone(sec);
}
/* After a recording the page stays where it is; the bar at the bottom says so and offers the way to the recordings. No argument = hide it. */
function recDone(sec){
  const on = typeof sec === "number";
  if (on) $("recDoneText").textContent = `録音できました（${clock(sec)}）`;
  $("recDone").hidden = !on; document.querySelector(".wrap").classList.toggle("done", on);
}
$("recDoneGo").addEventListener("click", () => {
  recDone();
  if ($("p-practice").hidden) showTab("practice");
  if (mode !== "record") setMode("record");
  $("takesCard").scrollIntoView({behavior:"smooth", block:"start"});
});
function setRecUI(on){
  $("recBtn").classList.toggle("on", on);
  $("recLabel").textContent = on ? "停止" : "シャドーイング開始";
  if (!on) $("status").textContent = "待機中";
  ["previewBtn","ownBtn"].forEach(id => $(id).disabled = on);
  $("script").classList.toggle("busy", on);
}
$("recBtn").addEventListener("click", () => {
  stopOne(); stopCut(); hushTakes();
  if (mode === "repeat"){ if (repeating) stopRepeat(); else { unlockRepeatAudio(); unlockAudio(); startRepeat(); } return; }
  if (session) finishSession(); else { setAudioSession("play-and-record"); unlockAudio(); startSession(); }
});

/* ---------- 練習（リピート）mode: loops the model until stopped, no microphone ---------- */
let mode = store.get("mode", "repeat"), repeating = false, repIdx = 0, repLoops = 0;
let repOnly = false;                                   // started from a sentence's own リピート button
const oneScope = () => repOnly || $("repScope").value === "one";
function setMode(m){
  if (session || repeating) return;
  mode = m; store.set("mode", m);
  if (m !== "record"){ recDone(); hushTakes(); }
  document.querySelectorAll("#modeSeg button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.m === m)));
  $("repeatOpts").hidden = m !== "repeat";
  $("recOpts").hidden = m === "repeat";
  $("script").classList.toggle("repeat-mode", m === "repeat");
  $("modeNote").textContent = m === "repeat"
    ? "止めるまでお手本をくり返します。録音はしません。文の下のボタンで、その文だけを1回再生・リピートできます。"
    : "イヤホンをつけて赤いボタンを押すと、お手本に合わせて録音します。良い録音は「提出して添削」へ。";
  $("takesCard").hidden = m !== "record" || !takes.length;
  $("recBtn").classList.toggle("play", m === "repeat");
  $("recLabel").textContent = m === "repeat" ? "リピート開始" : "シャドーイング開始";
}
document.querySelectorAll("#modeSeg button").forEach(b => b.addEventListener("click", () => setMode(b.dataset.m)));
$("repScope").value = store.get("repScope", "all");
$("repGap").value = String(store.get("repGap", 1500));
$("repScope").addEventListener("change", e => { store.set("repScope", e.target.value); repOnly = false; if (repeating) restartRepeat(); });
$("repGap").addEventListener("change", e => { store.set("repGap", Number(e.target.value)); if (repeating) restartRepeat(); });
let rateTimer = null;
$("rate").addEventListener("change", () => { if (repeating){ clearTimeout(rateTimer); rateTimer = setTimeout(restartRepeat, 300); } });
$("voice").addEventListener("change", () => { if (repeating) restartRepeat(); });

function selectSent(i){
  repIdx = i;
  document.querySelectorAll(".sent").forEach((el, k) => el.classList.toggle("sel", k === i));
}
/* 1文ごとのボタン: 再生 = once, リピート = loop only this sentence. Tapping the lit button stops it. */
let oneIdx = -1, oneRun = 0;
function syncSentBtns(){
  document.querySelectorAll("#script .sent").forEach((el, k) => {
    const set = (sel, on, off, label) => {
      const b = el.querySelector(sel);
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
      b.textContent = on ? "■ 止める" : off; b.setAttribute("aria-label", `${k + 1}文目を${on ? "止める" : label}`);
    };
    set(".s-play", oneIdx === k, "▶\uFE0E 再生", "1回再生");
    set(".s-loop", repeating && repOnly && repIdx === k, "↻ リピート", "リピート再生");
  });
}
function stopOne(){
  if (oneIdx < 0) return;
  oneRun++; oneIdx = -1; stopModel(); mark(-1); setAudioSession("auto");
  $("status").textContent = "待機中"; syncSentBtns();
}
async function playOne(i){
  if (session || $("recBtn").disabled) return;
  const same = oneIdx === i;
  stopOne(); if (same) return;
  if (repeating) stopRepeat(); else stopModel();
  setAudioSession("playback"); unlockAudio();
  const run = ++oneRun; oneIdx = i;
  if (mode === "repeat") selectSent(i);
  $("status").textContent = "準備中"; syncSentBtns();
  try { await playModel(k => { if (run === oneRun){ mark(k); $("status").textContent = "再生中"; } }, i, true); }
  catch(e){
    if (run !== oneRun) return;
    stopOne(); alertInline("お手本を再生できませんでした。音量を確認して、もう一度押してください。"); azError(e); return;
  }
  if (run === oneRun) stopOne();
}
function loopOne(i){
  if (session || mode !== "repeat") return;
  stopOne();
  if (repeating && repOnly && repIdx === i){ stopRepeat(); return; }
  selectSent(i); repOnly = true;
  if (repeating) restartRepeat(); else { unlockRepeatAudio(); unlockAudio(); startRepeat(); }
}
function onSentenceTap(i){
  if (mode !== "repeat") return;
  selectSent(i);
  if (!repeating) return;
  if (repOffsets && repAudio.src && !repAudio.paused && !oneScope()){
    const o = repOffsets.find(x => x.i === i); if (o){ repPl.jump(o.t); return; }
  }
  restartRepeat();
}
let repRun = 0, repFrom = 0;
/* a day of practice = the whole text once, or one sentence ten times; dated by when it was started, so a loop left on overnight is one day */
const countLoop = () => { repLoops++; if (!oneScope() || repLoops === 10) practised(current, repFrom); };
/* Background playback: with an Azure voice (or an audio file) the whole loop is rendered into one
   WAV and played by a looping <audio> element, which iOS keeps playing with the screen locked or
   the app in the background, with lock-screen controls via Media Session. The device's built-in
   voice can't be rendered to a file, so it falls back to the in-app loop (foreground only). */
const repAudio = new Audio();
repAudio.setAttribute("playsinline", "");
let repUrl = null, repOffsets = null, repLastT = 0, repSkip = 0, SIL16 = null;     // repSkip: seconds jumped over by hand in this loop
/* Safari's Audio Session API: "auto" starts out as ambient, which iOS silences when the screen locks.
   "playback" behaves like a music app and keeps going in the background. */
function setAudioSession(type){ try { if ("audioSession" in navigator) navigator.audioSession.type = type; } catch(e){} }
function unlockRepeatAudio(){
  setAudioSession("playback");
  try {
    if (!SIL16) SIL16 = URL.createObjectURL(wav(new Float32Array(1600)));
    repAudio.src = SIL16; repAudio.loop = false; repAudio.play().catch(() => {});
  } catch(e){}
}
async function buildLoop(){
  const gap = (Number($("repGap").value) || 1500) / 1000;
  if (modelUrl) return {url: modelUrl, offsets: null, rate: Number($("rate").value), own: false};
  const v = $("voice").value.slice(3), r = Number($("rate").value);
  const one = oneScope();
  const idx = one ? [repIdx] : current.sentences.map((_, i) => i);
  const bufs = [];
  for (const i of idx) bufs.push(await getBuf(await modelClip(i, v, r)));
  const sr = bufs[0].sampleRate, between = Math.round(betweenSents() * sr), tail = Math.round(gap * sr);
  const total = bufs.reduce((n, b, k) => n + b.length + (k < bufs.length - 1 ? between : tail), 0);
  const out = new Float32Array(total), offsets = [];
  let pos = 0;
  bufs.forEach((b, k) => {
    offsets.push({i: idx[k], t: pos / sr});
    out.set(b.getChannelData(0), pos); pos += b.length + (k < bufs.length - 1 ? between : tail);
  });
  return {url: URL.createObjectURL(wav(out, sr)), offsets, rate: 1, own: true};
}
function setMediaSession(){
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({title: current.title, artist: "Shadowing リピート",
      artwork: [{src: "icon-512.png", sizes: "512x512", type: "image/png"}]});
    navigator.mediaSession.setActionHandler("play", () => repAudio.play().catch(() => {}));
    navigator.mediaSession.setActionHandler("pause", () => repAudio.pause());
    navigator.mediaSession.setActionHandler("stop", () => stopRepeat());
    const seekBy = d => { if (!repOffsets) return; const t = repAudio.currentTime; let k = repOffsets.findIndex((o, n) => t < (repOffsets[n+1] ? repOffsets[n+1].t : Infinity)); k = Math.max(0, Math.min(repOffsets.length - 1, k + d)); repPl.jump(repOffsets[k].t); };
    navigator.mediaSession.setActionHandler("previoustrack", () => seekBy(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => seekBy(1));
  } catch(e){}
}
/* A loop is over when the place falls back to the start. Going back by hand is not that, and a loop mostly skipped over is no practice. */
function repMoved(to){ repSkip += to - repAudio.currentTime; repLastT = to; }
function repPlayer(on){ $("repPlayer").hidden = !on; document.querySelector(".wrap").classList.toggle("rep", on); if (on) repPl.show(); }
repAudio.addEventListener("timeupdate", () => {
  if (!repeating || repAudio.src === SIL16 || repAudio.seeking) return;
  const t = repAudio.currentTime;
  if (t + 0.5 < repLastT){ if (repSkip <= repAudio.duration / 2) countLoop(); repSkip = 0; }
  repLastT = t;
  if (!repAudio.paused) $("status").textContent = `${repLoops + 1}回目`;
  if (repOffsets && !document.hidden){
    let cur = repOffsets[0].i;
    for (const o of repOffsets) if (t >= o.t) cur = o.i;
    mark(cur);
  }
});
repAudio.addEventListener("pause", () => { if (repeating && repAudio.src !== SIL16) $("status").textContent = "一時停止"; });

async function startRepeat(){
  const run = ++repRun;
  repeating = true; repLoops = 0; repLastT = 0; repSkip = 0; repFrom = Date.now();
  $("recBtn").classList.add("on"); $("recLabel").textContent = "停止";
  $("ownBtn").disabled = true; syncSentBtns();
  try { $("status").textContent = "準備中"; await prepareModel(oneScope() ? [current.sentences[repIdx]] : undefined); }
  catch(e){ if (run === repRun) stopRepeat(); azError(e); return; }

  if (usingMat() || usingAzureVoice() || modelUrl){
    try {
      const L = await buildLoop();
      if (run !== repRun) return;
      if (repUrl && repUrl !== modelUrl) URL.revokeObjectURL(repUrl);
      repUrl = L.own ? L.url : null; repOffsets = L.offsets;
      repAudio.src = L.url; repAudio.loop = true; repAudio.playbackRate = L.rate; repAudio.preservesPitch = true;
      if (repOffsets && !oneScope() && repIdx > 0){
        const o = repOffsets.find(x => x.i === repIdx); if (o) repAudio.currentTime = o.t;
      }
      await repAudio.play();
      if (run === repRun) repPlayer(true);
      if (actx && actx.state === "running"){ try { await actx.suspend(); } catch(e){} }
      setMediaSession();
      if ("mediaSession" in navigator) try { navigator.mediaSession.playbackState = "playing"; } catch(e){}
      $("modeNote").textContent = "画面を消しても・ほかのアプリに切り替えても再生が続きます。ロック画面から一時停止できます。";
      return;
    } catch(e){
      if (run !== repRun) return;
      azError(e);                                  // fall through to the in-app loop
    }
    repPlayer(false);
  } else {
    repPlayer(false);                              // the built-in voice is no file: nothing to move about in
    $("modeNote").textContent = "iPhone内蔵の声はアプリを開いている間だけ再生できます。画面を消しても続けたいときは、設定でAzureの声にしてください。";
  }

  let from = repIdx;
  while (repeating && run === repRun){
    const one = oneScope() && !modelUrl;
    $("status").textContent = `${repLoops + 1}回目`;
    try { await playModel(mark, one ? repIdx : from, one); }
    catch(e){ if (run === repRun){ stopRepeat(); alertInline("お手本を再生できませんでした。音量を確認して、もう一度押してください。"); } return; }
    if (!repeating || run !== repRun) return;
    mark(one ? repIdx : -1);
    countLoop(); from = 0;
    await wait(Number($("repGap").value) || 1500);
  }
}
function restartRepeat(){ stopModel(); try { repAudio.pause(); } catch(e){} startRepeat(); }
function stopRepeat(){
  repRun++; repeating = false; repOnly = false; stopModel(); mark(-1); syncSentBtns();
  setAudioSession("auto"); repPlayer(false);
  try { repAudio.pause(); } catch(e){}
  if ("mediaSession" in navigator) try { navigator.mediaSession.playbackState = "none"; } catch(e){}
  $("recBtn").classList.remove("on"); $("recLabel").textContent = "リピート開始";
  $("ownBtn").disabled = false;
  $("status").textContent = repLoops ? `${repLoops}回 再生` : "待機中";
}
function toast(msg){ $("status").textContent = "エラー"; alertInline(msg); }
function alertInline(msg){
  let n = $("inlineMsg");
  if (!n){ n = document.createElement("div"); n.id = "inlineMsg"; n.className = "card err"; $("p-practice").prepend(n); }
  n.textContent = msg; n.hidden = false; showTab("practice");
  setTimeout(() => { n.hidden = true; }, 8000);
}
function azError(e){
  const m = String(e && e.message || e);
  if (m === "nokey") return;
  if (/^mat/.test(m)){ alertInline("教材の音声を読み込めませんでした。教材タブで音声を取り込み直してください。"); return; }
  if (/401|403/.test(m)) alertInline("Azureのキーかリージョンが違うようです。設定タブで確認してください。");
  else if (/tts|Failed to fetch|Load failed|NetworkError/.test(m)) alertInline("Azureに接続できませんでした。通信状況と、設定タブのキー・リージョンを確認してください。");
}

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
function endOverlay(){ if (overlaid){ overlaid = null; stopModel(); mark(-1); } }
/* Silence the recordings, except the one given. */
function hushTakes(keep){
  document.querySelectorAll("#takes audio").forEach(a => { if (a !== keep) a.pause(); });
  if (overlaid && overlaid.a !== keep) endOverlay();
}
const KEYS = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5v17L21 12z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h5v16H5zM14 4h5v16h-5z" fill="currentColor"/></svg>',
  skip: n => `<svg viewBox="0 0 40 40" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"${n > 0 ? ' transform="matrix(-1 0 0 1 40 0)"' : ""}><path d="M13 7.7A15 15 0 1 1 6 16.5"/><path d="M15.6 2.4L12.4 8L18 11"/></g><text x="20" y="27.5" text-anchor="middle" font-size="15" font-weight="800" fill="currentColor">${Math.abs(n)}</text></svg>`
};
/* Player for a recording or for the repeating model: a bar to drag, and buttons that jump 3 or 5 seconds without stopping the sound.
   The bar takes the finger itself, because Safari's own slider only moves when its knob is hit.
   o: name, sec (length if the file does not say), moved(to) before a jump by hand, pressed() before play/stop, slim = for the bottom bar */
function player(a, o){
  const el = document.createElement("div"); el.className = o.slim ? "pl slim" : "pl";
  const skip = n => `<button data-s="${n}" aria-label="${Math.abs(n)}秒${n < 0 ? "戻る" : "進む"}">${KEYS.skip(n)}</button>`;
  el.innerHTML = `<div class="line"><div class="bar"><input type="range" min="0" step="0.1" value="0"></div><div class="tm"><span></span><span></span></div></div>
    <div class="bt">${skip(-5)}${skip(-3)}<button class="go"></button>${skip(3)}${skip(5)}</div>`;
  const bar = el.querySelector(".bar"), knob = el.querySelector("input"), go = el.querySelector(".go"), [pos, all] = el.querySelectorAll(".tm span");
  const len = () => isFinite(a.duration) && a.duration > 0 ? a.duration : o.sec || 0;
  let drag = null, grip = 0, want = null;              // want: a place asked for before the browser has opened the file
  const now = () => drag != null ? drag : want != null ? want : a.currentTime;
  const show = () => {
    const n = len(), s = Math.min(now(), n);
    knob.max = n; knob.value = s; knob.style.setProperty("--p", n ? s / n : 0); knob.setAttribute("aria-valuetext", clock(s));
    pos.textContent = clock(s); all.textContent = clock(n);
    const on = !a.paused; if (go.dataset.on !== String(on)){ go.dataset.on = on; go.innerHTML = on ? KEYS.pause : KEYS.play; go.setAttribute("aria-label", on ? "止める" : "再生"); }
  };
  const inside = s => Math.max(0, Math.min(len() - (a.loop ? 0.05 : 0), s));
  const seek = s => { s = inside(s); if (a.readyState) a.currentTime = s; else want = s; show(); };
  const jump = s => { if (o.moved) o.moved(inside(s)); seek(s); };
  knob.setAttribute("aria-label", `${o.name}の再生位置`);
  a.addEventListener("loadedmetadata", () => { if (want != null){ a.currentTime = want; want = null; } show(); });
  ["timeupdate", "play", "pause", "ended", "seeked", "durationchange"].forEach(e => a.addEventListener(e, show));
  go.addEventListener("click", () => { if (o.pressed) o.pressed(); if (a.paused) a.play().catch(() => {}); else a.pause(); });
  el.querySelectorAll("[data-s]").forEach(b => b.addEventListener("click", () => jump(now() + Number(b.dataset.s))));
  knob.addEventListener("input", () => jump(Number(knob.value)));                                // keyboard and VoiceOver
  const under = e => { const b = bar.getBoundingClientRect(); return len() * Math.max(0, Math.min(1, (e.clientX - grip - b.left - 12) / (b.width - 24))); };
  bar.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button) return;
    const b = bar.getBoundingClientRect(), off = e.clientX - (b.left + 12 + (b.width - 24) * (now() / len() || 0));
    grip = Math.abs(off) < 22 ? off : 0;               // taking hold of the knob does not move it
    drag = under(e); try { bar.setPointerCapture(e.pointerId); } catch(_){} show();
  });
  bar.addEventListener("pointermove", e => { if (drag != null && e.isPrimary){ drag = under(e); show(); } });
  bar.addEventListener("pointerup", e => { if (drag != null && e.isPrimary){ const s = drag; drag = null; jump(s); } });
  bar.addEventListener("pointercancel", () => { drag = null; show(); });                       // it was a scroll
  show();
  return {el, a, seek, jump, show};
}
function takePlayer(t, name){
  const a = document.createElement("audio"); a.setAttribute("playsinline", ""); a.preload = "metadata";
  const p = player(a, {name, sec: t.sec, moved: endOverlay, pressed: endOverlay});              // moved by hand: the model can no longer be in step
  a.addEventListener("play", () => hushTakes(a));
  p.el.prepend(a); a.src = t.url;
  return p;
}
/* The repeating model has the same player in the bottom bar, while there is a sound file to move about in. */
const repPl = player(repAudio, {name: "お手本", slim: true, moved: repMoved});
$("repPlayer").append(repPl.el);
function renderTakes(){
  $("takesCard").hidden = !takes.length || mode !== "record";
  const box = $("takes"); box.innerHTML = "";
  takes.forEach((t, k) => {
    const d = document.createElement("div"); d.className = "take";
    d.innerHTML = `<div class="hd"><b></b><span class="sub"></span></div>
      <div class="row"><button class="btn small" data-a="submit">提出して添削</button><button class="btn ghost small" data-a="overlay">お手本と重ねて聞く</button></div>`;
    const name = `録音 ${takes.length - k}`, pl = takePlayer(t, name);
    d.querySelector("b").textContent = name; d.querySelector(".hd").after(pl.el);
    d.querySelector(".sub").textContent = `${t.when}・${t.script.title}・${t.rate.toFixed(2)}×`;
    const muffled = t.top != null && t.top < 10;                   // call-quality Bluetooth ends at 4 or 8 kHz
    const q = document.createElement("div"); q.className = muffled && t.phoneMic ? "err" : "sub";
    q.textContent = [t.mic ? `マイク：${t.mic}` : "", t.top == null ? "" : `音質：${muffled ? "こもり気味" : "良い"}（約${t.top}kHzまで）`].filter(Boolean).join("・") +
      (muffled && t.phoneMic ? "。イヤホンのマイクで録れた可能性があります。" : "");
    if (q.textContent) d.querySelector(".hd").after(q);
    d.querySelector('[data-a="submit"]').addEventListener("click", () => submit(t));
    d.querySelector('[data-a="overlay"]').addEventListener("click", async () => {
      if (session) return;
      const a = pl.a; stopOne(); hushTakes(); stopModel(); unlockAudio();
      const run = overlaid = {a}, token = playToken;
      pl.seek(0); a.play().catch(() => {});                 // own voice starts now (the take began 0.6 s before the model)
      await wait(600);
      if (overlaid === run && token === playToken) await playModel(mark).catch(() => {});
      if (overlaid === run){ overlaid = null; mark(-1); }
    });
    box.appendChild(d);
  });
}

/* ---------- submission: audio → 16 kHz WAV per sentence → Azure pronunciation assessment ---------- */
async function decode16k(blob){
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = actx || new AC();
  const buf = await new Promise((res, rej) => { blob.arrayBuffer().then(ab => ctx.decodeAudioData(ab, res, rej)).catch(rej); });
  if (ctx !== actx){ try { ctx.close(); } catch(e){} }
  const len = Math.ceil(buf.duration * 16000);
  const off = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, len, 16000);
  const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
  const out = await off.startRendering();
  return out.getChannelData(0);
}
/* With echo cancellation off, iOS Safari records stereo with the voice on the left only. For listening back,
   keep the channel that has the voice, as mono, so it plays in both ears, and bring a quiet voice up. Scoring still uses
   the original blob. Decoded at 48 kHz, because the live context may be running at the earphones' lower rate.
   top = the highest frequency (kHz) in the recording, or null if unknown. */
async function listenable(blob){
  try {
    const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 48000);
    const buf = await new Promise((res, rej) => { blob.arrayBuffer().then(ab => { const p = ctx.decodeAudioData(ab, res, rej); if (p && p.catch) p.catch(rej); }).catch(rej); });
    const level = d => { let e = 0; for (let i = 0; i < d.length; i++) e += d[i] * d[i]; return e; };
    let x = buf.getChannelData(0);
    if (buf.numberOfChannels > 1 && level(buf.getChannelData(1)) > level(x)) x = buf.getChannelData(1);
    let loud = x; try { loud = normalizeLevel(x); } catch(e){}      // nothing but silence: leave it
    let top = null; try { top = Material.voiceTop(x, buf.sampleRate); } catch(e){}
    return {blob: wav(loud, buf.sampleRate), top, sec: buf.duration};         // always a WAV: a file straight from the recorder may not know its own length, and then cannot be dragged
  } catch(e){ return {blob, top: null}; }                                      // the recording itself matters more than how it plays
}
function wav(samples, sr = 16000){
  const b = new ArrayBuffer(44 + samples.length * 2), v = new DataView(b);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0,"RIFF"); v.setUint32(4, 36 + samples.length * 2, true); w(8,"WAVE"); w(12,"fmt ");
  v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,1,true); v.setUint32(24,sr,true);
  v.setUint32(28,sr * 2,true); v.setUint16(32,2,true); v.setUint16(34,16,true); w(36,"data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++){ const x = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i*2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
  return new Blob([b], {type: "audio/wav"});
}
/* bring a quiet raw recording up to a normal level (the whole take by the same amount, so word-to-word loudness is kept) */
function normalizeLevel(pcm){
  const bins = new Uint32Array(1001);
  for (let i = 0; i < pcm.length; i++) bins[Math.min(1000, Math.round(Math.abs(pcm[i]) * 1000))]++;
  let left = pcm.length * 0.001, p = 1000;
  while (p > 0 && (left -= bins[p]) > 0) p--;
  const top = p / 1000;
  if (top < 0.002) throw new Error("quiet");
  const gain = Math.min(20, 0.5 / top);
  if (gain <= 1) return pcm;
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] * gain;
  return out;
}
let assessLevel = 0;
const b64 = s => btoa(unescape(encodeURIComponent(s)));
async function assess(wavBlob, refText){
  const c = az();
  const call = async params => fetch(`https://${c.region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed`, {
    method: "POST",
    headers: {"Ocp-Apim-Subscription-Key": c.key, "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000", "Accept": "application/json",
      "Pronunciation-Assessment": b64(JSON.stringify(params))},
    body: wavBlob
  });
  const base = {ReferenceText: refText, GradingSystem: "HundredMark", Granularity: "Phoneme", Dimension: "Comprehensive", EnableMiscue: "True"};
  const full = {EnableProsodyAssessment: "True", PhonemeAlphabet: "IPA"};
  const levels = [Object.assign({NBestPhonemeCount: 5}, full, base), Object.assign({}, full, base), base];
  let res, busyTries = 0;
  for (;;){                                                       // if a region rejects an option (400), step down and remember
    res = await call(levels[assessLevel]);
    if (res.status === 429 && busyTries++ < 3){ await wait(4000 * busyTries); continue; }   // free tier: too many requests in a row
    if (res.status !== 400 || assessLevel === levels.length - 1) break;
    assessLevel++;
  }
  if (!res.ok) throw new Error("stt " + res.status);
  return Coach.parseAzure(await res.json());
}

/* The model voice, measured by the same Azure assessment as the learner. Each sentence is measured once
   per voice and speed, then kept on the device, so the free quota is hardly touched. */
async function modelRef(take, text, i){
  const store_ = store.get("modelref", {});
  const keep = (key, ref) => {
    store_[key] = ref;
    const keys = Object.keys(store_);
    keys.slice(0, Math.max(0, keys.length - 100)).forEach(k => delete store_[k]);   // newest 100 sentences
    store.set("modelref", store_);
  };
  // pitch is worked out here on the phone, so models measured before it existed get it without another Azure assessment
  const withPitch = async (key, clip) => {
    const ref = store_[key];
    if (!ref.pitched) try { Material.addPitch(await decode16k(await (await fetch(await clip())).blob()), ref.words, 16000); ref.pitched = 1; keep(key, ref); } catch(e){}
    return ref;
  };
  try {
    if (take.file){
      if (!take.modelUrl) return null;
      const pcm = await decode16k(await (await fetch(take.modelUrl)).blob());
      if (pcm.length > 16000 * 30) return null;
      const res = await assess(wav(pcm), text);
      return res.ok ? Coach.compactRef({words: Material.addPitch(pcm, Coach.addLevels(pcm, res.words), 16000)}, 1 / take.rate) : null;
    }
    if (take.script.mat){                                          // measured once as recorded; the speed only scales the times
      await matsReady;
      const m = matOf(take.script.mat); if (!m || !m.bounds) return null;
      const key = `1|${m.id}|${m.bounds[i]}-${m.bounds[i+1]}|${text}`;
      if (!store_[key]){
        const pcm = await decode16k(await (await fetch(await matClip(m.id, i, 1))).blob());
        if (pcm.length > 16000 * 30) return null;
        const res = await assess(wav(pcm), text);
        if (!res.ok) return null;
        keep(key, Coach.compactRef({words: Coach.addLevels(pcm, res.words)}));
      }
      const ref = await withPitch(key, () => matClip(m.id, i, 1));
      return {words: ref.words.map(w => Object.assign({}, w, {off: w.off / take.rate, dur: w.dur / take.rate}))};
    }
    const voice = take.voice && take.voice.startsWith("az:") ? take.voice.slice(3) : AZ_VOICES[0][0];
    const key = `1|${voice}|${take.rate}|${text}`;
    if (store_[key]) return await withPitch(key, () => azClip(text, voice, take.rate));
    const pcm = await decode16k(await (await fetch(await azClip(text, voice, take.rate))).blob());
    const res = await assess(wav(pcm), text);
    if (!res.ok) return null;
    keep(key, Coach.compactRef({words: Coach.addLevels(pcm, res.words)}));
    return await withPitch(key, () => azClip(text, voice, take.rate));
  } catch(e){ return null; }                                      // fall back to the fixed limits; the take is still judged
}

async function submit(take){
  if (!az()){ showTab("settings"); $("azMsg").textContent = "添削にはAzureのキーが必要です。先に設定してください。"; $("azMsg").className = "err"; return; }
  if (busy) return; busy = true;
  showTab("report"); $("reportCard").hidden = true; $("progressCard").hidden = false;
  const prog = (p, t) => { $("progFill").style.width = Math.round(p * 100) + "%"; $("progText").textContent = t; };
  try {
    prog(0.05, "録音を読み込み中…");
    const pcm = normalizeLevel(await decode16k(take.blob));
    const dur = pcm.length / 16000, sents = take.script.sentences;
    let segs;
    if (!take.file && take.starts.length === sents.length && take.starts.every(x => typeof x === "number")){
      const cuts = Material.splitTake(pcm, 16000, take.starts);
      segs = sents.map((s, i) => ({text: s.en, ja: s.ja, a: cuts[i].a, b: Math.min(cuts[i].b, cuts[i].a + 29.5), shift: cuts[i].a - take.starts[i]}));
    } else {
      if (dur > 30) throw new Error("long");
      segs = [{text: sents.map(s => s.en).join(" "), ja: "", a: 0, b: dur}];
    }
    const out = [];
    for (let i = 0; i < segs.length; i++){
      const g = segs[i];
      prog(0.1 + 0.85 * i / segs.length, `${i+1}/${segs.length}文目を評価中…`);
      const clip = pcm.subarray(Math.floor(g.a * 16000), Math.floor(g.b * 16000));
      const res = await assess(wav(clip), g.text);
      Coach.addLevels(clip, res.words); Material.addPitch(clip, res.words, 16000);
      prog(0.1 + 0.85 * (i + 0.5) / segs.length, `${i+1}/${segs.length}文目をお手本と比較中…`);
      const j = Coach.judgeSentence(g.text, res, take.rate, await modelRef(take, g.text, i));
      out.push({en: g.text, ja: g.ja, a: g.a, b: g.b, scores: res.scores, heard: res.display, byModel: j.byModel, tempo: j.tempo, lags: j.lags, shift: g.shift, pitch: j.pitch, mt: j.mt, ut: j.ut,
        tok: j.map.map(w => w ? {acc: w.acc, err: w.err} : {acc: null, err: "Omission"}),
        findings: j.findings.map(f => ({type: f.type, i: f.i, j: f.j, status: f.status, label: f.label, msg: f.msg, tip: f.tip, ph: f.ph, like: f.like, stop: f.stop, gone: f.gone,
          metric: typeof f.metric === "number" ? +f.metric.toFixed(2) : null, target: f.target, unit: f.unit, better: f.better, a: f.a, b: f.b, chunk: f.chunk}))});
    }
    prog(1, "まとめ中…");
    const lag = Coach.follow(out);                                 // also explains dropped words, so before anything reads the findings
    out.forEach(s => { delete s.lags; delete s.shift; });
    const report = {id: take.id + "-" + Date.now(), date: new Date().toLocaleString("ja-JP", {month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit"}),
      title: take.script.title, rate: take.rate, sentences: out, total: totalScores(out), lag, good: Coach.good(out), lively: Coach.liveliness(out)};
    if (take.script.mat && !take.file) report.mat = take.script.mat;
    else if (!take.file) report.voice = take.voice && take.voice.startsWith("az:") ? take.voice.slice(3) : AZ_VOICES[0][0];      // the voice the model was measured with
    report.progress = trackProgress(report, take.script);
    const often = new Set(report.progress.weak.map(w => w.id));
    report.focus = Coach.focus(out, (k, f) => often.has(issueId(k, f)));
    const rd = scored(take.script, passOf(report.total), take.id);
    report.round = {key: roundKey(take.script), day: rd.days.length, cleared: rd.cleared};
    takeAudio.set(report.id, take.url);
    const hist = store.get("reports", []), before = hist.find(r => r.round && r.round.key === report.round.key && r.lively != null);
    if (before) report.livelyBefore = before.lively;
    hist.unshift(report);
    while (hist.length && !store.set("reports", hist.slice(0, 30))) hist.pop();
    $("progressCard").hidden = true;                               // before scrolling to the report, or it lands too far down
    renderReport(report); renderHist(); renderIssues();
  } catch(e){
    const m = String(e && e.message || e);
    $("reportCard").hidden = false;
    $("reportCard").innerHTML = `<h2>添削できませんでした</h2><div class="err">${esc(
      m === "quiet" ? "録音がほとんど無音でした。マイクの許可とイヤホンの接続を確認して、もう一度録音してください。" :
      m === "long" ? "音声ファイル教材は30秒以内のものだけ添削できます。短く切った音声で試してください。" :
      /401|403/.test(m) ? "Azureのキーかリージョンが違うようです。設定タブで確認してください。" :
      /429/.test(m) ? "Azureの利用制限に達しました。少し待ってからもう一度提出してください。" :
      /decode|EncodingError/i.test(m) ? "録音を読み込めませんでした。もう一度録音して提出してください。" :
      "Azureに接続できませんでした（" + m + "）。通信状況と設定を確認してください。")}</div>`;
  }
  $("progressCard").hidden = true; busy = false;
}
let busy = false;
const takeAudio = new Map();

function totalScores(sents){
  const keys = ["pron","acc","flu","comp","pros"], t = {};
  keys.forEach(k => {
    let sum = 0, w = 0;
    sents.forEach(s => { const v = s.scores && s.scores[k]; if (typeof v === "number"){ const n = s.tok.length || 1; sum += v * n; w += n; } });
    t[k] = w ? Math.round(sum / w) : null;
  });
  return t;
}


/* ---------- progress tracking: the same script remembers its open issues until they are fixed ---------- */
const scriptKey = sc => { let h = 0; const t = sc.sentences.map(x => x.en).join("\n"); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return "s" + (h >>> 0).toString(36); };
const LINKISH = new Set(["link","flap","hdrop","double","tyou","dyou"]);
const STEPS = {
  link: ["2語をくっつけて1語のつもりで言う。その文だけお手本を3回聞いてからシャドーイング",
         "スピードを0.8×に下げ、その2語だけ5回 → 文全体を3回。途中で止まらないことを最優先に"],
  weak: ["名詞・動詞だけを強く読み、それ以外は小さく早口に。まず強い語だけで言ってから戻す",
         "この語を小さな「ア」に置き換えるつもりで、0.8×で5回"],
  reduce: ["ふりがなのカタカナをそのまままねして言う", "その部分だけ5回 → 文全体を3回"],
  pron: ["単語だけをお手本のあとに3回 → 文の中で", "鏡で口の形を見ながら、単語 → 文の順で5回ずつ"],
  omit: ["英文を表示したまま（ブラインドをオフ）で、遅れないようについていく", "スピードを0.8×に下げて、まずついていくことを優先"],
  insert: ["言い直さずに最後まで止めずに言い切る", "0.8×で、間違えても止まらずに続ける練習"],
  tone: ["お手本のこの語を3回聞き、やりすぎと思うくらい高く言ってから、文全体へ", "お手本を聞きながら、声の高さを手で上下に描く。次に、同じ動きをしながら言う"],
  stop: ["止まった所の前後3〜4語を、1つのかたまりとして5回言ってから、文全体へ", "英文を見ないで言えるまで、その文だけをリピートしてから録音する"]
};
/* 苦手 = missed 3 times or more, and at least half of the last 6 tries, in the same material */
const missesOf = is => (is.hist || Array(Math.min(is.streak || 0, 6)).fill(1));
const isWeakSpot = is => { const h = missesOf(is), n = h.reduce((a, b) => a + b, 0); return n >= 3 && n * 2 >= h.length; };
const addTry = (is, miss) => { is.hist = missesOf(is).concat(miss).slice(-6); };
const triesText = is => { const h = missesOf(is); return `直近${h.length}回中${h.reduce((a, b) => a + b, 0)}回`; };
function advice(issue){
  const steps = STEPS[LINKISH.has(issue.type) ? "link" : issue.type] || [];
  const n = Math.max(issue.streak, missesOf(issue).reduce((a, b) => a + b, 0));
  if (n <= 1 || !steps.length) return issue.tip || "";
  return steps[Math.min(n - 2, steps.length - 1)];
}
const atLeast = unit => unit === "秒" ? "以下" : "以上";
const fmtMetric = (v, unit) => v == null ? "–" : unit === "半音" ? `${v > 0 ? "+" : ""}${v.toFixed(1)}半音` : unit === "点" ? `${Math.round(v)}点` : `${v.toFixed(2)}秒`;

const issueId = (k, f) => `${k}|${f.type}|${f.type === "insert" ? "" : f.label}`;
/* sound-change issues saved under rules that have since been corrected no longer exist in the sentence */
const goneIssue = (is, sents) => !/^(pron|omit|insert|tone|stop)$/.test(is.type) &&
  !(sents[is.k] && Coach.annotate(Coach.tokenize(sents[is.k].en)).some(m => m.type === is.type && m.label === is.label));

function trackProgress(report, script){
  const all = store.get("tracker", {}), key = scriptKey(script);
  const t = all[key] || {title: script.title, attempts: 0, issues: {}};
  t.title = script.title; t.attempts++; t.updated = report.date;
  const cur = {};
  report.sentences.forEach((s, k) => s.findings.forEach(f => { cur[issueId(k, f)] = Object.assign({k}, f); }));
  const out = {attempt: t.attempts, fixed: [], still: [], fresh: [], weak: []};
  const weakSpot = (id, is) => { if (isWeakSpot(is)) out.weak.push({id, label: is.label, k: is.k, tries: triesText(is), now: is.last, unit: is.unit, target: is.target, advice: advice(is)}); return isWeakSpot(is); };
  Object.entries(t.issues).forEach(([id, is]) => {
    if (is.resolved) return;
    if (goneIssue(is, report.sentences)){ is.resolved = true; return; }
    const c = cur[id];
    let st = "ok", metric = null;
    if (c){ st = c.status; metric = c.metric; is.target = c.target; is.unit = c.unit; }
    else if (is.type === "pron" || is.type === "omit"){
      const tk = report.sentences[is.k] && report.sentences[is.k].tok[is.i];
      const good = tk && tk.err !== "Omission" && typeof tk.acc === "number" && tk.acc >= 70;
      st = good ? "ok" : "ng"; metric = tk && typeof tk.acc === "number" ? tk.acc : null;
    }
    else if (is.type === "tone" && (is.i >= 0 || report.sentences[is.k] && report.sentences[is.k].findings.some(f => f.type === "tone" && f.i >= 0))) st = "info";
    if (st === "info"){ is.resolved = true; return; }              // no longer judged here: neither fixed nor failed
    const prev = is.last;
    is.last = metric;
    if (st === "ng" || st === "warn"){
      addTry(is, 1); is.streak++; is.okRun = 0;
      out.still.push({id, weak: weakSpot(id, is), label: is.label, k: is.k, count: is.streak, prev, now: metric, unit: is.unit, target: is.target, advice: advice(is)});
    } else {
      addTry(is, 0); is.streak = 0; is.okRun = (is.okRun || 0) + 1;
      if (is.okRun >= 2) is.resolved = true;
      out.fixed.push({label: is.label, k: is.k, prev, now: metric, unit: is.unit, mastered: is.resolved});
    }
  });
  Object.entries(cur).forEach(([id, f]) => {
    if (f.status !== "ng" && f.status !== "warn") return;
    const is = t.issues[id];
    if (is && !is.resolved) return;
    t.issues[id] = {type: f.type, label: f.label, k: f.k, i: f.i, tip: f.tip, unit: f.unit, target: f.target, streak: 1, okRun: 0, last: f.metric, first: report.date, resolved: false, hist: (is ? missesOf(is) : []).concat(1).slice(-6)};
    weakSpot(id, t.issues[id]);
    out.fresh.push({label: f.label, k: f.k, again: !!is});
  });
  all[key] = t;
  const keys = Object.keys(all);                       // keep storage small: newest 40 scripts
  if (keys.length > 40) keys.sort((a, b) => String(all[a].updated).localeCompare(String(all[b].updated))).slice(0, keys.length - 40).forEach(k => delete all[k]);
  store.set("tracker", all);
  return out;
}

/* practice screen: what to work on for the selected script */
function renderIssues(){
  let card = $("issuesCard");
  if (!card){ card = document.createElement("div"); card.id = "issuesCard"; card.className = "card"; $("p-practice").insertBefore(card, $("p-practice").children[1]); }
  const t = store.get("tracker", {})[scriptKey(current)];
  const open = t ? Object.values(t.issues).filter(i => !i.resolved && !goneIssue(i, current.sentences)) : [];
  if (!open.length){ card.hidden = true; return; }
  card.hidden = false;
  const last = store.get("reports", []).find(r => r.round && r.round.key === roundKey(current)), top = last ? Coach.picks(last.sentences, last.focus).map(p => issueId(p.k, p.f)) : [];
  const rank = is => { const n = top.indexOf(issueId(is.k, is)); return n < 0 ? 9 : n; };      // the same places as in the report come first
  open.sort((a, b) => rank(a) - rank(b) || isWeakSpot(b) - isWeakSpot(a) || b.streak - a.streak || a.k - b.k);
  const nWeak = open.filter(isWeakSpot).length;
  card.innerHTML = `<h2>この英文の課題（${open.length}${nWeak ? `・苦手 ${nWeak}` : ""}）</h2><div class="sub">前回までの添削で残っているものです。ここを意識して録音しましょう。</div><ul class="finds"></ul>`;
  const list = open.filter((is, n) => is.type !== "tone" || open.slice(0, n).filter(x => x.type === "tone").length < 3).slice(0, 15);
  if (list.length > 3) card.insertAdjacentHTML("beforeend", `<details class="more"><summary><span class="arr">ほか${list.length - 3}か所を見る</span></summary><div class="in"><ul class="finds"></ul></div></details>`);
  const uls = card.querySelectorAll("ul");
  list.forEach((is, n) => {
    const ul = uls[n < 3 ? 0 : 1];
    const li = document.createElement("li"); li.className = is.streak >= 2 ? "ng" : "warn"; li.style.display = "grid";
    li.innerHTML = `<span class="ic">${is.streak >= 2 ? "✗" : "△"}</span><span><span class="lb"></span> <span class="ms"></span><div class="tp"></div></span>`;
    const weak = isWeakSpot(is);
    li.querySelector(".lb").textContent = `${is.k + 1}文目 ${is.label}`;
    if (weak) li.querySelector(".lb").insertAdjacentHTML("afterend", ' <span class="chip wk">苦手</span>');
    li.querySelector(".ms").textContent = (is.okRun ? "前回はできました。あと1回で克服" : weak ? `${triesText(is)}まちがい` : is.streak >= 2 ? `${is.streak}回連続` : is.last != null ? "" : "前回") + (is.last != null ? `${is.okRun || weak || is.streak >= 2 ? "・" : ""}前回 ${fmtMetric(is.last, is.unit)}` : "") + (is.target != null ? `（目標 ${fmtMetric(is.target, is.unit)}${atLeast(is.unit)}）` : "");
    li.querySelector(".tp").textContent = advice(is);
    ul.appendChild(li);
  });
}

function progressHTML(p){
  if (!p || p.attempt < 2) return "";
  const line = (ic, cls, label, msg, tip) => `<li class="${cls}" style="display:grid"><span class="ic">${ic}</span><span><span class="lb">${esc(label)}</span> <span class="ms">${esc(msg)}</span>${tip ? `<div class="tp">${esc(tip)}</div>` : ""}</span></li>`;
  let h = `<div class="rsent"><h2>前回からの変化（${p.attempt}回目）</h2><ul class="finds">`;
  p.fixed.forEach(f => { h += line(f.mastered ? "◎" : "✓", "ok", `${f.k + 1}文目 ${f.label}`, (f.mastered ? "克服！2回続けてできました" : "改善しました") + (f.prev != null && f.now != null ? `（${fmtMetric(f.prev, f.unit)} → ${fmtMetric(f.now, f.unit)}）` : ""), f.mastered ? "" : "次も同じようにできたら克服です"); });
  p.still.filter(f => !f.weak).forEach(f => { h += line("✗", "ng", `${f.k + 1}文目 ${f.label}`, `まだ（${f.count}回連続）` + (f.prev != null && f.now != null ? `${fmtMetric(f.prev, f.unit)} → ${fmtMetric(f.now, f.unit)}` : "") + (f.target != null ? `・目標 ${fmtMetric(f.target, f.unit)}${atLeast(f.unit)}` : ""), "次はこう練習：" + f.advice); });
  if (p.fresh.length) h += line("△", "warn", "新しい課題", `${p.fresh.length}件（下の各文に表示）`, "");
  if (!p.fixed.length && !p.still.length && !p.fresh.length && !(p.weak || []).length) h += line("✓", "ok", "課題なし", "前回の課題はすべて解決済みです", "");
  if (!/<li/.test(h)) return "";                                   // everything left is listed as 苦手 above
  return h + "</ul></div>";
}

/* ---------- report ---------- */
/* The melody of one sentence, word by word: the model's and the learner's, each around the middle of its own voice.
   Only the words the model lifts are named; the text itself stands right above. */
function pitchChart(s){
  const p = s.pitch, up = s.findings.filter(f => f.type === "tone" && f.i >= 0); if (!p || !up.length) return null;
  const W = 320, L = 8, top = 34, H = 84, n = p.m.length, all = p.m.concat(p.s).filter(v => v != null), hi = Math.max(4, ...all), lo = Math.min(-4, ...all);
  const x = i => L + (W - 2 * L) * (n > 1 ? i / (n - 1) : 0.5), y = v => top + H * (hi - v) / (hi - lo);
  const line = (a, c) => { const q = a.map((v, i) => v == null ? null : [x(i), y(v)]).filter(Boolean); return `<polyline class="${c}" points="${q.map(b => b.map(v => v.toFixed(1)).join()).join(" ")}"/>`; };
  let end = [-9, -9], g = "";
  up.forEach(f => {
    const word = f.label, w = word.length * 6.6, cx = Math.min(W - w / 2 - 1, Math.max(w / 2 + 1, x(f.i))), row = cx - w / 2 > end[0] + 6 ? 0 : 1; end[row] = cx + w / 2;
    g += `<line class="pg" x1="${x(f.i).toFixed(1)}" x2="${x(f.i).toFixed(1)}" y1="${row ? 28 : 15}" y2="${top + H}"/><text x="${cx.toFixed(1)}" y="${row ? 25 : 12}" text-anchor="middle">${esc(word)}</text>`;
  });
  const dot = (a, c) => up.map(f => `<circle class="${c}" cx="${x(f.i).toFixed(1)}" cy="${y(a[f.i]).toFixed(1)}" r="4.5"/>`).join("");
  const box = document.createElement("div"); box.className = "pitch" + (up.some(f => f.status === "warn") ? " on" : "");
  box.innerHTML = `<div class="sub plg"><b>声の高さ</b><span><i class="pm"></i>お手本</span><span><i class="ps"></i>自分</span></div>
    <svg viewBox="0 0 ${W} ${top + H + 4}" role="img" aria-label="${esc(up.map(f => `${f.label.replace(" ↗", "")}：お手本 ${fmtMetric(p.m[f.i], "半音")}、自分 ${fmtMetric(p.s[f.i], "半音")}`).join("、"))}"><line class="pz" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>${g}${line(p.m, "pm")}${line(p.s, "ps")}${dot(p.m, "pm")}${dot(p.s, "ps")}</svg>`;
  return box;
}
/* the few things worth working on first, then the spots missed again and again */
function focusHTML(r){
  let h = "";
  if (r.lag) h += `<div class="sub"><b>お手本からの遅れ</b>　ふだん約${Math.max(0, r.lag.avg).toFixed(1)}秒。` + (r.lag.worst
    ? `${r.lag.worst.k + 1}文目の「${esc(r.lag.worst.word)}」のあたりから${r.lag.worst.v.toFixed(1)}秒に広がりました。ここで追いつけなくなったようです。` : "最後まで大きく広がらずについていけています。") + `</div>`;
  if (r.lively != null) h += `<div class="sub"><b>声の上げ下げ</b>　お手本の約${Math.round(r.lively * 100)}%の幅です${r.livelyBefore != null ? `（前回は約${Math.round(r.livelyBefore * 100)}%）` : ""}。${r.lively >= 0.6 ? "十分に動いています。" : "↗の語をもっと高くすると広がります。"}</div>`;
  if (r.focus) h += `<div class="focus"><h2>重点の種類</h2>` + (r.focus.length ? r.focus.map((f, n) => `<div class="fitem"><div class="fh"><b>${n + 1}</b><span class="ft">${esc(f.title)}</span><span class="chip">${esc(f.kind)}</span></div>
      <div class="fx">${f.key === "pace" ? `語の長さが、お手本の約${f.pace.toFixed(1)}倍です` : f.items.map(i => `${i.k + 1}文目 ${esc(i.label)}${i.again ? ' <span class="chip wk">苦手</span>' : ""}`).join("、") + (f.count > f.items.length ? ` ほか${f.count - f.items.length}か所` : "")}</div>
      <div class="sub">${esc(f.why)}</div><div class="fp">練習：${esc(f.how)}</div></div>`).join("") + `<div class="sub">聞き取りと話す力に効く順に、3つまで選んでいます。</div>`
    : `<div class="sub">大きな課題はありません。スピードを上げるか、英文を隠して挑戦しましょう。</div>`) + `</div>`;
  const w = r.progress && r.progress.weak || [];
  if (w.length) h += `<div class="rsent"><h2>この教材の苦手（${w.length}）</h2><div class="sub">何度もまちがえている所です。2回続けてできたら克服です。</div><ul class="finds">` +
    w.map(f => `<li class="ng" style="display:grid"><span class="ic">!</span><span><span class="lb">${f.k + 1}文目 ${esc(f.label)}</span> <span class="ms">${f.tries}まちがい${f.now != null && f.target != null ? `・今回 ${fmtMetric(f.now, f.unit)}（目標 ${fmtMetric(f.target, f.unit)}${atLeast(f.unit)}）` : ""}</span><div class="tp">次はこう練習：${esc(f.advice)}</div></span></li>`).join("") + `</ul></div>`;
  return h;
}
function basis(r){
  const n = r.sentences.filter(s => s.byModel).length;
  if (!n) return "つながりと弱形は、固定の目安で判定しています。";
  return "つながりと弱形は、お手本の声と比べて判定しています（全体の話す速さの差はそろえてあります）。" +
    (n < r.sentences.length ? `お手本を測れなかった${r.sentences.length - n}文は固定の目安です。` : "");
}
const ICON = {ng:"✗", warn:"△", ok:"✓", info:"i"};
/* the part everyone sees: what went well, and at most 3 places to fix, each with how to say it and how to practise */
function picksHTML(r){
  const p = r.progress || {}, list = Coach.picks(r.sentences, r.focus), pace = (r.focus || []).find(f => f.key === "pace"); let h = "";
  if (r.good && r.good.length) h += `<div class="sub"><b class="okmsg">よかった点</b>　${r.good.map(g => `${g.k + 1}文目 ${esc(g.label)}`).join("、")}は、お手本に近く言えています。</div>`;
  if (p.fixed && p.fixed.length) h += `<div class="sub"><b class="okmsg">直った所</b>　前回の課題のうち${p.fixed.length}か所が直りました。</div>`;
  if (!list.length && !pace) return h + `<div class="focus"><h2>まず直す所</h2><div class="sub">大きな課題はありません。スピードを上げるか、英文を隠して挑戦しましょう。</div></div>`;
  const cards = list.map(({k, f, key}, n) => {
    const kind = {sound: "発音", pron: "発音", th: "発音", omit: "抜けた語", stop: "途中で止まる", link: f.type === "reduce" ? "短くなる音" : "つながる音", weak: "弱く読む語", tone: "抑揚"}[key], s = r.sentences[k], id = issueId(k, f), cut = canCut(r) ? Coach.pieces(r.sentences[k], f) : null, again = (p.weak || []).find(w => w.id === id) || (p.still || []).find(w => w.id === id && w.count >= 2);
    const t = Coach.tokenize(s.en), a = f.a == null ? f.i : f.a, b = f.b == null ? f.j : f.b, c = Coach.howTo(f), part = (x, y) => esc(t.slice(x, y).map(w => w.raw).join(" "));
    const cx = a < 0 || !t[b] ? esc(s.en) : `${a > 4 ? "… " : ""}${part(Math.max(0, a - 4), a)} <mark>${part(a, b + 1)}</mark> ${part(b + 1, b + 5)}${b + 5 < t.length ? " …" : ""}`;
    return `<div class="pick"><div class="fh"><b>${k + 1}文目</b><span class="chip">${kind}</span>${again ? ` <span class="chip wk">${again.tries ? "苦手" : `${again.count}回連続`}</span>` : ""}<button class="btn ghost small" data-model="${k}">▶ お手本</button></div>
      <div class="cx">${cx}</div><div class="sub">${esc(/秒/.test(f.msg) && f.type !== "omit" ? f.msg.replace(/。[^。]*$/, "") : f.msg)}</div>
      <dl><dt>言い方</dt><dd>${esc(c.how)}</dd><dt>練習</dt><dd>${esc(again ? again.advice : cut && cut.steps && c.build ? "「積み上げ練習」で、後ろから少しずつ伸ばして言う → 文全体を1回" : c.drill)}</dd></dl>
      ${cut ? `<div class="row"><button class="btn small" data-part="hear" data-n="${n}">${takeAudio.get(r.id) && cut.own ? "聞き比べ" : "お手本のここだけ"}</button>${cut.steps ? `<button class="btn ghost small" data-part="build" data-n="${n}">積み上げ練習</button>` : ""}</div><div class="now sub" aria-live="polite" hidden></div>` : ""}</div>`;
  });
  if (pace) cards.push(`<div class="pick"><div class="fh"><b>全体</b><span class="chip">話す速さ</span></div><div class="sub">語の長さが、お手本の約${pace.pace.toFixed(1)}倍です。</div><dl><dt>練習</dt><dd>${esc(pace.how)}</dd></dl></div>`);
  return h + `<div class="focus"><h2>まず直す${cards.length}か所</h2>${cards.join("")}<div class="sub">効果の大きい順に選びました。ここだけ意識して、もう一度録音すれば十分です。</div></div>`;
}
let reportPlayer = null;                                           // plays the learner's own sentences in the report
let ownBuf = {};                                                   // the newest recording, decoded: a long one takes over 10 MB, so only one is kept
const getOwn = async url => { if (ownBuf.url !== url){ ownBuf = {}; const buf = await getBuf(url); bufCache.delete(url); ownBuf = {url, buf}; } return ownBuf.buf; };
const canCut = r => !!(r.mat ? matOf(r.mat) : r.voice && az());
/* Plays parts of the sound of one sentence. "hear": the place in the model, then the same place in the learner's recording.
   "build": the place built up from its end, with a pause after each step to repeat it. Everything goes into one buffer, so that
   nothing has to start by itself later (iPhone may refuse that). Pressing the button again stops it. */
async function playParts(r, pick, kind, btn){
  const was = btn.classList.contains("playing"); stopModel(); if (session) return;
  if (was){ setAudioSession("auto"); return; }
  if (repeating) stopRepeat();
  if (reportPlayer) reportPlayer.pause();
  setAudioSession("playback"); unlockAudio();
  const token = playToken, live = () => token === playToken, s = r.sentences[pick.k], cut = Coach.pieces(s, pick.f), now = btn.closest(".pick").querySelector(".now"), timers = [];
  const label = btn.textContent, say = t => { if (live()){ now.hidden = false; now.textContent = t; } };
  btn.classList.add("playing"); btn.textContent = "■ 止める"; say("準備中");
  try {
    const buf = await getBuf(r.mat ? await matClip(r.mat, pick.k, r.rate) : await azClip(s.en, r.voice, r.rate)), sr = buf.sampleRate;
    const part = (b, [x, y], from) => { const d = b.getChannelData(0).slice(Math.max(0, Math.round((x + from) * sr)), Math.round((y + from) * sr)), F = Math.min(Math.round(sr * 0.012), d.length >> 1); for (let i = 0; i < F; i++){ d[i] *= i / F; d[d.length - 1 - i] *= i / F; } return d; };
    const seq = [];                                                // {x: samples, wait: seconds of silence after it, text, then: text for the silence}
    if (kind === "build"){
      const st = cut.steps, last = st[st.length - 1];
      st.concat(last).forEach((q, n) => { const x = part(buf, q.at, 0); seq.push({x, wait: x.length / sr * 1.3 + 0.7, text: `聞く（${n + 1}/${st.length + 1}）　${q.text}`, then: `まねして言う　${q.text}`}); });
    } else {
      const x = part(buf, cut.model, 0), url = takeAudio.get(r.id); seq.push({x, wait: 0.4, text: "お手本"});
      if (url && cut.own){
        const y = part(await getOwn(url), cut.own, s.a), rms = d => Math.sqrt(d.reduce((e, v) => e + v * v, 0) / Math.max(1, d.length)), top = y.reduce((e, v) => Math.max(e, Math.abs(v)), 1e-4);
        const g = Math.min(8, 0.95 / top, rms(x) / Math.max(rms(y), 1e-4)); for (let i = 0; i < y.length; i++) y[i] *= g;      // as loud as the model
        seq.push({x: y, wait: 0.1, text: "自分"});
      }
    }
    if (actx.state !== "running"){ try { await actx.resume(); } catch(e){} }
    if (actx.state !== "running") throw new Error("play");
    if (!live()) return;
    const total = seq.reduce((n, q) => n + q.x.length + Math.round(q.wait * sr), 0), out = actx.createBuffer(1, total, sr), d = out.getChannelData(0); let at = 0;
    const cues = seq.flatMap(q => { const a = at / sr, b = a + q.x.length / sr; d.set(q.x, at); at += q.x.length + Math.round(q.wait * sr); return q.then ? [[a, q.text], [b, q.then]] : [[a, q.text]]; });
    await playBuf(out, 1, () => cues.forEach(([t, text]) => timers.push(setTimeout(() => say(text), t * 1000))));
  } catch(e){ if (live()) azError(e); }
  finally {
    timers.forEach(clearTimeout); btn.classList.remove("playing"); btn.textContent = label; now.hidden = true;
    if (live() && !session) setAudioSession("auto");
  }
}
async function playModelOf(r, k){
  stopModel(); unlockAudio();
  if (reportPlayer) reportPlayer.pause();
  try {
    const v = $("voice").value, s = r.sentences[k];
    if (r.mat) await playUrl(await matClip(r.mat, k, r.rate), 0);
    else if (v.startsWith("az:")) await playUrl(await azClip(s.en, v.slice(3), r.rate), 0);
    else if (synth) await speakDevice(s.en);
  } catch(e){ azError(e); }
}
function renderReport(r){
  const card = $("reportCard"); card.hidden = false; card.innerHTML = "";
  const t = r.total, tile = (v, l, main) => `<div class="tile${main ? " main" : ""}"><b>${v == null ? "–" : v}</b><span>${l}</span></div>`;
  const num = st => r.sentences.reduce((n, s) => n + s.findings.filter(f => f.status === st).length, 0), ng = num("ng"), soft = num("warn");
  card.insertAdjacentHTML("beforeend", `<div class="hd row" style="justify-content:space-between"><h2>${esc(r.title)}</h2><span class="sub">${esc(r.date)}・${r.rate.toFixed(2)}×</span></div>
    <div class="tiles">${tile(t.pron,"総合",true)}${tile(t.acc,"正確さ")}${tile(t.flu,"流暢さ")}${tile(t.pros,"抑揚")}${tile(t.comp,"完全さ")}</div>
    <div class="round" id="reportRound" hidden></div>
    ${picksHTML(r)}
    <details class="more"><summary><span class="arr">くわしく見る</span><span class="sub">直したいところ ✗${ng}・△${soft}、前回との比較、1文ずつの添削</span></summary><div class="in">
    <div class="sub">赤い ‿ はつながっていない所、色の付いた語は発音が崩れた語です。</div>
    <div class="sub">${basis(r)}</div>
    <label class="toggle"><input type="checkbox" id="showAll"> できている所も表示</label>${focusHTML(r)}${progressHTML(r.progress)}</div></details>`);
  const more = card.querySelector(".more .in"), list = Coach.picks(r.sentences, r.focus);
  card.querySelectorAll("[data-part]").forEach(b => b.addEventListener("click", () => playParts(r, list[Number(b.dataset.n)], b.dataset.part, b)));
  card.querySelectorAll("[data-model]").forEach(b => b.addEventListener("click", () => playModelOf(r, Number(b.dataset.model))));
  if (r.round) renderReportRound(r);
  const audioUrl = takeAudio.get(r.id);
  if (reportPlayer) reportPlayer.pause();
  const player = reportPlayer = audioUrl ? new Audio(audioUrl) : null;
  r.sentences.forEach((s, k) => {
    const sec = document.createElement("div"); sec.className = "rsent";
    const markStatus = {}; s.findings.forEach(f => { if (f.i >= 0) markStatus[`${f.i}-${f.j}`] = f.status; });
    const sc = s.scores ? Math.round(s.scores.pron) : "–";
    sec.innerHTML = `<div class="hd"><span class="no">${String(k+1).padStart(2,"0")}・${sc}点</span><span class="row"></span></div>`;
    if (player){
      const b = document.createElement("button"); b.className = "btn ghost small"; b.textContent = "▶ 自分の声";
      b.addEventListener("click", () => { stopModel(); player.pause(); player.currentTime = s.a; player.play().catch(() => {}); const stopAt = s.b; player.ontimeupdate = () => { if (player.currentTime >= stopAt) player.pause(); }; });
      sec.querySelector(".hd .row").appendChild(b);
    }
    const sb = document.createElement("button"); sb.className = "btn ghost small"; sb.textContent = "▶ お手本";
    sb.addEventListener("click", () => playModelOf(r, k));
    sec.querySelector(".hd .row").appendChild(sb);
    sec.appendChild(sentenceEl(s.en, {tok: s.tok, marks: markStatus}));
    if (s.ja){ const j = document.createElement("div"); j.className = "ja"; j.textContent = s.ja; sec.appendChild(j); }
    const chart = pitchChart(s); if (chart) sec.appendChild(chart);
    const ul = document.createElement("ul"); ul.className = "finds";
    s.findings.forEach(f => {
      const li = document.createElement("li"); li.className = f.status;
      li.innerHTML = `<span class="ic">${ICON[f.status]}</span><span><span class="lb"></span> <span class="ms"></span><div class="tp"></div></span>`;
      li.querySelector(".lb").textContent = f.label; li.querySelector(".ms").textContent = f.msg;
      li.querySelector(".tp").textContent = f.status === "ok" ? "" : f.tip || "";
      if (r.progress && (r.progress.weak || []).some(w => w.id === issueId(k, f))) li.querySelector(".lb").insertAdjacentHTML("afterend", ' <span class="chip wk">苦手</span>');
      ul.appendChild(li);
    });
    if (!s.findings.some(f => f.status === "ng" || f.status === "warn")){
      const li = document.createElement("li"); li.className = "ok"; li.style.display = "grid";
      li.innerHTML = `<span class="ic">✓</span><span>この文はよく言えています</span>`; ul.appendChild(li);
    }
    sec.appendChild(ul);
    if (s.heard){ const h = document.createElement("div"); h.className = "sub"; h.textContent = "聞き取り: " + s.heard + (s.tempo ? `（話す長さはお手本の${s.tempo.toFixed(2)}倍）` : ""); sec.appendChild(h); }
    more.appendChild(sec);
  });
  const cb = document.createElement("button"); cb.className = "btn ghost"; cb.textContent = "Claudeにもっと詳しく聞く（コピー）";
  const cm = document.createElement("div"); cm.className = "sub";
  cb.addEventListener("click", async () => {
    const text = claudePrompt(r);
    try { await navigator.clipboard.writeText(text); cm.textContent = "コピーしました。Claudeのチャットに貼ってください。"; }
    catch(e){ cm.textContent = "コピーできませんでした。"; }
  });
  more.append(cb, cm);
  $("showAll").addEventListener("change", e => card.classList.toggle("showall", e.target.checked));
  card.scrollIntoView({behavior:"smooth", block:"start"});
}

function claudePrompt(r){
  const lines = r.sentences.map((s, k) => {
    const f = s.findings.filter(x => x.status !== "ok").map(x => `  - [${x.status}] ${x.label}: ${x.msg}${x.unit === "半音" && s.pitch ? `（お手本 ${fmtMetric(s.pitch.m[x.i], "半音")}、自分 ${fmtMetric(x.metric, "半音")}）` : ""}`).join("\n");
    return `${k+1}. ${s.en}\n  スコア: ${s.scores ? Math.round(s.scores.pron) : "–"} / 聞き取り: ${s.heard || "-"}\n${f || "  - 問題なし"}`;
  }).join("\n");
  return `英語のシャドーイングの発音評価結果です（Azureの発音評価による実測）。日本人学習者向けに、カタカナや口の動きなど感覚的にわかる言葉で、優先度の高い順に3〜5つ、具体的な直し方と練習法を教えてください。リンキング・弱形・脱落など音の変化に特に注目してください。

${r.progress && r.progress.attempt > 1 ? `同じ英文の${r.progress.attempt}回目の提出です。何度やっても直らない課題: ${(r.progress.weak && r.progress.weak.length ? r.progress.weak.map(x => `${x.k + 1}文目「${x.label}」(${x.tries})`) : r.progress.still.map(x => `${x.k + 1}文目「${x.label}」(${x.count}回連続)`)).join("、") || "なし"}。直らない課題は特に、これまでと違う角度の練習法を提案してください。

` : ""}${r.focus && r.focus.length ? `アプリが選んだ重点: ${r.focus.map(f => f.title).join("、")}

` : ""}${r.lag && r.lag.worst ? `お手本からの遅れ: ふだん約${r.lag.avg}秒、${r.lag.worst.k + 1}文目の「${r.lag.worst.word}」から${r.lag.worst.v}秒に拡大

` : ""}総合 ${r.total.pron} / 正確さ ${r.total.acc} / 流暢さ ${r.total.flu} / 抑揚 ${r.total.pros} / 完全さ ${r.total.comp}（スピード ${r.rate}×）

${lines}`;
}

function renderHist(){
  const h = store.get("reports", []), ul = $("hist"); ul.innerHTML = "";
  if (!h.length){ ul.innerHTML = "<li><span class='sub'>まだ添削がありません。練習タブで録音して「提出して添削」を押してください。</span></li>"; return; }
  h.forEach(r => {
    const li = document.createElement("li"); li.innerHTML = "<button></button><span class='s'></span>";
    li.children[0].textContent = `${r.date}　${r.title}`; li.children[1].textContent = r.total.pron == null ? "–" : r.total.pron + "点";
    li.children[0].addEventListener("click", () => renderReport(r));
    ul.appendChild(li);
  });
}

/* ---------- settings ---------- */
(() => { const c = store.get("azure", null); if (c){ $("azKey").value = c.key || ""; $("azRegion").value = c.region || "eastus"; } })();
$("azSave").addEventListener("click", async () => {
  const key = $("azKey").value.trim(), region = $("azRegion").value;
  const msg = $("azMsg");
  if (!key){ store.set("azure", null); msg.className = "sub"; msg.textContent = "キーを削除しました。"; loadVoices(); return; }
  unlockAudio();
  store.set("azure", {key, region}); clipCache.clear();
  msg.className = "sub"; msg.textContent = "接続テスト中…";
  try {
    const url = await azClip("Hello! Let's practice shadowing.", AZ_VOICES[0][0], 1);
    msg.className = "okmsg"; msg.textContent = "接続できました。お手本の声がAzureの声になり、添削が使えます。";
    loadVoices(); playUrl(url, 1).catch(() => {});
  } catch(e){
    msg.className = "err";
    msg.textContent = /401|403/.test(String(e.message)) ? "キーかリージョンが違います。Azureの「キーとエンドポイント」画面の KEY 1 と「場所/リージョン」を確認してください。" : "接続できませんでした（" + e.message + "）。";
  }
});

/* ---------- daily materials (daily.json is updated every morning by a scheduled Claude task) ---------- */
let dailyList = [];
const asScript = e => ({title: `${e.date.slice(5).replace("-", "/")} ${e.title}`, level: "毎日", sentences: e.sentences.map(x => ({en: String(x.en), ja: String(x.ja || "")}))});
async function loadDaily(){
  let data;
  try { const r = await fetch("daily.json?t=" + Date.now(), {cache: "no-store"}); if (!r.ok) return; data = await r.json(); } catch(e){ return; }
  dailyList = (data && data.entries || []).filter(e => e && e.date && Array.isArray(e.sentences) && e.sentences.length).slice(0, 14);
  renderDaily();
}
function renderDaily(){
  const today = todayJST(), box = $("daily"); box.innerHTML = ""; $("dailyCard").hidden = !dailyList.length;
  dailyList.forEach(e => {
    const b = document.createElement("button");
    b.className = "ex" + (asScript(e).title === current.title ? " on" : "");
    b.innerHTML = "<span><span class='t'></span><div class='sub'></div></span><span class='chip'></span>";
    b.querySelector(".t").textContent = e.title;
    b.querySelector(".sub").textContent = roundTag(asScript(e)) + (e.focus || "");
    b.querySelector(".chip").textContent = e.date === today ? "本日" : e.date.slice(5).replace("-", "/");
    b.addEventListener("click", () => choose(asScript(e)));
    box.appendChild(b);
  });
}

/* ---------- 教材の進め方: the same material on 4 days, or until it is passed, then the next one ---------- */
/* What has to reach 90 is 総合 without 抑揚, which is weighed as Azure does without prosody: the lowest part counts most. */
const passOf = t => {
  const v = [t.acc, t.flu, t.comp]; if (v.some(x => typeof x !== "number")) return t.pron;
  v.sort((a, b) => a - b); return Math.round(0.6 * v[0] + 0.2 * v[1] + 0.2 * v[2]);
};
const ROUND_DAYS = 4, CLEAR_SCORE = 90;
const dayJST = ms => new Date(ms).toLocaleDateString("sv-SE", {timeZone: "Asia/Tokyo"}), todayJST = () => dayJST(Date.now());
const roundKey = sc => sc.mat ? "m:" + sc.mat : scriptKey(sc);
/* {days: dates practised, best: best passOf(), cleared: reached CLEAR_SCORE, done: finished at least once}. Read against the
   current CLEAR_SCORE, so scores from before it was lowered count too. */
const roundOf = sc => {
  const r = Object.assign({days: [], best: null, cleared: false, done: false}, store.get("rounds", {})[roundKey(sc)]);
  r.cleared = r.cleared || (r.best != null && r.best >= CLEAR_SCORE); r.done = r.done || roundOver(r);
  return r;
};
const roundOver = r => r.cleared || r.days.length >= ROUND_DAYS;
function saveRound(sc, r){
  const all = store.get("rounds", {}), key = roundKey(sc);
  if (roundOver(r)) r.done = true;
  delete all[key]; all[key] = r;                                  // most recent last
  Object.keys(all).slice(0, -200).forEach(k => delete all[k]);
  store.set("rounds", all);
}
function practised(sc, ms = Date.now()){
  const r = roundOf(sc), day = dayJST(ms);
  if (r.days.includes(day)) return;
  r.days.push(day); saveRound(sc, r); renderRound(); renderMats(); renderDaily();
}
function scored(sc, total, ms){
  practised(sc, ms);
  const r = roundOf(sc);
  if (typeof total === "number"){ r.best = Math.max(r.best || 0, total); if (total >= CLEAR_SCORE) r.cleared = true; }
  saveRound(sc, r); renderRound(); renderMats(); renderDaily();
  return r;
}
/* chosen by hand: a finished material starts another round, and stays marked as done */
function choose(sc){
  if (!session && roundKey(sc) !== roundKey(current)){
    const r = roundOf(sc); movedMsg = "";
    if (roundOver(r)) saveRound(sc, {days: [], best: null, cleared: false, done: true});
  }
  setScript(sc); showTab("practice");
}
/* マイ教材 go on in title order; otherwise, or when those run out, the newest daily text not done yet */
function nextMaterial(){
  const left = sc => roundKey(sc) !== roundKey(current) && !roundOf(sc).done;
  if (current.mat){
    const at = mats.findIndex(m => m.id === current.mat), m = mats.slice(at + 1).concat(mats.slice(0, Math.max(at, 0))).find(x => x.bounds && left(matScript(x)));
    if (m) return matScript(m);
  }
  return dailyList.map(asScript).find(left) || null;
}
function goNext(){
  const n = nextMaterial(); if (!n || session) return false;
  movedMsg = ""; clearModelFile(); setScript(n); return true;
}
let movedMsg = "";
const roundTag = sc => { const r = roundOf(sc); return r.cleared ? "クリア・" : roundOver(r) ? "練習済み・" : r.days.length ? `${r.days.length}/${ROUND_DAYS}日・` : r.done ? "練習済み・" : ""; };
/* the button to the next material, plus what is missing if the next マイ教材 has no text yet */
function addNext(box){
  const n = nextMaterial(), key = roundKey(current), at = mats.findIndex(m => m.id === current.mat), after = at >= 0 ? mats[at + 1] : null;
  if (after && !after.bounds) box.insertAdjacentHTML("beforeend", `<div class="sub">「${esc(after.title)}」は、教材タブで英文を入れると選べます。</div>`);
  if (!n){ box.insertAdjacentHTML("beforeend", `<div class="sub">ほかに終わっていない教材がありません。教材タブから選んでください。</div>`); return; }
  const b = document.createElement("button"); b.className = "btn"; b.textContent = "次の教材へ：" + n.title;
  b.addEventListener("click", () => { if (roundKey(current) === key) goNext(); showTab("practice"); window.scrollTo(0, 0); });
  box.appendChild(b);
}
function renderRound(){
  const box = $("round"), r = roundOf(current), n = r.days.length, today = r.days.includes(todayJST());
  const best = r.best == null ? "" : `・最高 ${r.best}点`;
  const text = r.cleared ? `クリア！${r.best}点を取りました。`
    : n >= ROUND_DAYS ? `${n}日練習しました${best}。${today ? "次に開く日から、" : ""}次の教材に進みます。`
    : `${n + (today ? 0 : 1)}日目${today ? "・今日は練習済み" : ""}${best}<div class="sub">${ROUND_DAYS}日くり返します。抑揚を除いた点が${CLEAR_SCORE}点以上なら、その時点で次の教材へ。</div>`;
  box.innerHTML = (movedMsg ? `<div class="sub">${esc(movedMsg)}</div>` : "") + `<div><span class="dots" aria-hidden="true">${"●".repeat(Math.min(n, ROUND_DAYS))}${"○".repeat(Math.max(0, ROUND_DAYS - n))}</span> ${text}</div>`;
  if (roundOver(r)) addNext(box);
}
function renderReportRound(r){
  const box = $("reportRound"), live = r.round.key === roundKey(current) && (store.get("reports", [])[0] || {}).id === r.id, t = passOf(r.total), cleared = r.round.cleared || (t != null && t >= CLEAR_SCORE);
  if (!live && !cleared) return;
  box.hidden = false;
  box.innerHTML = `<div>${cleared ? (t >= CLEAR_SCORE ? `クリア！抑揚を除いた点が${t}点でした。` : "この教材はクリア済みです。")
    : `${r.round.day}日目（全${ROUND_DAYS}日）${t == null ? "" : `・抑揚を除くと${t}点、${CLEAR_SCORE}点まであと${CLEAR_SCORE - t}点`}` + (r.round.day >= ROUND_DAYS ? "。次に開く日から、次の教材に進みます。" : "")}</div>`;
  if (live && (cleared || r.round.day >= ROUND_DAYS)) addNext(box);
}
/* reports saved before days were counted: take the days and scores from them once */
function importRounds(){
  if (store.get("rounds", null)) return;
  store.set("rounds", {});
  store.get("reports", []).slice().reverse().forEach(r => { const ms = Number(String(r.id).split("-")[0]); if (ms > 1e12 && r.sentences && r.total) scored({mat: r.mat, sentences: r.sentences}, passOf(r.total), ms); });
  store.set("roundsV", 2);
}
/* until version 2 the best score included 抑揚: raise it from the reports of the days being counted, once */
function updateRounds(){
  if (store.get("roundsV", 1) >= 2) return;
  const all = store.get("rounds", {});
  store.get("reports", []).forEach(r => {
    const ms = Number(String(r.id).split("-")[0]), k = r.total && r.sentences && roundKey({mat: r.mat, sentences: r.sentences}), p = k && passOf(r.total);
    if (all[k] && typeof p === "number" && all[k].days.includes(dayJST(ms))) all[k].best = Math.max(all[k].best || 0, p);
  });
  store.set("rounds", all); store.set("roundsV", 2);
}
/* on opening, and when the app comes back on another day: move on if the current material is finished.
   A daily text or sample not started yet gives way to today's text, once a day. */
let openedOn = "";
async function openDay(){
  await Promise.all([matsReady.then(renderMats), loadDaily()]);
  renderRound();                                                   // the next material is known only now
  if (session || repeating || busy) return;
  const today = openedOn = todayJST(), r = roundOf(current), t = dailyList.find(e => e.date === today), was = current.title;
  if (r.cleared || (roundOver(r) && !r.days.includes(today))){
    if (goNext()){ store.set("dailySeen", today); movedMsg = `「${was}」は${r.cleared ? `${CLEAR_SCORE}点以上でクリアした` : `${ROUND_DAYS}日練習した`}ので、次の教材に進みました。`; renderRound(); }
  } else if (t && !current.mat && !r.days.length && store.get("dailySeen", "") !== today){ store.set("dailySeen", today); setScript(asScript(t)); }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && openedOn && openedOn !== todayJST()) openDay(); });

importRounds(); updateRounds(); render(); applyView(); loadVoices(); renderHist(); setMode(mode); openDay();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", {updateViaCache: "none"}).catch(() => {});
