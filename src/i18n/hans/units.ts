// Simplified Chinese: the names of the niche, historical and regional units of the Quantities modules (core/quantities.ts, NICHE_UNITS).
// Both spellings a unit appears in are made from the one table below: the plain name (shown in the docs) and the choice label
// “<symbol> · <name>” (shown in the Unit setting). `unitsTw` carries the Taiwan spellings that differ from the OpenCC conversion; the
// Traditional dictionary is generated from the Simplified one by scripts/i18n/gen-hant.ts, which applies them.
import { NICHE_UNITS } from '../../core/quantities';

/** English name → [Simplified, Traditional when OpenCC would not give the Taiwan wording]. */
export const UNIT_NAMES: Record<string, [string, string?]> = {
  // temperature
  'degree Fahrenheit': ['华氏度', '華氏度'], 'degree Rankine': ['兰氏度', '蘭氏度'], 'degree Réaumur': ['列氏度'], 'degree Delisle': ['德利尔度', '德利爾度'],
  'degree Newton': ['牛顿度', '牛頓度'], 'degree Rømer': ['罗默度', '羅默度'],
  // time
  'week': ['周', '週'], 'fortnight': ['两周', '兩週'], 'month (mean Gregorian, 30.436875 d)': ['月（格里历平均月，30.436875 天）', '月（格里曆平均月，30.436875 天）'],
  'decade (10 Julian years)': ['十年（10 儒略年）'], 'century (100 Julian years)': ['世纪（100 儒略年）', '世紀（100 儒略年）'], 'shake': ['抖'], 'Planck time': ['普朗克时间', '普朗克時間'],
  // length
  'inch': ['英寸', '英吋'], 'foot': ['英尺'], 'yard': ['码', '碼'], 'mile': ['英里'], 'nautical mile': ['海里'], 'light-year': ['光年'], 'light-second': ['光秒'],
  'Bohr radius': ['玻尔半径', '波耳半徑'], 'Planck length': ['普朗克长度', '普朗克長度'], 'mil (thou)': ['密耳'], 'fathom': ['英寻', '英尋'], 'rod': ['杆', '桿'],
  'chain': ['链', '鏈'], 'furlong': ['弗隆'], 'league': ['里格'], 'hand': ['掌（马高单位）', '掌（馬高單位）'],
  // mass
  'pound': ['磅'], 'ounce': ['盎司'], 'stone': ['英石'], 'carat': ['克拉'], 'grain': ['格令'], 'dram (avoirdupois)': ['打兰（常衡）', '打蘭（常衡）'], 'troy ounce': ['金衡盎司'],
  'pennyweight': ['英钱', '英錢'], 'slug': ['斯勒格'], 'short ton (US, 2000 lb)': ['美制短吨（2000 磅）', '美制短噸（2000 磅）'], 'long ton (UK, 2240 lb)': ['英制长吨（2240 磅）', '英制長噸（2240 磅）'],
  'electron mass': ['电子质量', '電子質量'], 'solar mass': ['太阳质量', '太陽質量'],
  // current, substance, luminous intensity
  'biot (abampere)': ['毕奥（绝对安培）', '畢奧（絕對安培）'], 'statampere': ['静电安培', '靜電安培'], 'pound-mole': ['磅摩尔', '磅莫耳'],
  'elementary entity (atom, molecule)': ['基本单元（原子、分子）', '基本單元（原子、分子）'], 'Hefner candle': ['赫夫纳烛光', '赫夫納燭光'], 'candlepower': ['烛光', '燭光'],
  // angle
  'degree of arc': ['角度'], 'arcminute': ['角分'], 'arcsecond': ['角秒'], 'gradian (gon)': ['百分度（gon）'], 'revolution': ['转', '轉'], 'square degree': ['平方度'], 'spat (4π sr)': ['全球面角（4π sr）'],
  // frequency
  'beat per minute': ['每分钟节拍数', '每分鐘節拍數'], 'revolution per second': ['转每秒', '每秒轉數'], 'radian per second': ['弧度每秒'], 'degree per second': ['度每秒'],
  'revolution per hour': ['转每小时', '每小時轉數'],
  // force, pressure
  'pound-force': ['磅力'], 'gram-force (kgf = kilogram-force)': ['克力（kgf = 千克力）', '公克力（kgf = 公斤力）'], 'ounce-force': ['盎司力'], 'poundal': ['磅达', '磅達'],
  'kip (kilopound-force)': ['千磅力（kip）'], 'sthène': ['斯坦'], 'pound per square inch': ['磅每平方英寸', '磅每平方英吋'], 'pound per square foot': ['磅每平方英尺'],
  'inch of mercury': ['英寸汞柱', '英吋汞柱'], 'inch of water': ['英寸水柱', '英吋水柱'], 'metre of water (mmH₂O = m + mH₂O)': ['米水柱（mmH₂O = m + mH₂O）', '公尺水柱（mmH₂O = m + mH₂O）'],
  'technical atmosphere': ['工程大气压', '工程大氣壓'], 'barye': ['微巴'], 'pièze': ['皮兹', '皮茲'],
  // energy, power
  'watt-hour': ['瓦时', '瓦時'], 'British thermal unit': ['英热单位', '英熱單位'], 'therm (US)': ['色姆（美制）'], 'foot-pound force': ['英尺磅力'], 'hartree': ['哈特里'], 'rydberg': ['里德伯'],
  'tonne of oil equivalent': ['吨油当量', '公噸油當量'], 'ton of TNT': ['吨 TNT 当量', '噸 TNT 當量'], 'quad (10¹⁵ BTU)': ['夸特（10¹⁵ BTU）'],
  'horsepower (mechanical)': ['马力（机械）', '馬力（機械）'], 'metric horsepower': ['公制马力', '公制馬力'], 'electrical horsepower': ['电气马力', '電氣馬力'],
  'British thermal unit per hour': ['英热单位每小时', '英熱單位每小時'], 'ton of refrigeration': ['冷吨', '冷凍噸'], 'calorie per second': ['卡路里每秒'], 'erg per second': ['尔格每秒', '爾格每秒'],
  'foot-pound force per second': ['英尺磅力每秒'], 'volt-ampere': ['伏安'], 'volt-ampere reactive': ['乏（无功伏安）', '乏（無功伏安）'],
  // electricity
  'ampere-hour': ['安时', '安時'], 'elementary charge': ['元电荷', '元電荷'], 'franklin (statcoulomb)': ['静电库仑（弗兰克林）', '靜電庫侖（弗蘭克林）'], 'abcoulomb': ['绝对库仑', '絕對庫侖'],
  'statvolt': ['静电伏特', '靜電伏特'], 'abvolt': ['绝对伏特', '絕對伏特'], 'abfarad': ['绝对法拉', '絕對法拉'], 'statfarad': ['静电法拉', '靜電法拉'],
  'abohm': ['绝对欧姆', '絕對歐姆'], 'statohm': ['静电欧姆', '靜電歐姆'], 'von Klitzing constant': ['冯·克利青常数', '馮·克利青常數'],
  'mho': ['姆欧', '姆歐'], 'abmho': ['绝对姆欧', '絕對姆歐'], 'statmho': ['静电姆欧', '靜電姆歐'], 'conductance quantum': ['电导量子', '電導量子'],
  // magnetism
  'volt-second': ['伏秒'], 'line': ['麦克斯韦线（line）', '馬克士威線（line）'], 'magnetic flux quantum': ['磁通量子'], 'weber per square metre': ['韦伯每平方米', '韋伯每平方公尺'],
  'gamma': ['伽马', '伽馬'], 'abhenry': ['绝对亨利', '絕對亨利'], 'stathenry': ['静电亨利', '靜電亨利'],
  // light, radiation, catalysis
  'candela steradian': ['坎德拉球面度'], 'foot-candle': ['英尺烛光', '英尺燭光'], 'phot': ['辐透', '輻透'], 'nox': ['诺克斯', '諾克斯'],
  'rutherford': ['卢瑟福', '盧瑟福'], 'disintegration per minute': ['每分钟衰变数', '每分鐘衰變數'], 'disintegration per second': ['每秒衰变数', '每秒衰變數'],
  'rad (CGS)': ['拉德（CGS）'], 'erg per gram': ['尔格每克', '爾格每克'], 'joule per kilogram': ['焦耳每千克', '焦耳每公斤'],
  'enzyme unit': ['酶活力单位', '酵素活性單位'], 'mole per second': ['摩尔每秒', '莫耳每秒'],
  // volume
  'US gallon': ['美制加仑', '美制加侖'], 'US quart': ['美制夸脱', '美制夸脫'], 'US pint': ['美制品脱', '美制品脫'], 'US cup': ['美制杯'], 'US fluid ounce': ['美制液量盎司'],
  'US tablespoon': ['美制汤匙', '美制湯匙'], 'US teaspoon': ['美制茶匙'], 'imperial gallon': ['英制加仑', '英制加侖'], 'barrel (oil, 42 US gal)': ['桶（石油，42 美制加仑）', '桶（石油，42 美制加侖）'],
  'US bushel': ['美制蒲式耳'], 'cubic centimetre': ['立方厘米', '立方公分'], 'cubic foot': ['立方英尺'], 'cubic inch': ['立方英寸', '立方英吋'], 'cubic yard': ['立方码', '立方碼'],
  'acre-foot': ['英亩英尺'],
};

const hans: Record<string, string> = {};
const hant: Record<string, string> = {};
for (const u of NICHE_UNITS) {
  const e = UNIT_NAMES[u.name];
  if (!e) continue;
  hans[u.name] = e[0];
  hans[`${u.sym} · ${u.name}`] = `${u.sym} · ${e[0]}`;
  if (e[1]) {
    hant[u.name] = e[1];
    hant[`${u.sym} · ${u.name}`] = `${u.sym} · ${e[1]}`;
  }
}

/** Simplified Chinese text of the niche units: names and “<symbol> · <name>” choices. */
export const units: Record<string, string> = hans;
/** Taiwan spellings, applied over the OpenCC conversion when the Traditional dictionary is generated. */
export const unitsTw: Record<string, string> = hant;
