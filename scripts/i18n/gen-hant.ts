// Builds src/i18n/zh-Hant.ts from the Simplified dictionary with OpenCC (Simplified → Traditional, Taiwan phrases),
// then applies the few overrides where the generic conversion picks the wrong sense for this application.
// Run: npx vite-node scripts/i18n/gen-hant.ts
import fs from 'fs';
// @ts-ignore no types
import * as OpenCC from 'opencc-js';
import { unitKeysAdded, zhHans } from '../../src/i18n/zh-Hans';
import { unitsTw } from '../../src/i18n/hans/units';

const conv = OpenCC.Converter({ from: 'cn', to: 'twp' });
// Applied to the converted text. OpenCC reads 质量 as “quality”; in this app it is the physical mass.
const FIX: [RegExp, string][] = [[/品質/g, '質量'], [/運算型別/g, '運算類型'], [/互動/g, '互動'], [/程式碼/g, '程式碼'], [/資料庫/g, '資料庫'], [/（儒略年/g, '（儒略年']];
// Place names that Taiwan writes differently from the mainland (OpenCC only converts the script, not the name).
const PLACES: Record<string, string> = {
  '悉尼': '雪梨', '墨尔本': '墨爾本', '纽约': '紐約', '洛杉矶': '洛杉磯', '休斯敦': '休士頓', '旧金山': '舊金山', '华盛顿': '華盛頓', '芝加哥': '芝加哥',
  '温哥华': '溫哥華', '约翰内斯堡': '約翰尼斯堡', '内罗毕': '奈洛比', '首尔': '首爾', '釜山': '釜山', '巴塞罗那': '巴塞隆納', '马德里': '馬德里',
  '布宜诺斯艾利斯': '布宜諾斯艾利斯', '里约热内卢': '里約熱內盧', '圣保罗': '聖保羅', '孟买': '孟買', '德里': '德里', '开罗': '開羅', '雅加达': '雅加達',
  '伊斯坦布尔': '伊斯坦堡', '莫斯科': '莫斯科', '曼谷': '曼谷', '新加坡': '新加坡', '吉隆坡': '吉隆坡', '胡志明市': '胡志明市', '河内': '河內',
  '迪拜': '杜拜', '阿布扎比': '阿布達比', '墨西哥城': '墨西哥市', '利马': '利馬', '波哥大': '波哥大', '圣地亚哥': '聖地牙哥', '奥克兰': '奧克蘭',
  '惠灵顿': '威靈頓', '堪培拉': '坎培拉', '布里斯班': '布里斯本', '珀斯': '伯斯', '阿德莱德': '阿得雷德', '多伦多': '多倫多', '蒙特利尔': '蒙特婁',
  '渥太华': '渥太華', '西雅图': '西雅圖', '波士顿': '波士頓', '费城': '費城', '迈阿密': '邁阿密', '拉斯维加斯': '拉斯維加斯', '檀香山': '檀香山',
  '伦敦': '倫敦', '巴黎': '巴黎', '柏林': '柏林', '罗马': '羅馬', '维也纳': '維也納', '苏黎世': '蘇黎世', '日内瓦': '日內瓦', '布鲁塞尔': '布魯塞爾',
  '阿姆斯特丹': '阿姆斯特丹', '哥本哈根': '哥本哈根', '斯德哥尔摩': '斯德哥爾摩', '赫尔辛基': '赫爾辛基', '雅典': '雅典', '布拉格': '布拉格',
  '华沙': '華沙', '布达佩斯': '布達佩斯', '里斯本': '里斯本', '都柏林': '都柏林', '爱丁堡': '愛丁堡', '曼彻斯特': '曼徹斯特', '慕尼黑': '慕尼黑',
  '法兰克福': '法蘭克福', '汉堡': '漢堡', '米兰': '米蘭', '里昂': '里昂', '马赛': '馬賽', '基辅': '基輔', '特拉维夫': '特拉維夫', '耶路撒冷': '耶路撒冷',
  '加尔各答': '加爾各答', '班加罗尔': '班加羅爾', '金奈': '清奈', '新北': '新北', '台北': '臺北', '台中': '臺中', '台南': '臺南',
};
// Unit and prefix names as Taiwan writes them (the Simplified names are the mainland ones: 千米, 英寸, 立方米 …).
const UNITS_TW: Record<string, string> = {
  'kilometre per hour': '公里每小時', 'inch': '英吋', 'square kilometre': '平方公里', 'cubic metre': '立方公尺', 'square metre': '平方公尺', 'metre per second': '公尺每秒',
  'metre per second squared': '公尺每二次方秒', 'ampere per metre': '安培每公尺', 'square metre per second': '平方公尺每秒', 'kilogram-force': '公斤力', 'coulomb per kilogram': '庫侖每公斤',
  'bit': '位元', 'tonne': '公噸', 'litre': '公升', 'degree Celsius': '攝氏度', 'degree Fahrenheit': '華氏度', 'kilowatt-hour': '度（千瓦小時）', 'US gallon': '美制加侖',
  'US quart': '美制夸脫', 'US pint': '美制品脫', 'US cup': '美制杯', 'cubic foot': '立方英尺', 'cubic inch': '立方英吋', 'square inch': '平方英吋', 'pound per square inch': '磅每平方英吋',
  'horsepower (mechanical)': '馬力（機械）', 'millimetre of mercury': '毫米汞柱', 'knot': '節', 'mile per hour': '英里每小時', 'revolution per minute': '每分鐘轉數',
};
// Taiwan wording that a character converter cannot choose reliably (including corrections already present in zh-Hant.ts).
const PHRASES_TW: Record<string, string> = {
  'A list holds at most {max} items here: the rest were left out.': '這裡的清單最多容納 {max} 項：其餘的已被捨去。',
  'Holds an Amount and a combined unit with as many units as you like. Each unit has an SI prefix, a unit and a power: m with the power 1 and s with the power −2 make m/s², and a negative power divides. Any unit can be combined with any other, with any prefix, in any number. It sends out the quantity as text (<amount><units>), as the amount alone, as the first unit’s SI prefix, as the unit alone and as an SI value. When the Quantity pin carries a signal, the quantity it holds is converted into the units set here, as long as they measure the same thing. Set the first prefix to “auto” and the module picks the step of 1000 that keeps the amount between 1 and 999.': '儲存一個數值和一個組合單位，組合單位可以包含任意多個單位。每個單位都有 SI 字首、單位和冪次：冪次為 1 的 m 與冪次為 −2 的 s 組成 m/s²，負冪次表示相除。任何單位都可以與其他任何單位以任何字首、任意數量組合。它以文本（<數值><單位>）、單獨的數值、第一個單位的 SI 字首、單獨的單位和 SI 值輸出該量。“量”引腳有訊號時，其中的量會被換算成這裡設定的單位，前提是兩者度量的是同一種東西。把第一個字首設為“auto”，模組會選擇使數值落在 1 到 999 之間的千倍步長。',
  'Only the first of {total} list items is shown.': '清單共有 {total} 項，只顯示第一項。',
  'Shows or hides the Third-Party Nucleus section in the library. While it is off, third-party nuclei on the workspace stay in place but don’t run.': '顯示或隱藏庫中的“第三方核團”分區。關閉期間，工作區裡的第三方核團會留在原處，但不會執行。',
  'The lists differ in length ({lens}): the first {count} items of each are used.': '清單的長度不同（{lens}）：每個清單只使用前 {count} 項。',
  'This module sends signals later, so it takes one value at a time, not a list.': '這個模組會延後發出訊號，所以一次只接收一個值，不接收清單。',
  'This module works on one value at a time, so a list can’t drive “{label}”.': '這個模組一次只處理一個值，所以清單不能驅動“{label}”。',
};
const out: Record<string, string> = {};
for (const [k, v] of Object.entries(zhHans)) {
  let t: string = conv(v);
  if (k.startsWith('city:')) t = PLACES[v] ?? t;
  if (UNITS_TW[k]) t = UNITS_TW[k];
  else if (unitKeysAdded.has(k) && unitsTw[k]) t = unitsTw[k]; // niche units of the Quantities modules: names and “<symbol> · <name>” choices
  if (PHRASES_TW[k]) t = PHRASES_TW[k];
  if (/\bmass\b/i.test(k)) for (const [re, to] of FIX) t = t.replace(re, to);
  // OpenCC s2twp leaves 舍入 in its simplified form and turns 拉丁扩展 into 拉丁擴充套件 (browser extension).
  t = t.replace(/舍入/g, '捨入').replace(/拉丁擴充套件/g, '拉丁擴展');
  // Pantone is 彩通 in Taiwan (潘通 on the mainland).
  t = t.replace(/潘通/g, '彩通');
  out[k] = t;
}
fs.writeFileSync('src/i18n/zh-Hant.ts', `// GENERATED by scripts/i18n/gen-hant.ts (OpenCC s2twp) from zh-Hans.ts. Do not edit by hand.\nexport const zhHant: Record<string, string> = ${JSON.stringify(out, null, 1)};\n`);
console.log('hant entries:', Object.keys(out).length);
