/* Katakana close to how a stretch of speech really sounds, made from the phonemes Azure returns for each word.
   No DOM: works in Node with require. Sounds said without a vowel are wrapped in ‹ › so the screen can draw them small. */
(function(root){
"use strict";
const SAPI = {aa:"ɑ", ae:"æ", ah:"ʌ", ao:"ɔ", aw:"aʊ", ax:"ə", axr:"ɚ", ay:"aɪ", ch:"tʃ", dh:"ð", eh:"ɛ", er:"ɝ", ey:"eɪ", hh:"h", ih:"ɪ", iy:"i",
  jh:"dʒ", ng:"ŋ", ow:"oʊ", oy:"ɔɪ", r:"ɹ", sh:"ʃ", th:"θ", uh:"ʊ", uw:"u", y:"j", zh:"ʒ"};
const SAME = {"ʧ":"tʃ", "ʤ":"dʒ", "ɡ":"g", r:"ɹ", e:"ɛ", o:"oʊ", a:"ɑ", "ɒ":"ɑ", "ɐ":"ʌ", "ɜ":"ɝ", "ɨ":"ɪ", "ɫ":"l", "ʍ":"w"};
const SOUNDS = ["tʃ", "dʒ", "eɪ", "aɪ", "ɔɪ", "aʊ", "oʊ", ..."ʧʤɡreoaɒɐɜɨɫʍiɪɛæʌəɑɔʊuɝɚpbtdkgmnŋfvθðszʃʒhɹljwɾ"];
/* one phoneme as Azure writes it (IPA or SAPI) → the symbols used here; null when it is not known */
function atoms(p){
  if (SAPI[p]) return [SAPI[p]];
  let s = String(p).normalize("NFD").replace(/[ːˑˈˌ.\s\u0361\u035c\u032f\u0325\u02b0]/g, "").replace(/([ln])\u0329/g, "ə$1"); const out = [];
  while (s){ const k = SOUNDS.find(x => s.startsWith(x)); if (!k) return null; out.push(SAME[k] || k); s = s.slice(k.length); }
  return out;
}
/* function words said weakly */
const WEAK = {a:"ə", an:"ə n", the:"ð ə", to:"t ə", for:"f ɚ", of:"ə v", and:"ə n", or:"ɚ", but:"b ə t", at:"ə t", from:"f ɹ ə m", as:"ə z", than:"ð ə n",
  can:"k ə n", could:"k ʊ d", would:"w ʊ d", should:"ʃ ʊ d", will:"w ə l", have:"ə v", has:"ə z", had:"ə d", was:"w ə z", were:"w ɚ", are:"ɚ", am:"ə m",
  do:"d ʊ", does:"d ə z", you:"j ʊ", your:"j ɚ", them:"ə m", him:"ɪ m", her:"ɚ", his:"ɪ z", us:"ə s", some:"s ə m", there:"ð ɚ", been:"b ɪ n", be:"b ɪ", just:"dʒ ə s t"};
const VOWEL = {"i":["i","ー"], "ɪ":["i",""], "ɛ":["e",""], "eɪ":["e","イ"], "æ":["a",""], "ʌ":["a",""], "ə":["a",""], "ɑ":["a",""], "ɔ":["o","ー"], "oʊ":["o","ウ"],
  "ʊ":["u",""], "u":["u","ー"], "aɪ":["a","イ"], "aʊ":["a","ウ"], "ɔɪ":["o","イ"], "ɝ":["a","ー"], "ɚ":["a","ー"]};
const ROW = {"":"ア イ ウ エ オ", p:"パ ピ プ ペ ポ", b:"バ ビ ブ ベ ボ", m:"マ ミ ム メ モ", n:"ナ ニ ヌ ネ ノ", k:"カ キ ク ケ コ", g:"ガ ギ グ ゲ ゴ", "ŋ":"ンガ ンギ ング ンゲ ンゴ",
  t:"タ ティ トゥ テ ト", d:"ダ ディ ドゥ デ ド", s:"サ スィ ス セ ソ", "θ":"サ スィ ス セ ソ", z:"ザ ズィ ズ ゼ ゾ", "ð":"ザ ズィ ズ ゼ ゾ", ts:"ツァ ツィ ツ ツェ ツォ",
  f:"ファ フィ フ フェ フォ", v:"ヴァ ヴィ ヴ ヴェ ヴォ", "ʃ":"シャ シ シュ シェ ショ", "ʒ":"ジャ ジ ジュ ジェ ジョ", "tʃ":"チャ チ チュ チェ チョ", "dʒ":"ジャ ジ ジュ ジェ ジョ",
  h:"ハ ヒ フ ヘ ホ", "ɹ":"ラ リ ル レ ロ", l:"ラ リ ル レ ロ", "ɾ":"ラ リ ル レ ロ", w:"ワ ウィ ウ ウェ ウォ", j:"ヤ イ ユ イェ ヨ"};
for (const k in ROW) ROW[k] = Object.fromEntries("aiueo".split("").map((v, n) => [v, ROW[k].split(" ")[n]]));
const ALONE = {p:"プ", b:"ブ", k:"ク", g:"グ", t:"ト", d:"ド", s:"ス", "θ":"ス", z:"ズ", "ð":"ズ", ts:"ツ", f:"フ", v:"ヴ", "ʃ":"シュ", "ʒ":"ジュ", "tʃ":"チ", "dʒ":"ジ", m:"ム", h:"フ", "ɹ":"ル", w:"ウ", j:"イ", "ɾ":"ル"};
const GLIDE = {p:"ピュ", b:"ビュ", m:"ミュ", k:"キュ", g:"ギュ", h:"ヒュ", f:"フュ", v:"ヴュ", n:"ニュ", t:"テュ", d:"デュ", l:"リュ"};
const WEAK_V = new Set(["them", "him", "her", "his", "have", "has", "had"]);      // said weakly, these start with a vowel
const isV = x => !!(x && VOWEL[x.p]);

/* words: [{n: the word, phon: ["l","ʊ","k"], weak: said weakly}] in the order spoken, as one breath → "ルカッ", or null */
function say(words){
  let a = [];
  for (let w = 0; w < words.length; w++){
    let ps = words[w].weak && WEAK[words[w].n] ? WEAK[words[w].n].split(" ") : [];
    if (!ps.length) for (const p of words[w].phon || []){ const x = atoms(p); if (!x) return null; ps.push(...x); }
    if (!ps.length) return null;
    if (/^(ts|dz|θs|ðz)$/.test(ps.slice(-2).join(""))) ps.splice(-2, 2, {ts:"ts", dz:"z", "θs":"s", "ðz":"z"}[ps.slice(-2).join("")]);      // it's, needs, months
    if (words[w].weak && words[w].n === "of" && words[w+1]){ const next = atoms((words[w+1].phon || [])[0] || ""); if (next && !VOWEL[next[0]] && !(words[w+1].weak && WEAK_V.has(words[w+1].n))) ps = ["ə"]; }      // a cup of tea
    ps = ps.map((p, n) => ({p, weak: words[w].weak, end: n === ps.length - 1, start: n === 0, solo: ps.filter(q => VOWEL[q]).length < 2}));
    a.push(...ps);
  }
  // the before a vowel
  a.forEach((x, n) => { if (x.p === "ə" && x.end && a[n-1] && a[n-1].p === "ð" && a[n-1].start && isV(a[n+1])) x.p = "ɪ"; });
  // ə + r = ɚ
  a = a.filter((x, n) => { if (x.p === "ɹ" && !x.start && a[n-1].p === "ə" && !isV(a[n+1])){ a[n-1].p = "ɚ"; a[n-1].end = x.end; return false; } return true; });
  // where two words meet
  for (let n = 0; n + 1 < a.length; n++){
    const x = a[n], y = a[n+1], before = a[n-1]; if (!x.end || !y.start || isV(x)) continue;
    if (/^[td]$/.test(x.p) && y.p === "j"){ x.p = x.p === "t" ? "tʃ" : "dʒ"; x.end = false; a.splice(n + 1, 1); }                              // meet you
    else if (x.p === y.p){ if (/^[ptkbdg]$/.test(x.p) && isV(before) && !VOWEL[before.p][1]) x.p = "Q"; else a.splice(n, 1); }                 // bus stop
    else if (/^[td]$/.test(x.p) && !isV(y)){
      if (!isV(before) && !(before && before.p === "ɹ")){ if (y.p !== "h") a.splice(n, 1); }                                                 // last night
      else if (VOWEL[before.p] && VOWEL[before.p][1] === "ー"){ if (x.p === "d") a.splice(n, 1); }                                            // need to
      else x.p = "Q";                                                                                                                       // that guy
    }
  }
  // t between vowels
  a.forEach((x, n) => {
    const b = a[n-1], c = a[n+1]; if (x.p !== "t" || x.start || !isV(c) || !(isV(b) || b && b.p === "ɹ") || b.p === "ɚ" && !x.end) return;
    if (c.p === "ə" && a[n+2] && a[n+2].p === "n" && !isV(a[n+3]) && !x.end) return;                                                         // important
    if (x.end || /^[əɚɪi]$/.test(c.p) || c.p === "oʊ" && c.end) x.p = "ɾ";
  });

  let out = "", tail = "", small = "";                               // tail: what the last vowel ended in
  const flush = () => { if (small) out += `‹${small}›`; small = ""; };
  const put = (s, t) => { flush(); out += s + (t || ""); tail = t || ""; };
  for (let n = 0; n < a.length; n++){
    const x = a[n], y = a[n+1], z = a[n+2]; let on = "";
    if (x.p === "Q"){ put("ッ"); continue; }
    if (!isV(x)){
      if (x.p === "ɹ" && x.start && isV(y)) small += "ゥ";                // right, not light
      if (y && y.p === "j" && z && /^[uʊə]$/.test(z.p) && GLIDE[x.p]){ put(GLIDE[x.p], z.p === "u" ? "ー" : ""); n += 2; continue; }
      if (!isV(y)){
        const after = isV(a[n-1]), short = after && !tail;
        if (x.p === "n" || x.p === "ŋ" || x.p === "m" && y && /^[pbm]$/.test(y.p)){ put("ン"); tail = "ン"; }
        else if (x.p === "l"){ if (tail !== "ウ") put("ゥ"); tail = "ウ"; }
        else if (x.p === "t" && x.end && after && tail !== "ー") put("ッ");
        else {
          if (x.end && short && (x.p === "ts" || /^(p|k|d|g|tʃ)$/.test(x.p) && x.solo)) put("ッ");
          small += y && y.p === "ɹ" && !x.end && /^[td]$/.test(x.p) ? (x.p === "t" ? "チュ" : "ジュ") : y && y.p === "w" && !x.end && x.p === "t" ? "トゥ" : ALONE[x.p];
        }
        continue;
      }
      on = x.p; n++;
    }
    // a vowel, with the consonant before it if there is one
    const v = a[n], r = a[n+1], rr = a[n+2]; let [row, t] = VOWEL[v.p];
    if (v.p === "ə" && r && r.p === "l" && !isV(rr)) row = "o";                                                                             // people
    else if (v.p === "ə" && r && r.p === "n" && !isV(rr) && /^(s|z|ʃ|ʒ|v|f|t|d|p|b|k|g|tʃ|dʒ)$/.test(on)) row = "u";                                   // listen, station
    else if (v.p === "i" && (isV(r) || v.end && !v.solo)) t = "";                                                                          // idea, city
    else if (v.p === "ɚ" && (!v.end || v.weak && !isV(r))) t = "";                                                                                                // understand
    else if (r && r.p === "ɹ" && !r.start){
      if (/^(ɔ|oʊ|ɑ)$/.test(v.p)) t = "ー";
      if (!isV(rr)){ if (t !== "ー" || v.p === "i") t = (t === "ー" ? "" : t) + "ア"; n++; if (/^(ɔ|oʊ|ɑ)$/.test(v.p)) t = "ー"; else if (v.p === "eɪ") t = "ア"; }
      else if (v.p === "i") t = "";
    }
    const s = v.p === "æ" && /^[kg]$/.test(on) ? (on === "k" ? "キャ" : "ギャ") : ROW[on][row];
    put(s, t);
    if ((v.p === "ɚ" || v.p === "ɝ") && isV(a[n+1])) a.splice(n + 1, 0, {p: "ɹ"});                                                          // after all
  }
  flush();
  return out.replace(/ッッ/g, "ッ");
}
const plain = s => String(s).replace(/[‹›]/g, "");

const api = {say, plain, atoms};
if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Kana = api;
})(typeof window !== "undefined" ? window : globalThis);
