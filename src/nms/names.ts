// NMS — names. How a place or a road is written in a language, and how the same road written in different languages is recognised as one.
//
//   • pickName: the name of a feature in the interface language, with the name in the place's own language beside it where that is different.
//   • roadKey: a road name reduced to what it is called (base), which section of it (段 / Section 3) and which lane or alley of it (巷 / 弄).
//     “Zhongxiao E Rd Sec 3”, “Section 3, Zhongxiao East Road”, “忠孝東路三段” and “忠孝东路三段” all give base × section 3 once their names are known
//     in both scripts, so the same stretch of road is found whichever way it was asked for.
//   • parseStreetQuery: splits what a person typed into the road and the place it is in (台北市 | 忠孝東路 | 3).
import { asHans, asHant, cjkPattern, fold, hasCJK } from './script';

export type Tags = Record<string, string>;
export type NameLang = 'en' | 'zh-Hans' | 'zh-Hant';

// ---- names of a feature ----------------------------------------------------------------------------------------------------------------

const isLatinName = (s: string) => /[A-Za-z\u00c0-\u024f]/.test(s) && !hasCJK(s);

/** The name of a feature in a language. The first name there is wins, and the local name is the last resort, so nothing is left without a label. */
export function pickName(t: Tags, lang: NameLang): string {
  const local = t.name ?? '';
  if (lang === 'zh-Hans') {
    const n = t['name:zh-Hans'] || t['name:zh-CN'] || t['name:zh-Hant'] || t['name:zh-TW'] || t['name:zh'] || (hasCJK(local) ? local : '');
    if (n) return asHans(n);
    return t['name:en'] || t.int_name || t['name:latin'] || local;
  }
  if (lang === 'zh-Hant') {
    const n = t['name:zh-Hant'] || t['name:zh-TW'] || t['name:zh-HK'] || t['name:zh-Hans'] || t['name:zh-CN'] || t['name:zh'] || (hasCJK(local) ? local : '');
    if (n) return asHant(n);
    return t['name:en'] || t.int_name || t['name:latin'] || local;
  }
  return t['name:en'] || t.int_name || t['name:latin'] || (isLatinName(local) ? local : '') || t['name:pinyin'] || t['name:zh_pinyin'] || local;
}

/** The name in the place's own language, when it is not the one already shown (the second line of a label). */
export function localName(t: Tags, shown: string): string {
  const n = t.name ?? '';
  if (!n || fold(n) === fold(shown)) return '';
  return n;
}

// ---- reading a road name ---------------------------------------------------------------------------------------------------------------

const CN_DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** 三 → 3, 十一 → 11, 二十 → 20, 一百零五 → 105, "12" → 12. */
export function cnNumber(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s);
  let total = 0, cur = 0, seen = false;
  for (const ch of s) {
    if (ch in CN_DIGIT) { cur = CN_DIGIT[ch]; seen = true; }
    else if (ch === '十') { total += (cur || 1) * 10; cur = 0; seen = true; }
    else if (ch === '百') { total += (cur || 1) * 100; cur = 0; seen = true; }
    else return null;
  }
  return seen ? total + cur : null;
}

const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12 };

