// What the game says aloud, for the voice recordings. The texts come from index.html itself (I18N and voCut are read
// out of it), so a changed phrase shows up here at once; a phrase with a number in it is listed for the numbers the
// game is likely to reach (LEVELS, COMBOS, COUNTS) and the game skips the part it has no recording for.
//   node tools/voice-lines.mjs          {lang: [texts to record]}: the spoken form, numbers in words, no quotes
//   node tools/voice-lines.mjs --keys   {lang: [[key in voice/index.json, text to record, pack file 0|1], ...]}
//   node tools/voice-lines.mjs --check  compares voice/index.json and the pack files with the list; exit 1 on a gap
import { readFileSync, existsSync, statSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const cut = (re, what) => { const m = html.match(re); if (!m) throw new Error('index.html: cannot find ' + what); return m[1]; };
const I18N = (0, eval)('(' + cut(/const I18N=(\{[\s\S]*?\});\nconst LANGS=/, 'I18N') + ')');
const voCut = (0, eval)('(' + cut(/^const voCut=(.*);$/m, 'voCut') + ')');
const GAME_IDS = [...cut(/const GAMES=\[([\s\S]*?)\n\];/, 'GAMES').matchAll(/\{id:'(\w+)'/g)].map(m => m[1]);

const LEVELS = 30;                        // "Level 7 complete!", "Level 7."
const COMBOS = [3, 5, 10, 15, 20, 25, 30]; // "5 in a row!": the game says it at 3 and at every fifth right answer
const COUNTS = 10;                        // the counting game counts aloud up to ten
const EARLY = 5;                          // levels up to this one go to the first pack file
const TYPES = ['car', 'truck', 'bus', 'tractor'];

// ---- numbers in words: a recorded voice must not guess how "3-деңгей" or "24" is read
const KK1 = ['', 'бір', 'екі', 'үш', 'төрт', 'бес', 'алты', 'жеті', 'сегіз', 'тоғыз'], KK10 = ['', 'он', 'жиырма', 'отыз', 'қырық', 'елу'];
const KKO1 = ['', 'бірінші', 'екінші', 'үшінші', 'төртінші', 'бесінші', 'алтыншы', 'жетінші', 'сегізінші', 'тоғызыншы'];
const KKO10 = ['', 'оныншы', 'жиырмасыншы', 'отызыншы', 'қырқыншы', 'елуінші'];
const RU1 = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять', 'одиннадцать', 'двенадцать',
  'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const RU10 = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят'], RU_ORD_GEN = { 10: 'десятого' };
const EN1 = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN10 = ['', '', 'twenty', 'thirty', 'forty', 'fifty'];
const inRange = n => { if (!(n >= 1 && n <= 59)) throw new Error('no words for the number ' + n); return n; };
const two = (tens, ones, n, sep = ' ') => [tens[Math.floor(n / 10)], ones[n % 10]].filter(Boolean).join(sep);
const NUM = {
  kk: n => two(KK10, KK1, inRange(n)),
  ru: n => inRange(n) < 20 ? RU1[n] : two(RU10, RU1, n),
  en: n => inRange(n) < 20 ? EN1[n] : two(EN10, EN1, n, '-'),
};
const kkOrd = n => inRange(n) % 10 ? two(KK10, KKO1, n) : KKO10[n / 10];

/** The text given to the voice: what a person would read aloud from the game's text. */
function spoken(lang, text, counting) {
  let s = text.replace(/[«“"]([^»”"]*)[»”"]/g, (_, name) => name.replace(/[.!?…]/g, ''));  // «Что дальше?» inside a sentence
  if (lang === 'kk') s = s.replace(/(\d+)-деңгей/g, (_, n) => kkOrd(+n) + ' деңгей');
  if (lang === 'ru') s = s.replace(/до (\d+) уровня/g, (_, n) => { if (!RU_ORD_GEN[n]) throw new Error('no ordinal for ' + n); return 'до ' + RU_ORD_GEN[n] + ' уровня'; });
  s = s.replace(/\d+/g, n => NUM[lang](+n)).trim();
  if (/\d/.test(s)) throw new Error('a number is left in: ' + s);
  s = s[0].toUpperCase() + s.slice(1);
  // counting aloud: Kazakh shares "Бір!" with the countdown of the party games, which is recorded word by word
  if (counting) return s + (lang === 'kk' ? '!' : '.');
  return /[.!?…]$/.test(s) ? s : s + '.';
}

const sentences = text => (text.match(/[^.!?…]+[.!?…]*/g) || []).map(x => x.trim()).filter(Boolean);

/** [[key, text to record, pack file]] of a language, in the order of the pack. */
function units(lang) {
  const T = I18N[lang], out = new Map();
  const add = (file, text, counting) => {
    const key = voCut(text).join('|');
    if (!key) throw new Error('nothing to say in: ' + JSON.stringify(text));
    const had = out.get(key);
    if (had) had[2] = Math.min(had[2], file); else out.set(key, [key, spoken(lang, text, counting), file]);
  };
  const each = (file, text) => sentences(text).forEach(x => add(file, x));  // a line the game glues: its parts are said apart

  add(0, T.title);
  T.games.forEach(g => add(0, g[0]));
  for (const k of ['color', 'shadow', 'big', 'small', 'order', 'desc', 'next', 'gap', 'odd', 'count', 'memory']) add(0, T[k]);
  TYPES.forEach(ty => add(0, T.countT[ty]));
  [...T.praise, ...T.oops].forEach(x => add(0, x));
  // what was wrong with a tapped answer: "This garage is blue. The car is red." is two clips; they came later, so they
  // have a pack file of their own (2) and the first two files stay as they were
  const W = T.why;
  for (const ck of Object.keys(T.col)) { add(2, W.garage(T.col[ck])); add(2, W.car(T.col[ck])); }
  [...Object.values(W.shadowOf), ...Object.values(W.odd)].forEach(x => add(2, x));
  for (const k of ['mirror', 'bigger', 'smaller', 'firstSmall', 'firstBig', 'repeat', 'more', 'fewer', 'together']) add(2, W[k]);
  for (let n = 1; n <= COUNTS; n++) add(0, String(n), true);
  for (let n = 1; n <= LEVELS; n++) { add(n <= EARLY ? 0 : 1, T.levelDone(n)); each(n <= EARLY ? 0 : 1, T.mapSay(n)); }
  COMBOS.forEach(n => add(n <= 5 ? 0 : 1, T.combo(n)));
  for (const k of ['tapGift', 'goOn', 'newCar', 'garage', 'awards']) add(0, T[k]);
  for (const k of ['allCars', 'parade', 'newAward']) add(1, T[k]);
  for (const ty of TYPES) for (const ck of Object.keys(T.col)) add(1, T.vname(ty, T.col[ck]));
  for (const [id, a] of Object.entries(T.ach)) {
    add(1, a[0]);
    if (a[1]) add(1, a[1]);
    else {
      const gi = GAME_IDS.indexOf(id.replace(/^g_/, ''));
      if (gi < 0) throw new Error('an award without a description: ' + id);
      add(1, T.gdesc(T.games[gi][0]));
    }
  }
  return [...out.values()];
}

const all = Object.fromEntries(Object.keys(I18N).map(lang => [lang, units(lang)]));
const mode = process.argv[2];

if (mode === '--keys') {
  console.log(JSON.stringify(all));
} else if (mode === '--check') {
  let bad = 0;
  const file = new URL('voice/index.json', root);
  const packs = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).packs || {} : {};
  for (const [lang, list] of Object.entries(all)) {
    const P = packs[lang];
    if (!P) { console.log(`${lang}: not recorded yet - the device's voice reads it (${list.length} phrases)`); continue; }
    const size = P.files.map(f => { const u = new URL('voice/' + f, root); return existsSync(u) ? statSync(u).size : -1; });
    const missing = list.filter(([key, , f]) => { const c = P.clips[key]; return !c || c[0] !== f || c[1] < 0 || c[2] <= 0 || c[1] + c[2] > size[c[0]]; });
    const stray = Object.keys(P.clips).filter(k => !list.some(([key]) => key === k));
    console.log(`${lang}: ${list.length} phrases, ${missing.length} missing, ${stray.length} stray, files ${size.map(s => s < 0 ? 'ABSENT' : (s / 1e6).toFixed(2) + ' MB').join(' + ')}`);
    missing.slice(0, 8).forEach(([key]) => console.log('   missing:', key));
    stray.slice(0, 8).forEach(k => console.log('   stray:', k));
    if (missing.length || stray.length || size.includes(-1)) bad = 1;
  }
  process.exit(bad);
} else {
  console.log(JSON.stringify(Object.fromEntries(Object.entries(all).map(([lang, list]) => [lang, [...new Set(list.map(u => u[1]))]]))));
}
