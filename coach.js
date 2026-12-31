"use strict";
/* Pure logic, no DOM: tokenizing, sound-change annotation, aligning Azure results,
   and turning them into Japanese feedback. Works in the browser and in Node (for tests). */
(function (root) {

const norm = w => {
  const NUM = {"0":"zero","1":"one","2":"two","3":"three","4":"four","5":"five","6":"six","7":"seven","8":"eight","9":"nine","10":"ten"};
  const x = String(w).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']/g, "");
  return NUM[x] || x;
};

/* split a sentence into display tokens; hyphenated words become separate tokens (Azure does the same) */
function tokenize(sentence) {
  const out = [];
  sentence.split(/\s+/).filter(Boolean).forEach(chunk => {
    const parts = chunk.split(/(?<=-)/);           // keep the hyphen on the left part for display
    parts.forEach(p => { const n = norm(p); if (n) out.push({raw: p, n, pause: /[,.;:!?—]["')\]]*$/.test(p)}); });
  });
  return out;
}

/* ---------- sound-change rules ---------- */
const VOWEL = /^[aeiou]/;
const startsVowelSound = w => {
  if (/^(u[nsr]i|use|usu|uni|one|once|eu|ewe)/.test(w)) return false;        // use, unit, one → consonant sound
  if (/^(hour|honest|honor|heir)/.test(w)) return true;
  return VOWEL.test(w);
};
const endsConsonantSound = w => {
  if (/^(the|be|he|she|we|me|see|free|tree|three|agree)$/.test(w)) return false;
  if (/[aeiouwy]$/.test(w)) return /[^aeiou]e$/.test(w) && w.length > 2;  // make, like, have: silent e
  if (/'s$|'d$|'ll$|'ve$|'re$|'m$|n't$/.test(w)) return true;
  return true;
};
const lastConsonant = w => { const m = w.replace(/e$/, "").replace(/'/g, "").match(/[bcdfghjklmnpqrstvxz]+$/); return m ? m[0] : ""; };

const WEAK = {
  a:"ア（ə）", an:"アン", the:"ザ/ダ（ðə）", to:"タ", for:"ファ", of:"ア/ヴ", and:"ン", or:"アー",
  but:"バッ", at:"アッ", from:"フラム", as:"アズ", than:"ザン", can:"クン", could:"クッ", would:"ウッ",
  should:"シュッ", will:"ウル", have:"ァヴ", has:"ァズ", had:"ァッ", was:"ワズ", were:"ワー", are:"ア",
  am:"ム", do:"ドゥ", does:"ダズ", you:"ヤ", your:"ヤー", them:"アム", him:"イム", her:"アー", his:"イズ",
  us:"アス", some:"スム", there:"ザー", been:"ビン", be:"ビ", just:"ジャス", that:"ザッ"
};
const PRONOUN = /^(i|you|we|they|he|she|it|who|should|could|would|must|might|may)$/;
function isWeak(toks, i) {
  const t = toks[i], n = t.n, next = toks[i+1];
  if (!WEAK[n] || !next || t.pause) return false;                        // stressed at the end of a phrase
  if (/^(have|has|had)$/.test(n)) return i > 0 && PRONOUN.test(toks[i-1].n);
  if (/^(do|does)$/.test(n)) return /^(you|we|they|i|he|she|it)$/.test(next.n);
  if (n === "that") return false;                                         // too ambiguous (demonstrative vs. conjunction)
  if (n === "there") return /^(is|are|was|were|'s)$/.test(next.n);
  if (n === "can" || n === "just") return true;
  return true;
}

const REDUCTIONS = [
  [["want","to"], "wanna", "ワナ"], [["going","to"], "gonna", "ガナ"], [["got","to"], "gotta", "ガラ"],
  [["have","to"], "hafta", "ハフタ"], [["has","to"], "hasta", "ハスタ"], [["kind","of"], "kinda", "カインダ"],
  [["sort","of"], "sorta", "ソーラ"], [["out","of"], "outta", "アウラ"], [["a","lot","of"], "alotta", "アラーラ"],
  [["lot","of"], "lotta", "ラーラ"], [["let","me"], "lemme", "レミ"], [["give","me"], "gimme", "ギミ"],
  [["don't","know"], "dunno", "ダノウ"], [["what","do","you"], "whaddaya", "ワダヤ"], [["what","are","you"], "whatcha", "ワチャ"],
  [["did","you"], "didja", "ディジュ"], [["would","you"], "wouldja", "ウッジュ"], [["could","you"], "couldja", "クッジュ"],
  [["don't","you"], "doncha", "ドンチュ"], [["got","you"], "gotcha", "ガチャ"], [["used","to"], "useta", "ユースタ"],
  [["supposed","to"], "sposta", "スポウスタ"], [["should","have"], "should've", "シュダヴ"], [["could","have"], "could've", "クダヴ"],
  [["would","have"], "would've", "ウダヴ"], [["must","have"], "must've", "マスタヴ"], [["a","little"], "a liddle", "アリル"], [["out","here"], "out‿here", "アウリア"]
];

/* "going to" is gonna, and "have got to" is gotta, only before a verb: "going to eat", not "going to Kyoto" or
   "got to the station". Verbs are listed because a missed gonna does no harm, while a false one teaches a mistake. */
const VERBS = new Set(`accept achieve act add admit adopt affect afford agree aim allow announce answer apologize appear apply appreciate
  approach argue arrange arrive ask assume attack attend avoid bake be beat become beg begin believe bet blame blow book borrow bother break
  bring build burn buy calculate call calm cancel care carry catch cause celebrate change charge chat check cheer choose clean clear climb
  close collect come compare complain complete concentrate confirm connect consider contact continue contribute control convince cook cost
  count cover crash create cross cry cut dance deal decide decorate defend delay deliver demand deny depend describe deserve design destroy
  develop die dig disappear disappoint discover discuss divide do double doubt drag draw dream dress drink drive drop earn eat edit
  email embarrass encourage end enjoy enter escape examine exist expand expect experience explain explore express face fail fall feed feel
  fight figure file fill find finish fire fit fix fly focus fold follow force forget forgive form freeze gain gather get give go grab graduate
  grow guess guide handle hang happen hate have head heal hear help hide hike hire hit hold hope host hurry hurt ignore imagine improve include
  increase inform introduce invest invite involve join judge jump keep kick kill kiss knock know land last laugh launch lead learn leave lend
  let lie lift like limit listen live lock look lose love lower make manage mark marry match matter mean measure meet mention mess mind miss mix
  move need notice obtain occur offer open operate order organize own pack paint park participate pass pay perform persuade pick play please
  point post pour practice pray predict prefer prep prepare present press pretend prevent print produce promise propose protect prove provide
  publish pull purchase push put quit rain raise reach react read realize rebuild receive recognize recommend record recover reduce refuse
  regret relax release rely remain remember remind remove rent repair repeat replace reply report represent request require research reserve
  resign respect respond rest result retire return reveal review ride ring rise risk roll ruin run rush save say schedule scream search see
  seem select sell send separate serve set settle shake share shine shoot shop shout show shut sign sing sit skip slip slow smell smile smoke
  snow solve sort sound speak spend split spread stand start stay steal stick stop stress stretch struggle study submit succeed suffer suggest
  suit supply support suppose surprise survive swim switch take talk taste teach tear tell test thank think throw tidy tie touch train transfer
  translate travel treat trust try turn type understand update upgrade use vary visit vote wait wake walk want warm warn wash watch water wear
  win wish wonder worry wrap write yell`.split(/\s+/));
/* these are just as often nouns ("going to work" = commuting), so they need a word that shows they are verbs */
const VERB_IF = {
  work: /^(on|with|out|for|as|from|through|towards?|around|hard|harder|backwards?|together|remotely|overtime|well|fine|less|more|longer|it|things|something)$/,
  sleep: /^(in|on|over|well|better|less|more|longer|for|like|all|through|here|there)$/,
  practice: /^(a|the|my|your|his|her|our|their|it|this|that|these|some|more|\w+ing)$/,
  waste: /^(a|the|my|your|our|any|another|more|time|money|food|energy|it|this|that)$/,
  plan: /^(a|an|the|my|your|our|it|this|that|some|something|for|on|to|ahead|out)$/
};
const ADVERB = /^(not|never|always|just|also|still|even|soon|\w+ly)$/;
function verbAt(toks, i) {
  while (toks[i] && !toks[i-1].pause && ADVERB.test(toks[i].n) && toks[i+1]) i++;
  const t = toks[i];
  if (!t || toks[i-1].pause || /^[^A-Za-z]*[A-Z]/.test(t.raw)) return false;      // end of the phrase, or a name
  if (VERB_IF[t.n]) return !t.pause && !!toks[i+1] && VERB_IF[t.n].test(toks[i+1].n);
  return VERBS.has(t.n) || /.{3}(ize|ify)$/.test(t.n);
}
function haveBefore(toks, i) {
  while (i > 0 && ADVERB.test(toks[i].n)) i--;
  return i >= 0 && !toks[i].pause && /^(have|has)$|'(ve|s)$/.test(toks[i].n);
}

/* returns an array of marks: {type, i, j, label, reading, tip} — i..j are token indexes */
function annotate(toks) {
  const marks = [], used = new Set();
  for (let i = 0; i < toks.length; i++) {
    if (used.has(i)) continue;
    for (const [seq, spelled, reading] of REDUCTIONS) {
      if (seq.every((w, k) => toks[i+k] && toks[i+k].n === w) && !seq.slice(0, -1).some((_, k) => toks[i+k].pause)) {
        if (/^(gonna|gotta)$/.test(spelled) && !verbAt(toks, i+2)) continue;
        if (spelled === "gotta" && !haveBefore(toks, i-1)) continue;                 // "I got to meet her" = had the chance
        const j = i + seq.length - 1;
        marks.push({type:"reduce", i, j, label:`${seq.join(" ")} → ${spelled}`, reading,
          tip:`2語をまとめて「${reading}」のように短く言う`});
        for (let k = i; k <= j; k++) used.add(k);
        break;
      }
    }
  }
  for (let i = 0; i < toks.length; i++) {
    if (!used.has(i) && isWeak(toks, i)) {
      marks.push({type:"weak", i, j:i, label:`${toks[i].n}（弱形）`, reading: WEAK[toks[i].n],
        tip:`強く言わず「${WEAK[toks[i].n]}」くらいに短く弱く`});
    }
  }
  for (let i = 0; i < toks.length - 1; i++) {
    const a = toks[i], b = toks[i+1];
    if (a.pause || (used.has(i) && used.has(i+1))) continue;
    const an = a.n.replace(/'/g, ""), bn = b.n;
    const lc = lastConsonant(a.n);
    let m = null;
    if (/^(you|your)$/.test(bn) && /t$/.test(an) && !/^(it)$/.test(an))
      m = {type:"tyou", label:`${a.n} ${bn}（t + y）`, reading:"チュ", tip:"t と you がくっついて「チュ」に（meet you → ミーチュ）"};
    else if (/^(you|your)$/.test(bn) && /d$/.test(an))
      m = {type:"dyou", label:`${a.n} ${bn}（d + y）`, reading:"ジュ", tip:"d と you がくっついて「ジュ」に（did you → ディジュ）"};
    else if (/[aeiour]t$/.test(an) && startsVowelSound(bn))
      m = {type:"flap", label:`${a.n}‿${bn}（t → ら行）`, reading:"", tip:"母音にはさまれた t は軽い「ら行」の音に（get it → ゲリッ、a lot of → アラーラ）"};
    else if (/^(him|her|his|have|has|had)$/.test(bn) && isWeak(toks, i+1) && endsConsonantSound(an))
      m = {type:"hdrop", label:`${a.n}‿${bn}（h が落ちる）`, reading:"", tip:"h を言わずに前の語とつなげる（tell him → テリム）"};
    else if (endsConsonantSound(an) && startsVowelSound(bn))
      m = {type:"link", label:`${a.n}‿${bn}`, reading:"", tip:"前の語の最後の子音を次の母音にくっつけて1語のように（check it out → チェキラウ）"};
    else if (/[bcdfgklmnpsvxz][td]$/.test(an) && !startsVowelSound(bn) && !/^h/.test(bn))
      m = {type:"elide", label:`${a.n.replace(/([td])$/, "($1)")} ${bn}`, reading:"", tip:"子音にはさまれた t / d はほぼ発音しない（last night → ラスナイ、and then → アンゼン）"};
    else if (lc && bn[0] && lc.slice(-1) === bn[0] && !/^(th|sh|ch|ph)/.test(bn) && !/(th|sh|ch|ph|gh)$/.test(an) && !startsVowelSound(bn))
      m = {type:"double", label:`${a.n}‿${bn}（同じ音）`, reading:"", tip:"同じ子音が続くときは1回だけ発音（bus stop → バストップ）"};
    else if (/t$/.test(an) && !startsVowelSound(bn))
      m = {type:"stopt", label:`${a.n.replace(/t$/, "(t)")} ${bn}`, reading:"", tip:"語末の t は息を止めるだけで破裂させない（that guy → ザッガイ）"};
    if (m) marks.push(Object.assign(m, {i, j:i+1}));
  }
  return marks.sort((x, y) => x.i - y.i || x.j - y.j);
}

/* ---------- Azure response handling ---------- */
function parseAzure(json) {
  const nb = json && json.NBest && json.NBest[0];
  if (!nb) return {ok:false, words:[], scores:null, display:""};
  const pa = nb.PronunciationAssessment || nb;
  const words = (nb.Words || []).map(w => {
    const p = w.PronunciationAssessment || w;
    const fb = p.Feedback && p.Feedback.Prosody || {};
    return {
      word: w.Word, n: norm(w.Word), acc: p.AccuracyScore, err: p.ErrorType || "None",
      off: (w.Offset || 0) / 1e7, dur: (w.Duration || 0) / 1e7,
      breakErr: (fb.Break && fb.Break.ErrorTypes) || [], intoErr: (fb.Intonation && fb.Intonation.ErrorTypes) || [],
      phon: (w.Phonemes || []).map(ph => {
        const q = ph.PronunciationAssessment || ph;
        const o = {p: ph.Phoneme, acc: q.AccuracyScore};
        const nb = q.NBestPhonemes || ph.NBestPhonemes;            // what it actually sounded like (en-US only)
        if (Array.isArray(nb) && nb.length) o.nb = nb.map(x => ({p: x.Phoneme, s: x.Score})).filter(x => x.p).sort((a, b) => b.s - a.s);
        return o;
      })
    };
  });
  return {ok:true, display: nb.Display || "", words,
    scores: {pron: pa.PronScore, acc: pa.AccuracyScore, flu: pa.FluencyScore, comp: pa.CompletenessScore, pros: pa.ProsodyScore}};
}

/* map Azure words (minus insertions) onto script tokens by LCS on normalized text */
function align(toks, words) {
  const ref = words.filter(w => w.err !== "Insertion");
  const A = toks.length, B = ref.length;
  const dp = Array.from({length: A+1}, () => new Array(B+1).fill(0));
  for (let i = A-1; i >= 0; i--) for (let j = B-1; j >= 0; j--)
    dp[i][j] = toks[i].n === ref[j].n ? dp[i+1][j+1] + 1 : Math.max(dp[i+1][j], dp[i][j+1]);
  const map = new Array(A).fill(null);
  let i = 0, j = 0;
  while (i < A && j < B) {
    if (toks[i].n === ref[j].n) { map[i] = ref[j]; i++; j++; }
    else if (dp[i+1][j] >= dp[i][j+1]) i++; else j++;
  }
  return {map, insertions: words.filter(w => w.err === "Insertion").map(w => w.word)};
}

/* ---------- phoneme tips (IPA and Azure's SAPI labels) ---------- */
const PH = [
  [/^(θ|th)$/, "th（無声）", "舌先を上の歯に軽く当てて息だけ出す。「ス」にしない"],
  [/^(ð|dh)$/, "th（有声）", "舌先を歯に当てたまま声を出す。「ズ」「ダ」にしない"],
  [/^(ɹ|r)$/, "r", "舌先をどこにも付けず奥に引く。「ら行」にしない"],
  [/^(l)$/, "l", "舌先を上の歯ぐきにしっかり付ける"],
  [/^(v)$/, "v", "上の歯を下唇に当てて声を出す。「ブ」にしない"],
  [/^(f)$/, "f", "上の歯を下唇に当てて息を出す。「フ」にしない"],
  [/^(æ|ae)$/, "æ", "「エ」の口の形で「ア」と言う"],
  [/^(ʌ|ah)$/, "ʌ", "短く軽い「ア」"],
  [/^(ɑ|aa|ɒ)$/, "ɑ", "口を縦に大きく開ける「アー」"],
  [/^(ə|ax)$/, "ə", "力を抜いたあいまいな「ア」。はっきり言いすぎない"],
  [/^(ɪ|ih)$/, "ɪ", "「イ」と「エ」の間の短い音"],
  [/^(i|iy|iː)$/, "iː", "口を横に引いて長めの「イー」"],
  [/^(ʊ|uh)$/, "ʊ", "唇を軽く丸めた短い「ウ」"],
  [/^(u|uw|uː)$/, "uː", "唇を丸めて突き出す「ウー」"],
  [/^(ɝ|ɚ|er)$/, "ɚ", "舌を奥に引いたこもった「アー」"],
  [/^(ŋ|ng)$/, "ng", "鼻に抜くだけ。最後に「グ」を付けない"],
  [/^(w)$/, "w", "唇をしっかり丸めて突き出してから始める"],
  [/^(ʃ|sh)$/, "sh", "唇を丸めて「シュ」"], [/^(s)$/, "s", "舌を歯ぐきに近づけて鋭い息。「シ」にしない"],
  [/^(z)$/, "z", "s の口で声を出す"], [/^(tʃ|ch)$/, "ch", "唇を丸めて「チュ」"], [/^(dʒ|jh)$/, "j", "唇を丸めて「ヂュ」"],
  [/^(t|d|k|g|p|b)$/, "破裂音", "語末に母音（ト・ド・ク）を付け足さない"],
  [/^(eɪ|ey)$/, "eɪ", "「エー」ではなく「エイ」"], [/^(oʊ|ow)$/, "oʊ", "「オー」ではなく「オウ」"],
  [/^(aɪ|ay)$/, "aɪ", "「アイ」の「ア」をはっきり"], [/^(aʊ|aw)$/, "aʊ", "「アウ」と唇を丸めて終わる"]
];
const phTip = p => { for (const [re, name, tip] of PH) if (re.test(p)) return {name, tip}; return {name: p, tip: "この音が崩れています"}; };

/* ---------- comparing with the model voice ---------- */
/* loudness of each word in dB (room noise removed), using the word times Azure returned */
function addLevels(pcm, words, sr) {
  sr = sr || 16000;
  const F = Math.round(sr * 0.02), pow = [];
  for (let i = 0; i + F <= pcm.length; i += F) { let e = 0; for (let k = i; k < i + F; k++) e += pcm[k] * pcm[k]; pow.push(e / F); }
  if (!pow.length) return words;
  const noise = pow.slice().sort((a, b) => a - b)[Math.floor(pow.length * 0.1)];
  words.forEach(w => {
    const a = Math.max(0, Math.floor(w.off * sr)), b = Math.min(pcm.length, Math.floor((w.off + w.dur) * sr));
    if (b - a < sr * 0.02) return;
    let e = 0; for (let k = a; k < b; k++) e += pcm[k] * pcm[k];
    w.db = +(10 * Math.log10(Math.max(e / (b - a) - noise, 1e-9))).toFixed(1);
  });
  return words;
}
/* keep only what judging needs, so a measured model voice can be stored on the device */
function compactRef(res, scale) {
  const x = scale || 1, r3 = v => +(v * x).toFixed(3);
  return {words: res.words.filter(w => w.err !== "Insertion").map(w => ({
    n: w.n, err: w.err, acc: w.acc, off: r3(w.off), dur: r3(w.dur), db: w.db, st: w.st, breakErr: w.breakErr.length ? w.breakErr : [], intoErr: [],
    phon: w.phon.map(q => ({p: q.p, top: q.nb && q.nb[0] ? q.nb[0].p : undefined}))
  }))};
}
const median = a => { const b = a.slice().sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[(n-1)/2] : (b[n/2-1] + b[n/2]) / 2) : null; };
const said = w => w && w.err !== "Omission" && w.dur > 0;
const SCHWA = /^(ə|ɚ|ɝ|ɪ|ʊ|ʌ|ɨ|ɐ|ax|axr|ih|uh|er|ah)$/;
const FULL = /^(i|iː|iy|u|uː|uw|æ|ae|ɑ|ɒ|aa|ɔ|ao|ɛ|eh|eɪ|ey|oʊ|ow|aɪ|ay|aʊ|aw|ɔɪ|oy)$/;
/* lines the model up with the script and works out how much slower or faster the learner spoke overall */
function prepareRef(toks, marks, map, ref) {
  if (!ref || !ref.words || !ref.words.length) return null;
  const rmap = align(toks, ref.words).map;
  if (rmap.filter(said).length < toks.length * 0.7) return null;      // the model itself was not measured well
  const weak = new Set(marks.filter(m => m.type === "weak").map(m => m.i));
  const both = toks.map((t, i) => i).filter(i => said(map[i]) && said(rmap[i]));
  const strong = both.filter(i => !weak.has(i));
  let k = 1;
  if (strong.length >= 3) k = median(strong.map(i => map[i].dur / rmap[i].dur));
  else if (both.length) k = both.reduce((a, i) => a + map[i].dur, 0) / both.reduce((a, i) => a + rmap[i].dur, 0);
  const base = m => median(strong.filter(i => typeof map[i].db === "number" && typeof rmap[i].db === "number").map(i => m[i].db));
  return {map: rmap, weak, tempo: Math.min(1.8, Math.max(0.6, k)), userDb: base(map), refDb: base(rmap)};
}
const r2 = v => v.toFixed(2);
function judgeWeak(f, wa, rw, R) {
  const u = wa.dur / R.tempo, r = rw.dur, target = Math.max(r * 1.4, r + 0.05);
  const loud = typeof wa.db === "number" && typeof rw.db === "number" && R.userDb != null && R.refDb != null
    && (wa.db - R.userDb) - (rw.db - R.refDb) > 6;
  let vowel = null;
  if (wa.phon.length === rw.phon.length) wa.phon.forEach((q, i) => {
    const top = q.nb && q.nb[0] && q.nb[0].p, model = rw.phon[i].top;
    if (!vowel && top && model && FULL.test(top) && SCHWA.test(model)) vowel = top;
  });
  const extra = [loud ? "音が大きめ" : "", vowel ? `母音が「${vowel}」とはっきりしすぎ` : ""].filter(Boolean).join("、");
  const nums = `お手本${r2(r)}秒／あなた${r2(u)}秒`;
  f.unit = "秒"; f.better = "lower"; f.metric = u; f.target = +target.toFixed(2);
  if (u > target) {
    f.status = u > target * 1.3 ? "ng" : "warn";
    f.msg = `お手本の約${(u / r).toFixed(1)}倍の長さ（${nums}）${extra ? "。" + extra : ""}。もっと短く、軽く`;
  } else if (extra) {
    f.status = "warn"; f.metric = null; f.target = undefined;
    f.msg = `長さはお手本どおり。ただ${extra}。力を抜いて小さく`;
  } else { f.status = "ok"; f.msg = `お手本どおりの短さ（${nums}）`; }
}
function judgeJoin(f, m, map, R) {
  const wa = map[m.i], wb = map[m.j], ra = R.map[m.i], rb = R.map[m.j];
  const g = Math.max(0, wb.off - wa.off - wa.dur) / R.tempo, rg = Math.max(0, rb.off - ra.off - ra.dur);
  const refBrk = rb.breakErr.includes("UnexpectedBreak"), brk = wb.breakErr.includes("UnexpectedBreak") && !refBrk;
  const span = (wb.off + wb.dur - wa.off) / R.tempo, rs = rb.off + rb.dur - ra.off;
  f.unit = "秒"; f.better = "lower";
  if (rg > 0.15 || refBrk) { f.status = "info"; f.msg = "お手本もここは区切っているので、判定していません"; return; }
  if (m.type !== "reduce" || g > rg + 0.12) { f.metric = g; f.target = +(rg + 0.07).toFixed(2); }
  if (g > rg + 0.12 || (brk && g > rg + 0.03)) { f.status = "ng"; f.stop = g >= 0.25; f.msg = `語の間で途切れています（お手本${r2(rg)}秒／あなた${r2(g)}秒の間）。止めずにつなげる`; return; }
  if (m.type === "reduce") {
    const target = Math.max(rs * 1.25, rs + 0.06);
    f.metric = span; f.target = +target.toFixed(2);
    if (span > target) { f.status = span > target * 1.2 ? "ng" : "warn"; f.msg = `まだ1語ずつはっきり言っています（お手本${r2(rs)}秒／あなた${r2(span)}秒）。まとめて短く`; }
    else { f.status = "ok"; f.msg = `お手本どおりまとまっています（お手本${r2(rs)}秒／あなた${r2(span)}秒）`; }
    return;
  }
  if (g > rg + 0.07) { f.status = "warn"; f.msg = `少し間があります（お手本${r2(rg)}秒／あなた${r2(g)}秒）。もう一歩つなげる`; return; }
  const hasWeak = R.weak.has(m.i) || R.weak.has(m.j);              // a long weak word is already reported on its own
  if (!hasWeak && span > rs * 1.4 && span > rs + 0.12) {
    f.status = "warn"; f.metric = span; f.target = +Math.max(rs * 1.4, rs + 0.12).toFixed(2);
    f.msg = `間はありませんが、2語がのびています（お手本${r2(rs)}秒／あなた${r2(span)}秒）。1語のつもりで一息に`; return;
  }
  f.status = "ok"; f.msg = "お手本と同じくらい自然につながっています";
}
/* "r sounded like l": only when the learner's best match differs and the model's does not do the same */
function heardAs(q, model) {
  const top = q && q.nb && q.nb[0]; if (!top || !top.p) return null;
  const own = q.nb.find(x => x.p === q.p), a = phTip(q.p), b = phTip(top.p);
  if (top.p === q.p || a.name === b.name || (model && model.top === top.p)) return null;
  return top.s - (own ? own.s : 0) >= 15 ? b.name : null;
}

/* ---------- judging each sentence ---------- */
/* ref (optional): the model voice measured the same way. With it, timing and loudness are judged against
   the model after matching the overall speed; without it, fixed limits are used. */
function judgeSentence(sentence, az, rate, ref) {
  const toks = tokenize(sentence);
  const marks = annotate(toks);
  const {map, insertions} = align(toks, az.words);
  const R = prepareRef(toks, marks, map, ref);
  const slow = 1 / Math.max(0.6, rate || 1);
  const gap = (i, j) => (map[i] && map[j]) ? map[j].off - (map[i].off + map[i].dur) : 0;
  const findings = [];
  const covered = new Set();

  marks.forEach(m => {
    const wa = map[m.i], wb = map[m.j];
    const f = {type: m.type, label: m.label, reading: m.reading, tip: m.tip, i: m.i, j: m.j};
    // a word said very weakly, or merged as in wanna, can look dropped to Azure, so those keep their own message
    if (/^(weak|reduce|tyou|dyou)$/.test(m.type)) for (let k = m.i; k <= m.j; k++) covered.add(k);
    const refOk = R && said(R.map[m.i]) && said(R.map[m.j]);
    if (m.type === "weak" && refOk && said(wa)) judgeWeak(f, wa, R.map[m.i], R);
    else if (m.type === "weak") {
      f.metric = wa && wa.err !== "Omission" ? wa.dur : null; f.target = +(0.30 * slow).toFixed(2); f.unit = "秒"; f.better = "lower";
      if (!wa || wa.err === "Omission") { f.status = "warn"; f.gone = true; f.msg = "聞き取れませんでした。弱くしすぎて消えたか、言えていません"; }
      else if (wa.dur > 0.30 * slow) { f.status = "ng"; f.msg = `強く・長く言いすぎ（${wa.dur.toFixed(2)}秒）。もっと短く、軽く`; }
      else { f.status = "ok"; f.msg = `ちょうどいい短さ（${wa.dur.toFixed(2)}秒）`; }
    } else if (m.type === "elide" || m.type === "stopt") {
      f.status = "info"; f.msg = "ここは音を消してOKなところ";
    } else if (!wa || !wb || wa.err === "Omission" || wb.err === "Omission") {
      const merged = /^(reduce|tyou|dyou)$/.test(m.type);
      f.status = merged ? "warn" : "info"; f.msg = merged ? "どちらかの語が聞き取れず、判定できませんでした" : "語が抜けているので、つながりは判定していません";
    } else if (refOk) {
      judgeJoin(f, m, map, R);
    } else {
      const g = gap(m.i, m.j), brk = wb.breakErr.includes("UnexpectedBreak");
      const span = wb.off + wb.dur - wa.off, words = m.j - m.i + 1;
      if (m.type === "reduce"){ f.metric = span; f.target = +((0.28 * words + 0.05) * slow).toFixed(2); }
      else { f.metric = Math.max(g, 0); f.target = 0.12; }
      f.unit = "秒"; f.better = "lower";
      if (brk || g > 0.12) { f.status = "ng"; f.stop = g >= 0.25 * slow; f.msg = `語の間で途切れています（${Math.max(g, 0).toFixed(2)}秒の間）。止めずにつなげる`; }
      else if (m.type === "reduce" && span > (0.28 * words + 0.05) * slow) { f.status = "ng"; f.msg = `まだ1語ずつはっきり言っています（${span.toFixed(2)}秒）。まとめて短く`; }
      else { f.status = "ok"; f.msg = "自然につながっています"; }
    }
    findings.push(f);
  });

  toks.forEach((t, i) => {
    const w = map[i];
    if (!w || w.err === "Omission") {
      if (!covered.has(i)) findings.push({type:"omit", i, j:i, label: t.n, status:"ng", msg:"抜けています（聞き取れませんでした）", tip:"お手本から遅れすぎていないか、聞き返してみましょう"});
      return;
    }
    if (w.err === "Mispronunciation" || w.acc < 70) {
      const rw = R && R.map[i];
      if (rw && typeof rw.acc === "number" && rw.acc < 80 && w.acc >= rw.acc - 10) {      // the scorer is harsh on this word even for the model
        findings.push({type:"pron", i, j:i, label: t.n, status:"info", msg:`お手本の声でも${Math.round(rw.acc)}点の語なので、判定していません`, tip:""});
        return;
      }
      const worst = (w.phon || []).filter(p => typeof p.acc === "number").sort((a, b) => a.acc - b.acc)[0];
      const tip = worst ? phTip(worst.p) : null;
      const like = worst ? heardAs(worst, rw && rw.phon.length === w.phon.length ? rw.phon[w.phon.indexOf(worst)] : null) : null;
      findings.push({type:"pron", i, j:i, label: t.n, status: w.acc < 50 ? "ng" : "warn", ph: tip ? tip.name : "", like: like || "", metric: w.acc, target: 70, unit: "点", better: "higher",
        msg: `発音 ${Math.round(w.acc)}点` + (tip ? `：特に「${tip.name}」の音（${Math.round(worst.acc)}点${like ? `・「${like}」に近く聞こえます` : ""}）` : ""),
        tip: tip ? tip.tip : "お手本をよく聞いてまねしましょう"});
    }
  });
  // stopping inside a phrase, wherever it is (the marks above only look at places that should link)
  for (let i = 0; i < toks.length - 1; i++) {
    if (toks[i].pause || !said(map[i]) || !said(map[i+1])) continue;
    const u = gap(i, i+1) / (R ? R.tempo : slow), ra = R && R.map[i], rb = R && R.map[i+1];
    if (u < 0.25 || (R && !(said(ra) && said(rb)))) continue;
    const r = R ? Math.max(0, rb.off - ra.off - ra.dur) : 0;
    if (r > 0.15 || findings.some(f => f.i <= i && f.j > i && f.status === "ng")) continue;      // the model stops too, or already reported
    findings.push({type:"stop", i, j:i+1, label:`${toks[i].n} / ${toks[i+1].n}`, status: u >= 0.5 ? "ng" : "warn", metric: u, target: 0.25, unit:"秒", better:"lower",
      msg:`文の途中で${r2(u)}秒止まっています${R ? `（お手本${r2(r)}秒）` : ""}`, tip:"止まるのはカンマや文の切れ目だけ。次の語が出てこないときは、短いかたまりごとに覚えてから言う"});
  }
  if (insertions.length) findings.push({type:"insert", i:-1, j:-1, label: insertions.join(", "), status:"warn", msg:"お手本にない語が入っています", tip:"言い直しや「ア」などの付け足しに注意"});
  const mono = az.words.filter(w => w.intoErr.includes("Monotone")).length;
  const tone = R ? judgeTone(toks, map, R.map) : null;
  if (tone) findings.push(...tone.findings);
  if (!(tone && tone.findings.length) && mono >= Math.max(2, az.words.length / 3)) findings.push({type:"tone", i:-1, j:-1, label:"抑揚", status:"warn", msg:"抑揚が平坦です", tip:"大事な語（名詞・動詞）を高く長く、それ以外を低く短く"});

  addChunk(toks, marks, findings);
  const order = {ng:0, warn:1, ok:2, info:3};
  findings.sort((a, b) => order[a.status] - order[b.status] || a.i - b.i);
  // how far each word is behind the model, on each one's own clock; follow() lines the clocks up
  const times = m => toks.map((t, i) => said(m[i]) ? [+m[i].off.toFixed(2), +(m[i].off + m[i].dur).toFixed(2)] : null);
  const lags = R ? toks.map((t, i) => said(map[i]) && said(R.map[i]) ? +(map[i].off - R.map[i].off).toFixed(2) : null) : null;
  return {toks, marks, map, findings, scores: az.scores, byModel: !!R, mt: R ? times(R.map) : null, ut: times(map), tempo: R ? +R.tempo.toFixed(2) : null, lags, pitch: tone ? tone.pitch : null};
}

/* ---------- what to say instead ---------- */
/* Adds to each finding the words to practise as one piece: a–b are token indexes, chunk is their text. */
function addChunk(toks, marks, findings) {
  const weak = new Set(marks.filter(m => m.type === "weak").map(m => m.i));
  const joined = i => marks.some(m => m.j === i + 1 && m.i === i && !/^(weak|reduce)$/.test(m.type));      // word i runs into the next one
  findings.forEach(f => {
    if (f.i < 0 || !(f.status === "ng" || f.status === "warn")) return;
    let a = f.i, b = f.j;
    if (f.type === "weak"){ if (toks[b+1] && !toks[b].pause) b++; if (a > 0 && joined(a - 1)) a--; }
    else if (f.type === "omit" && toks[b+1] && joined(b)) b++;
    else if (f.type === "stop" || f.stop) for (let n = 0; n < 2 && weak.has(b) && toks[b+1] && !toks[b].pause; n++) b++;      // "way to learn", not "way to"
    f.a = a; f.b = b; f.chunk = textOf(toks, a, b);
  });
}
const textOf = (toks, a, b) => toks.slice(a, b + 1).map(t => t.raw).join(" ").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
/* Where to cut the sound for one finding, in seconds from the start of the sentence. s.mt and s.ut are the times of each word in
   the model and in the learner's recording.
   model, own: the place itself, with a word on each side when it was dropped or when the melody matters.
   steps: the same place built up from its end ("the menu", "at the menu", "look at the menu"), from the model. */
function pieces(s, f) {
  if (!s.mt || f.i < 0) return null;
  const t = tokenize(s.en), mt = s.mt, ut = s.ut || [], len = s.b - s.a, a0 = f.a == null ? f.i : f.a, b0 = f.b == null ? f.j : f.b;
  const wide = f.type === "omit" || f.gone || f.type === "tone", a = wide ? Math.max(0, a0 - 1) : a0, b = wide ? Math.min(t.length - 1, b0 + 1) : b0;
  const edge = (x, y) => [Math.max(0, +(x - 0.05).toFixed(3)), +(y + 0.1).toFixed(3)];
  if (!mt[a] || !mt[b] || mt[b][1] <= mt[a][0]) return null;
  let from = 0, to = len, own = null;                                     // a missing word: from the last one said to the next one said
  if (ut[a]) from = ut[a][0]; else for (let i = a - 1; i >= 0; i--) if (ut[i]){ from = ut[i][1]; break; }
  if (ut[b]) to = ut[b][1]; else for (let i = b + 1; i < ut.length; i++) if (ut[i]){ to = ut[i][0]; break; }
  if (ut.some(Boolean) && to - from >= 0.1) own = edge(from, Math.min(to, from + 5, len - 0.1));
  let x = a0, y = b0;
  while (y - x < 3 && t[y+1] && !t[y].pause) y++;
  while (y - x < 2 && x > 0 && !t[x-1].pause) x--;
  const n = y - x, starts = n < 3 ? [y, y - 1, x] : [x + Math.round(n * 2 / 3), x + Math.round(n / 3), x];
  const steps = mt[y] ? [...new Set(starts)].filter(i => i >= x && mt[i] && mt[i][0] < mt[y][1]).map(i => ({text: textOf(t, i, y), at: edge(mt[i][0], mt[y][1])})) : [];
  return {model: edge(mt[a][0], mt[b][1]), own, steps: steps.length > 1 ? steps : null};
}
const HOW = {
  link: "前の語の終わりの音を、次の語の頭にくっつける", flap: "t を「ト」と言わず、舌で軽くはじく「ラ行」にする", hdrop: "h は言わずに、前の語とくっつける",
  double: "同じ音は1回だけ。間をあけずに次の語へ", tyou: "t と you を混ぜて「チュ」にする", dyou: "d と you を混ぜて「ジュ」にする",
  weak: "はっきり言わず、次の語のおまけのように小さく短く", reduce: "1語ずつ言わず、ひとまとまりで短く",
  tone: "この語だけ高く長く。前後の語は低く短く", stop: "途中で息を切らず、ひと息で言う", insert: "言い直さずに、そのまま最後まで言い切る"
};
/* {how: what to change in the mouth, drill: how to practise it, build: whether building it up from the end suits it} for one finding */
function howTo(f) {
  const drill = `${f.chunk ? `「${f.chunk}」` : "この部分"}を5回 → 文全体を1回`;
  if (f.type === "pron") return {how: f.tip || "お手本をよく聞いてまねする", drill: "単語だけをお手本のあとに3回 → 文の中で1回"};
  if (f.type === "omit" || f.gone) return f.cause === "late" ? {how: "ここより前で遅れ始めています。言えない語があっても止まらず、お手本について行く", drill: "スピードを0.1×下げて、この文だけ3回"}
    : {how: "まず、お手本のどこにこの語が入っているかを聞き取る。聞こえたら、その音のまま言う", drill, build: true};
  if (f.type === "insert") return {how: HOW.insert, drill: "0.1×遅くして、まちがえても止まらずに3回"};
  if (f.type === "tone") return {how: HOW.tone, drill: `${f.chunk ? `「${f.chunk}」` : "大事な語"}だけを高く3回 → 文全体を1回`};
  return {build: true, how: (f.stop ? HOW.stop + "。" : "") + (HOW[f.type] || f.tip || ""), drill};
}
/* The few places worth fixing first: the worst one of each kind that focus() chose, then the next ones of those kinds, up to 3.
   Returns [{k, f, key}]; places that share words are shown once. */
function picks(sentences, chosen, max) {
  const over = f => typeof f.metric !== "number" || typeof f.target !== "number" ? 0 : f.better === "lower" ? f.metric / Math.max(f.target, 0.05) : (f.target - f.metric) / Math.max(Math.abs(f.target), 1);
  const kinds = (chosen || []).filter(c => c.key !== "pace").map(c => {
    const again = new Set((c.items || []).filter(x => x.again).map(x => `${x.k}|${x.label}`)), list = [];
    sentences.forEach((s, k) => s.findings.forEach(f => { if ((f.status === "ng" || f.status === "warn") && focusKey(f) === c.key) list.push({k, f, key: c.key, again: again.has(`${k}|${f.label}`)}); }));
    return list.sort((x, y) => y.again - x.again || (y.f.status === "ng") - (x.f.status === "ng") || over(y.f) - over(x.f));
  });
  const out = [], room = (max || 3) - ((chosen || []).some(c => c.key === "pace") ? 1 : 0), from = f => f.a == null ? f.i : f.a, to = f => f.b == null ? f.j : f.b;
  for (let n = 0; out.length < room && kinds.some(l => l.length > n); n++) kinds.forEach(l => {
    const p = l[n]; if (!p || out.length >= room || out.some(q => q.k === p.k && p.f.i >= 0 && q.f.i >= 0 && from(p.f) <= to(q.f) && from(q.f) <= to(p.f))) return;
    out.push(p);
  });
  return out;
}

/* ---------- intonation, word by word ---------- */
/* w.st = how high a word goes, in semitones above the middle of the speaker's own voice in that sentence (Material.addPitch).
   Takes the up to 3 words the model lifts most and checks that the learner lifts them too; the rest of the melody is
   left alone, since good speakers differ there. Returns {findings, pitch}, or null when too little could be measured. */
const PLAIN = new Set(("i you he she it we they me my its our their this these those is am isn't aren't wasn't in on by with into about if so when while because " +
  "i'm i've i'd i'll you're you've you'd you'll he's he'd he'll she's she'd she'll it's it'd it'll we're we've we'd we'll they're they've they'd they'll that's there's").split(" "));
function judgeTone(toks, map, refMap) {
  const small = i => !!WEAK[toks[i].n] || PLAIN.has(toks[i].n);        // a rise on "it" or "the" is not worth practising
  const st = w => w && w.err !== "Omission" && typeof w.st === "number" ? w.st : null;
  const m = toks.map((t, i) => st(refMap[i])), s = toks.map((t, i) => st(map[i]));
  const both = toks.map((t, i) => i).filter(i => m[i] != null && s[i] != null);
  if (both.length < 3 || both.length * 2 < toks.length) return null;
  const near = i => [i - 1, i + 1].filter(k => toks[k] && !small(k)).map(k => m[k]).filter(v => v != null);
  const up = both.filter(i => m[i] >= 2.5 && !small(i) && near(i).every(v => m[i] >= v)).sort((a, b) => m[b] - m[a]).slice(0, 3).sort((a, b) => a - b);
  const findings = up.map(i => {
    const f = {type:"tone", i, j:i, label: `${toks[i].n} ↗`, metric: s[i], target: +(m[i] * 0.4).toFixed(1), unit:"半音", better:"higher", status:"ok", msg:"お手本と同じように声が上がっています", tip:""};
    if (m[i] - s[i] >= 3 && s[i] < m[i] * 0.4) {
      f.status = "warn"; f.msg = s[i] <= -1 ? "お手本はここで声が上がりますが、下がっています" : "お手本はここで声が上がりますが、平らなままです";
      f.tip = "この語だけ、やりすぎと思うくらい高く長く言う。前後の語は低いまま";
    }
    return f;
  });
  return {findings, pitch: {m, s}};
}

/* how far the learner's voice moves up and down compared with the model's, 1 = just as much. The middle of the sentences. */
function liveliness(sentences) {
  const sd = v => { const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };
  const r = sentences.map(s => {
    const p = s.pitch ? s.pitch.m.map((m, i) => [m, s.pitch.s[i]]).filter(x => x[0] != null && x[1] != null) : [];
    return p.length >= 4 && sd(p.map(x => x[0])) > 0.5 ? sd(p.map(x => x[1])) / sd(p.map(x => x[0])) : null;
  }).filter(v => v != null);
  return r.length ? +median(r).toFixed(2) : null;
}

/* ---------- keeping up with the model ---------- */
/* sentences: [{en, lags, shift, findings}], shift = seconds to add to lags (start of the learner's clip minus start of the
   model's). Where shadowing breaks down shows what was not heard, so each dropped word gets a likely cause.
   Returns {avg, worst} in seconds; avg includes the delay of the earphones, so only changes in it are meaningful. */
function follow(sentences) {
  const L = sentences.map(s => s.lags && typeof s.shift === "number" ? s.lags.map(v => v == null ? null : v + s.shift) : []);
  const all = L.flat().filter(v => v != null);
  if (all.length < 6) return null;
  const avg = median(all);
  let worst = null;
  L.forEach((a, k) => {
    const known = a.map((v, i) => ({v, i})).filter(x => x.v != null);
    for (let n = 0; n + 1 < known.length; n++) {
      const v = Math.min(known[n].v, known[n+1].v);                 // two words in a row, so one mismeasured word does not count
      if (v < avg + 0.5 || (worst && v <= worst.v)) continue;
      let m = n; while (m > 0 && known[m-1].v > avg + 0.25) m--;
      worst = {k, i: known[m].i, v: +v.toFixed(1), word: tokenize(sentences[k].en)[known[m].i].n};
    }
  });
  sentences.forEach((s, k) => s.findings.filter(f => f.type === "omit" || f.gone).forEach(f => {
    if (!L[k].length) return;
    let prev = null; for (let i = f.i - 1; i >= 0 && prev == null; i--) prev = L[k][i];
    if (prev == null && k) prev = L[k-1].filter(v => v != null).pop();
    if (prev != null && prev >= avg + 0.4) {
      f.cause = "late"; f.msg = `${f.gone ? "聞き取れませんでした" : "抜けています"}。直前で遅れが${prev.toFixed(1)}秒に広がっていて、追いつけなくなったようです`;
      f.tip = "スピードを0.1×下げて、その文だけをくり返す。遅れずに言えたら元の速さへ";
    } else if (f.gone) {
      f.cause = "weak"; f.tip = "お手本のこの文だけを聞いて、この語がどんな音になっているか探す。聞こえたら、消さずに小さく言う";
    } else if (WEAK[f.label]) {
      f.cause = "weak"; f.msg = "抜けています。弱く短く読まれる語なので、聞こえていない可能性があります";
      f.tip = "お手本のこの文だけを聞いて、この語がどんな音になっているか探す";
    } else {
      f.cause = "heard"; f.msg = "抜けています。遅れてはいないので、聞き取れなかったか、言い慣れていない語のようです";
      f.tip = "意味と発音を確かめてから、英文を隠してその文をもう一度聞く";
    }
  }));
  return {avg: +avg.toFixed(1), worst};
}
/* up to 3 sound changes done as well as the model, the harder kinds first, one per sentence where possible */
function good(sentences) {
  const RANK = {reduce: 4, tyou: 3, dyou: 3, flap: 3, hdrop: 3, tone: 3, link: 2, double: 2, weak: 1}, all = [];
  sentences.forEach((s, k) => s.byModel && s.findings.forEach(f => { if (f.status === "ok" && RANK[f.type]) all.push({k, i: f.i, j: f.j, label: f.label, type: f.type, r: RANK[f.type]}); }));
  all.sort((a, b) => b.r - a.r || a.k - b.k);
  const out = [];
  for (const fresh of [true, false]) all.forEach(x => { if (out.length < 3 && !out.includes(x) && !(fresh && out.some(o => o.k === x.k || o.label === x.label))) out.push(x); });
  return out.map(({k, label, type}) => ({k, label, type}));
}

/* ---------- what to work on first ---------- */
/* Weights follow research on what matters for listening and for being understood (sources in CLAUDE.md).
   kind: what it helps. why: shown to the learner. */
const FOCUS = {
  sound: {w:5, kind:"通じやすさ", title:"意味が変わりやすい音（l と r、v と b など）", why:"日本人の英語が通じにくくなる原因として、研究で確かめられている音です。ほかの発音より先に直す価値があります。", how:"その単語だけをお手本のあとに3回。口の形を変えてから、文に戻す"},
  omit:  {w:5, kind:"聞き取り", title:"抜けた語", why:"抜けるのは、聞き取れていないか、追いつけていない語です。聞き取りの弱点がそのまま出ます。", how:"その文だけを、英文を見ながら3回聞く。次に英文を隠して、抜けた語が聞こえるか確かめる"},
  stop:  {w:4, kind:"話す流れ", title:"文の途中で止まる", why:"文の途中で止まる回数は、流ちょうに聞こえるかどうかといちばん強く関係します。", how:"止まった所の前後3〜4語を、1つのかたまりとして5回言ってから、文全体へ"},
  pace:  {w:4, kind:"通じやすさ", title:"話す速さ", why:"話す速さは、聞き手のわかりやすさといちばん強く関係します。", how:"スピードを下げて、お手本とぴったり重なる速さから始める。重なったら0.05×ずつ上げる"},
  link:  {w:3, kind:"聞き取り", title:"つながる音・短くなる音", why:"日本人は、知っている単語でも、つながると聞き取りにくくなります。つながった音のまま覚えるのが目的です。", how:"2語を1語のつもりで5回。そのあとお手本を聞いて、同じ音に聞こえるか確かめる"},
  weak:  {w:3, kind:"聞き取り", title:"弱く読む語（to、of など）", why:"日本人は、弱く読まれる短い語を聞き落としやすいことがわかっています。弱い音のまま覚えるのが目的です。", how:"強い語だけを手をたたきながら言う。弱い語は、そのすき間に小さく入れる"},
  tone:  {w:3, kind:"通じやすさ", title:"抑揚", why:"強弱と高低があると、大事な語が聞き手に伝わりやすくなります。", how:"↗の語だけ、やりすぎと思うくらい高く長く言う。前後の語は低く短く"},
  pron:  {w:2, kind:"通じやすさ", title:"そのほかの発音", why:"上のものより影響は小さめです。余裕が出てきたら直しましょう。", how:"単語だけをお手本のあとに3回、それから文の中で"},
  th:    {w:1, kind:"通じやすさ", title:"th の音", why:"th は、少しずれても意味が伝わりやすい音です。後回しでかまいません。", how:"舌先を歯に軽く当てて、息や声を出す"}
};
function focusKey(f) {
  if (f.type === "pron") {
    const pair = [f.ph, f.like].sort().join("|");
    return /^[lrv]$/.test(f.ph) || pair === "s|sh" || (f.ph === "破裂音" && f.like === "v") ? "sound" : /^th/.test(f.ph || "") ? "th" : "pron";
  }
  if (f.type === "omit" || f.type === "stop" || f.type === "weak" || f.type === "tone") return f.type;
  if (f.type === "insert") return "stop";                            // restarts and fillers break the flow the same way
  return f.stop ? "stop" : "link";
}
/* sentences: [{findings, tempo}]; often(k, f) says whether the learner keeps missing this one. Returns at most 3, most important first. */
function focus(sentences, often) {
  const by = {};
  sentences.forEach((s, k) => s.findings.forEach(f => {
    if (f.status !== "ng" && f.status !== "warn") return;
    const key = focusKey(f), g = by[key] || (by[key] = {key, sum: 0, items: []}), again = !!(often && often(k, f));
    if (key !== "tone" || !g.items.some(x => x.k === k)) g.sum += (f.status === "ng" ? 2 : 1) * (again ? 1.5 : 1);      // a flat sentence is one problem, however many words it names
    g.items.push({k, label: f.label, again, ng: f.status === "ng", cause: f.cause});
  }));
  const pace = median(sentences.map(s => s.tempo).filter(t => typeof t === "number"));
  if (pace >= 1.25) by.pace = {key: "pace", sum: pace >= 1.5 ? 4 : 2, items: [], pace};
  return Object.values(by).map(g => Object.assign(g, {score: FOCUS[g.key].w * Math.sqrt(g.sum)})).filter(g => g.score > 3)
    .sort((a, b) => b.score - a.score).slice(0, 3)
    .map(g => ({key: g.key, title: FOCUS[g.key].title, kind: FOCUS[g.key].kind, why: FOCUS[g.key].why,
      how: g.key === "omit" && g.items.filter(x => x.cause === "late").length * 2 > g.items.length      // mostly a matter of speed, not of hearing
        ? "遅れて追いつけなくなった所が中心です。スピードを0.1×下げて、遅れずに言えるようにしてから戻す" : FOCUS[g.key].how, count: g.items.length, pace: g.pace,
      items: g.items.sort((a, b) => b.again - a.again || b.ng - a.ng).slice(0, 4).map(({k, label, again}) => ({k, label, again}))}));
}

const api = {focus, picks, howTo, pieces, follow, good, judgeTone, liveliness, norm, tokenize, annotate, parseAzure, align, judgeSentence, phTip, WEAK, addLevels, compactRef};
if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Coach = api;
})(typeof window !== "undefined" ? window : globalThis);