/** Words of a road name that mean the same written short or long, in the languages that abbreviate. */
const CANON: Record<string, string> = {
  e: 'east', w: 'west', n: 'north', s: 'south', ne: 'northeast', nw: 'northwest', se: 'southeast', sw: 'southwest',
  rd: 'road', st: 'street', ave: 'avenue', av: 'avenue', blvd: 'boulevard', bvd: 'boulevard', dr: 'drive', ln: 'lane', hwy: 'highway', pkwy: 'parkway', ct: 'court', pl: 'place',
  sq: 'square', ter: 'terrace', terr: 'terrace', cir: 'circle', expy: 'expressway', fwy: 'freeway', aly: 'alley', mt: 'mount', ft: 'fort', str: 'strasse', strasse: 'strasse',
  bd: 'boulevard', bld: 'boulevard', chem: 'chemin', fg: 'faubourg', ul: 'ulitsa', pr: 'prospekt', pl_: 'ploshchad',
  jl: 'jalan', jln: 'jalan', gg: 'gang', 'tn': 'taman',
};
/** The words that make a name the name of a road, in many languages. */
const ROAD_WORDS = new Set([
  'road', 'street', 'avenue', 'boulevard', 'drive', 'lane', 'highway', 'parkway', 'court', 'place', 'square', 'terrace', 'circle', 'expressway', 'freeway', 'alley', 'way', 'trail', 'path', 'crescent', 'close', 'row', 'walk', 'mall', 'bridge', 'quay', 'broadway', 'turnpike', 'bypass', 'pike', 'promenade',
  'rue', 'chemin', 'allee', 'impasse', 'quai', 'cours', 'passage', 'ruelle', 'faubourg', 'route', 'voie',
  'calle', 'avenida', 'paseo', 'carrera', 'camino', 'carretera', 'plaza', 'callejon', 'rambla', 'travesia', 'ronda', 'rua', 'travessa', 'estrada', 'largo', 'alameda', 'praca',
  'strasse', 'weg', 'allee_', 'gasse', 'platz', 'ring', 'damm', 'ufer', 'chaussee', 'steig', 'pfad',
  'via', 'viale', 'corso', 'piazza', 'vicolo', 'strada', 'lungomare', 'piazzale', 'largo_',
  'straat', 'laan', 'plein', 'gracht', 'kade', 'steeg', 'weg_',
  'ulitsa', 'prospekt', 'pereulok', 'shosse', 'ploshchad', 'bulvar', 'naberezhnaya', 'ulica', 'aleja', 'plac', 'ulice', 'namesti', 'utca', 'ut', 'ter_', 'gata', 'vagen', 'vej', 'gade', 'vei', 'gaten', 'katu', 'tie',
  'cadde', 'caddesi', 'sokak', 'jalan', 'jl', 'duong', 'pho', 'soi', 'thanon', 'khaya', 'dori', 'dori_', 'tori', 'gil', 'ro', 'daero', 'doro',
  'shari', 'sharia', 'rehov', 'derech', 'sheikh',
]);
const ROAD_ABBR = new Set(['rd', 'st', 'ave', 'av', 'blvd', 'dr', 'ln', 'hwy', 'pkwy', 'ct', 'pl', 'sq', 'ter', 'terr', 'cir', 'expy', 'fwy', 'aly', 'str', 'jl', 'ul', 'bvd']);
/** Road words of Chinese: 路, 街, 大道, 巷, 弄, 段… (道 only as the end of a name: 彌敦道, not 北海道). */
const CJK_ROAD = /(?:大道|大街|公路|胡同|路|街|巷|弄|段|(?<!北海)道$|(?<!北海)道\d)/;

export interface RoadKey { base: string; section: number | null; tail: string }

/**
 * A road name reduced to its key. Sections and lanes are taken off the name (so that “忠孝東路三段” and “Section 3, Zhongxiao East Road” both
 * read as the road 忠孝东路/Zhongxiao East Road, section 3). The base of a Latin name has its abbreviations written out and its numbers as digits.
 */
export function roadKey(text: string): RoadKey {
  let t = text.normalize('NFKC');
  let section: number | null = null;
  let lane = '', alley = '';
  // Taiwan: 4段 / 四段 / 第四段, 181巷, 5弄
  t = t.replace(/第?\s*([零〇一二三四五六七八九十百兩两\d]+)\s*段/g, (_m, n: string) => { section = cnNumber(n); return ' '; });
  t = t.replace(/(\d+)\s*巷/g, (_m, n: string) => { lane = n; return ' '; });
  t = t.replace(/(\d+)\s*弄/g, (_m, n: string) => { alley = n; return ' '; });
  // Latin: Section 3 / Sec. 3, Lane 181 / Ln. 181, Alley 5 / Aly. 5
  t = t.replace(/\b(?:section|sec|sect)\.?\s*(\d+|[a-z]+)\b/gi, (m, n: string) => { const v = /^\d+$/.test(n) ? Number(n) : WORD_NUM[n.toLowerCase()]; if (v === undefined) return m; section = v; return ' '; });
  t = t.replace(/\b(?:lane|ln)\.?\s*(\d+)\b/gi, (_m, n: string) => { lane = n; return ' '; });
  t = t.replace(/\b(?:alley|aly)\.?\s*(\d+)\b/gi, (_m, n: string) => { alley = n; return ' '; });
  const tail = (lane ? `${lane}巷` : '') + (alley ? `${alley}弄` : '');
  const f = fold(t);
  if (hasCJK(f)) return { base: f.replace(/\s+/g, ''), section, tail };
  const toks = f.split(' ').filter(Boolean).map((w, i, all) => {
    if (/^\d+(st|nd|rd|th|er|e|eme|te|ste|de|a|o)$/.test(w)) return String(parseInt(w, 10)); // 5th → 5
    if (w in WORD_NUM && all.length > 1) return String(WORD_NUM[w]);                          // fifth → 5
    if (w === 'st' && i === 0) return 'saint';
    if (w === 'ste' && i === 0) return 'sainte';
    if (w === 'mt' && i === 0) return 'mount';
    return CANON[w] ?? w;
  }).filter((w) => !['the', 'of'].includes(w));
  // German “Hauptstr.” is “Hauptstraße” (fold has made the ß an ss): the short form of the compound is written out
  for (let i = 0; i < toks.length; i++) if (toks[i].length > 4 && toks[i].endsWith('str') && !ROAD_WORDS.has(toks[i])) toks[i] = toks[i].slice(0, -3) + 'strasse';
  // “Rue de Rivoli”, “Calle del Mar”, “Via della Spiga”: after a road word that leads the name, the little words that join it to the name are not part of the name
  if (toks.length > 2 && LEADING_TYPE.has(toks[0])) { let k = 1; while (k < toks.length - 1 && CONNECTOR.has(toks[k])) k++; toks.splice(1, k - 1); }
  // “Rue de Rivoli” and “Rivoli Street”: keep the order, drop nothing else. A bare “5th Ave” has its number in the base.
  return { base: toks.join(' '), section, tail };
}

/** German compounds glue the road word to the name: “Hauptstraße”, “Bahnhofweg”. After fold() ß is ss, so the suffixes are written with ss. */
const COMPOUND_SUFFIX = ['strasse', 'str', 'gasse', 'platz', 'chaussee', 'damm', 'ufer', 'steig', 'pfad', 'weg', 'allee'];

/** Does a stretch of text look like the name of a road (a street, an avenue, 路, 街, a lane…)? */
export function looksLikeRoad(text: string): boolean {
  const t = text.normalize('NFKC').trim();
  if (!t) return false;
  if (hasCJK(t)) return CJK_ROAD.test(t);
  const words = fold(t).split(' ');
  if (words.some((w, i) => (ROAD_WORDS.has(w) && !w.endsWith('_')) || (ROAD_ABBR.has(w) && !(w === 'st' && i === 0)))) return true;
  return words.some((w) => COMPOUND_SUFFIX.some((s) => w.length > s.length + 1 && w.endsWith(s)));
}

// ---- reading a query -----------------------------------------------------------------------------------------------------------------

export interface StreetQuery {
  /** The road as typed (without the place it is in). */
  road: string;
  /** The place the road is in, as typed (“台北市”, “Taipei”); empty when there is none. */
  context: string;
  key: RoadKey;
  /** A house number, when the query is an address and not a road. */
  number: string;
}

const ADMIN_SUFFIX = /[市縣县區区鄉镇鎮乡郡府省州都]/;
const NUMBER_TAIL = /\s*(?:No\.?\s*)?(\d+(?:[-之]\d+)?)\s*(?:號|号)?\s*(?:\d+\s*樓|\d+\s*楼|\d+\s*F)?$/i;

/**
 * Splits a query into a road and the place it is in, or returns null when the text is not about a road (then it is a place: a city, a
 * district, a landmark). Commas separate the parts: “Zhongxiao E Rd, Taipei”. Chinese is also written together: “台北市忠孝東路三段”.
 */
export function parseStreetQuery(raw: string): StreetQuery | null {
  const text = raw.normalize('NFKC').replace(/[，、；;]/g, ',').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  let road = '', context = '';
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    // A part like “Section 3” or “Lane 181” belongs to the part before or after it.
    if (looksLikeRoad(p) && !/^(?:section|sec\.?|lane|ln\.?|alley|aly\.?)\s*\d+$/i.test(p)) {
      road = p;
      // the pieces of a Taiwanese English address (“Alley 5, Lane 181, Section 4, Zhongxiao East Road”) that come right before the road
      let j = i - 1;
      while (j >= 0 && /^(?:section|sec\.?|lane|ln\.?|alley|aly\.?)\s*\d+$/i.test(parts[j])) { road = `${parts[j]}, ${road}`; j--; }
      let k = i + 1;
      while (k < parts.length && /^(?:section|sec\.?|lane|ln\.?|alley|aly\.?)\s*\d+$/i.test(parts[k])) { road = `${road}, ${parts[k]}`; k++; }
      context = [...parts.slice(0, j + 1), ...parts.slice(k)].join(', ');
      break;
    }
  }
  if (!road) return null;
  // Chinese written together: take the administrative prefix off the road.
  if (hasCJK(road)) {
    let idx = -1;
    const chars = [...road];
    for (let i = 0; i < chars.length - 2; i++) if (ADMIN_SUFFIX.test(chars[i])) idx = i;
    // never cut inside a road name made of one character plus a road word (市場路 etc.): the road keeps at least two characters
    if (idx >= 0 && chars.length - idx - 1 >= 2) {
      const front = chars.slice(0, idx + 1).join(''), rest = chars.slice(idx + 1).join('');
      if (looksLikeRoad(rest)) { context = [front, context].filter(Boolean).join(', '); road = rest; }
    }
  }
  let number = '';
  const nm = NUMBER_TAIL.exec(road);
  if (nm && (/[號号]/.test(road) || /\bno\.?\s*\d/i.test(road) || (!hasCJK(road) && /\s\d+$/.test(road) && !/(?:section|sec|lane|ln|alley|aly)\.?\s*\d+$/i.test(road)))) {
    // a trailing number after a Latin road name is a house number only when the number is not a section, a lane or an alley
    number = nm[1];
    road = road.slice(0, nm.index).trim();
  }
  const key = roadKey(road);
  if (!key.base) return null;
  return { road, context, key, number };
}

// ---- matching ways ---------------------------------------------------------------------------------------------------------------------

/**
 * The names a road answers to: its name (the local, official one), its English name, and the other spellings of those two (alternative, official, short, local and international
 * names; the Chinese scripts, which are one language written two ways). A name in some third language (the Japanese name of a road in Taipei, the French one in Berlin) is not one:
 * a road is found by its English name and by the name it has where it is. Where there is no English name, the local one is the only one.
 */
const NAME_KEY = /^(?:name|alt_name|official_name|int_name|short_name|loc_name)(?::(?:en|zh|zh-Hans|zh-Hant|zh-CN|zh-TW|zh-HK|zh-SG|zh-MO))?$/;

/** Every name a feature has, in every language (alternatives separated by “;” are split). */
export function allNames(t: Tags): string[] {
  const out = new Set<string>();
  for (const k of Object.keys(t)) {
    if (!NAME_KEY.test(k)) continue;
    for (const v of t[k].split(';')) { const s = v.trim(); if (s) out.add(s); }
  }
  return [...out];
}

/** What a road is called, in every language it has a name in: the bases a query can be compared with. */
export function baseSet(names: string[]): Set<string> {
  const s = new Set<string>();
  for (const n of names) { const k = roadKey(n); if (k.base) s.add(k.base); }
  return s;
}

const EN_TYPES = ['road', 'street', 'avenue', 'boulevard', 'drive', 'lane', 'highway', 'way', 'expressway', 'parkway', 'alley', 'place'];
/**
 * The road words of a country's own language that stand in front of the name (Jalan Kayoon, Rue de Rivoli, Calle Mayor, Via Roma, Ulitsa Lenina, Rua Augusta…), each with the English
 * words for the same kind of road. NMS accepts a road by its English name and by the name it has where it is, so “Kayoon Street”, “Kayoon Road” and “Jalan Kayoon” are one road,
 * and so are “Rivoli Street” and “Rue de Rivoli”, in every country that writes its roads this way.
 */
const LOCAL_LEADING: Record<string, string[]> = {
  jalan: ['road', 'street', 'avenue', 'boulevard'], gang: ['alley', 'lane'], lorong: ['lane', 'alley'],
  rue: ['street', 'road'], calle: ['street', 'road'], rua: ['street', 'road'], via: ['street', 'road'], strada: ['street', 'road'], ulitsa: ['street', 'road'], ulica: ['street', 'road'], soi: ['street', 'lane'], thanon: ['road', 'street'], duong: ['street', 'road'], pho: ['street'],
  avenida: ['avenue', 'boulevard'], viale: ['avenue', 'boulevard'], prospekt: ['avenue', 'boulevard'], aleja: ['avenue', 'boulevard'], alameda: ['avenue'], paseo: ['avenue', 'promenade'],
  boulevard: ['boulevard', 'avenue'], bulevar: ['boulevard', 'avenue'], bulvar: ['boulevard', 'avenue'],
  camino: ['road', 'way'], chemin: ['road', 'way', 'lane'], route: ['road', 'highway'], carretera: ['road', 'highway'], estrada: ['road', 'highway'], shosse: ['road', 'highway'], carrera: ['street', 'road'],
  plaza: ['square', 'place'], piazza: ['square', 'place'], plac: ['square', 'place'], ploshchad: ['square', 'place'], praca: ['square', 'place'],
};
const LEADING_TYPE = new Set(Object.keys(LOCAL_LEADING));
/** The words that join a leading road word to the name: Rue DE Rivoli, Calle DEL Mar, Via DELLA Spiga, Avenida DA Liberdade. */
const CONNECTOR = new Set(['de', 'du', 'des', 'del', 'della', 'delle', 'dei', 'degli', 'di', 'da', 'do', 'dos', 'das', 'la', 'le', 'el', 'los', 'las', 'l', 'd']);
/** The leading road words that can stand for each English road word. */
const LEADING_FOR: Record<string, string[]> = {};
for (const [w, ens] of Object.entries(LOCAL_LEADING)) for (const e of ens) (LEADING_FOR[e] ??= []).push(w);
/**
 * The other ways of saying the same road. A base that begins with a road word of the local language (jalan, rue, calle, via…) also stands for the English forms (“Kayoon Street”, “Kayoon
 * Road”…), and a base that ends with an English road word also stands for the local forms (“Jalan Kayoon”, “Rue Rivoli”…). Only English and the local language are bridged: the same road
 * in a third language is not looked for.
 */
export function expandBases(bases: Iterable<string>): Set<string> {
  const out = new Set<string>(bases);
  for (const b of [...out]) {
    if (hasCJK(b)) continue;
    const toks = b.split(' ');
    if (toks.length > 1 && LEADING_TYPE.has(toks[0])) {
      const core = toks.slice(1).join(' ');
      for (const t of LOCAL_LEADING[toks[0]]) out.add(`${core} ${t}`);
      if (toks[0] === 'jalan') for (const t of EN_TYPES.slice(0, 4)) out.add(`${core} ${t}`);
    } else if (toks.length > 1 && EN_TYPES.includes(toks[toks.length - 1]) && !['east', 'west', 'north', 'south'].includes(toks[toks.length - 2] ?? '')) {
      const core = toks.slice(0, -1).join(' ');
      out.add(`jalan ${core}`);
      for (const w of LEADING_FOR[toks[toks.length - 1]] ?? []) out.add(`${w} ${core}`);
    }
  }
  return out;
}

export interface RoadTarget { bases: Set<string>; section: number | null; tail: string }

/** Does a way (its tags) belong to the road that was asked for? The whole road when no section was named; one section when one was. */
export function wayMatches(t: Tags, target: RoadTarget): boolean {
  for (const n of allNames(t)) {
    const k = roadKey(n);
    if (!target.bases.has(k.base)) continue;
    if (k.tail !== target.tail) continue;
    if (target.section !== null && k.section !== target.section) continue;
    return true;
  }
  return false;
}

/** The letters of a Latin name that OpenStreetMap writes with accents, as a regular-expression class: o → [oòóôõöøōő]. */
const ACCENTED: Record<string, string> = {
  a: '[aàáâãäåāăą]', e: '[eèéêëēĕėęě]', i: '[iìíîïĩīĭįı]', o: '[oòóôõöøōŏő]', u: '[uùúûüũūŭůűų]', y: '[yýÿ]', c: '[cçćĉċč]', n: '[nñńņň]', s: '[sśŝşšß]', z: '[zźżž]', l: '[lĺļľłŀ]', d: '[dďđ]', g: '[gĝğġģ]', r: '[rŕŗř]', t: '[tţťŧ]',
};

/** Tags as OpenStreetMap writes them, with the language parts of the keys in their usual case (Nominatim lowers them: name:zh-hant → name:zh-Hant). */
export function normTags(t: Tags): Tags {
  const out: Tags = {};
  for (const [k, v] of Object.entries(t)) {
    const nk = k.replace(/^((?:name|alt_name|official_name|old_name|short_name|loc_name):)(zh)([-_])(hans|hant|cn|tw|hk|sg|mo)$/i, (_m, a: string, z: string, _d: string, r: string) => a + z + '-' + (r.length === 4 ? r[0].toUpperCase() + r.slice(1) : r.toUpperCase()));
    out[nk] = v;
  }
  return out;
}

/**
 * A pattern for Overpass that is certain to find every way of the road (it may find more: wayMatches decides). One distinctive word of a
 * Latin name (vowels and the letters that carry accents are left open) or the Chinese base written in both scripts.
 */
export function overpassPattern(bases: Iterable<string>, queryRoad: string): string {
  const parts = new Set<string>();
  for (const b of bases) {
    if (hasCJK(b)) { parts.add(cjkPattern(b)); continue; }
    const words = b.split(' ').filter((w) => w.length >= 3 && !ROAD_WORDS.has(w) && !['east', 'west', 'north', 'south', 'saint'].includes(w) && !/^\d+$/.test(w));
    const word = words.sort((a, c) => c.length - a.length)[0] ?? b.split(' ').sort((a, c) => c.length - a.length)[0];
    if (word) parts.add([...word.replace(/[^a-z0-9]/g, '')].map((c) => ACCENTED[c] ?? c).join(''));
  }
  if (!parts.size) parts.add(hasCJK(queryRoad) ? cjkPattern(queryRoad) : queryRoad.replace(/[^\w]/g, '.'));
  return [...parts].join('|');
}
