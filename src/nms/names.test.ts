import { describe, expect, it } from 'vitest';
import { baseSet, parseStreetQuery, pickName, roadKey, wayMatches, type RoadTarget } from './names';
import { asHans, asHant, fold, toHans } from './script';

const target = (q: string, extra: string[] = []): RoadTarget => {
  const p = parseStreetQuery(q)!;
  return { bases: new Set([p.key.base, ...baseSet(extra)]), section: p.key.section, tail: p.key.tail };
};

describe('NMS scripts', () => {
  it('folds Traditional and Simplified into one form', () => {
    expect(fold('台北市忠孝東路')).toBe(fold('台北市忠孝东路'));
    expect(fold('臺北')).toBe(fold('台北'));
    expect(toHans('忠孝東路')).toBe('忠孝东路');
  });
  it('writes a name in the script that was asked for', () => {
    expect(asHans('忠孝東路')).toBe('忠孝东路');
    expect(asHant('忠孝东路')).toBe('忠孝東路');
  });
});

describe('NMS road keys', () => {
  it('reads sections, lanes and alleys in Chinese and English', () => {
    expect(roadKey('忠孝東路三段')).toEqual({ base: '忠孝东路', section: 3, tail: '' });
    expect(roadKey('忠孝东路三段')).toEqual({ base: '忠孝东路', section: 3, tail: '' });
    expect(roadKey('忠孝東路四段181巷5弄')).toEqual({ base: '忠孝东路', section: 4, tail: '181巷5弄' });
    expect(roadKey('Section 3, Zhongxiao East Road')).toEqual({ base: 'zhongxiao east road', section: 3, tail: '' });
    expect(roadKey('Zhongxiao E Rd Sec 3')).toEqual({ base: 'zhongxiao east road', section: 3, tail: '' });
    expect(roadKey('Alley 5, Lane 181, Section 4, Zhongxiao East Road')).toEqual({ base: 'zhongxiao east road', section: 4, tail: '181巷5弄' });
    expect(roadKey('十一段').section).toBe(11);
  });
  it('treats numbers, abbreviations and accents alike', () => {
    expect(roadKey('5th Ave').base).toBe(roadKey('Fifth Avenue').base);
    expect(roadKey('Rue de Rivoli').base).toBe(roadKey('rue de rivoli').base);
    expect(roadKey('Champs-Élysées').base).toBe(roadKey('Champs Elysees').base);
    expect(roadKey('Hauptstraße').base).toBe(roadKey('Hauptstrasse').base);
  });
});

describe('NMS queries', () => {
  it('splits a road from the place it is in', () => {
    const a = parseStreetQuery('Zhongxiao E Rd, Taipei')!;
    expect(a.context).toBe('Taipei');
    expect(a.key.base).toBe('zhongxiao east road');
    const b = parseStreetQuery('台北市忠孝東路')!;
    expect(b.context).toBe('台北市');
    expect(b.key.base).toBe('忠孝东路');
    const c = parseStreetQuery('台北市大安區忠孝東路四段')!;
    expect(c.context).toBe('台北市大安區');
    expect(c.key.section).toBe(4);
    const d = parseStreetQuery('Alley 5, Lane 181, Section 4, Zhongxiao East Road, Da\'an District, Taipei')!;
    expect(d.key.tail).toBe('181巷5弄');
    expect(d.context).toBe('Da\'an District, Taipei');
  });
  it('leaves places that are not roads alone', () => {
    for (const q of ['Taipei', 'Tokyo, Japan', '台北車站', '台北市', '東京都', '北海道', 'Da\'an District, Taipei', 'Eiffel Tower', '大安區']) expect(parseStreetQuery(q), q).toBeNull();
  });
  it('knows roads of other countries', () => {
    expect(parseStreetQuery('Fifth Avenue, New York')!.context).toBe('New York');
    expect(parseStreetQuery('Rue de Rivoli, Paris')!.key.base).toBe('rue rivoli');
    expect(parseStreetQuery('Unter den Linden Strasse, Berlin')).not.toBeNull();
    expect(parseStreetQuery('Nathan Road, Hong Kong')!.context).toBe('Hong Kong');
    expect(parseStreetQuery('彌敦道, 香港')!.key.base).toBe('弥敦道');
  });
  it('sees a house number as an address', () => {
    expect(parseStreetQuery('台北市忠孝東路四段1號')!.number).toBe('1');
    expect(parseStreetQuery('221B Baker Street, London')).not.toBeNull();
  });
});

describe('NMS matching', () => {
  const ways: Record<string, Record<string, string>> = {
    s3: { name: '忠孝東路三段', 'name:en': 'Section 3, Zhongxiao East Road' },
    s4: { name: '忠孝東路四段', 'name:en': 'Section 4, Zhongxiao East Road' },
    plain: { name: '忠孝東路' },
    west: { name: '忠孝西路一段', 'name:en': 'Section 1, Zhongxiao West Road' },
    lane: { name: '忠孝東路四段181巷' },
    hans: { name: '忠孝东路五段' },
  };
  it('finds the whole road for every way of writing it, and never the other road', () => {
    for (const q of ['Zhongxiao E Rd, Taipei', '台北市忠孝東路', '台北市忠孝东路']) {
      const t = target(q, ['忠孝東路', 'Zhongxiao East Road']);
      expect(Object.keys(ways).filter((k) => wayMatches(ways[k], t)).sort(), q).toEqual(['hans', 'plain', 's3', 's4']);
    }
  });
  it('finds one section only', () => {
    for (const q of ['Zhongxiao E Rd Sec 3', '忠孝東路三段', '忠孝东路三段', 'Section 3, Zhongxiao East Road, Taipei']) {
      const t = target(q, ['忠孝東路']);
      expect(Object.keys(ways).filter((k) => wayMatches(ways[k], t)), q).toEqual(['s3']);
    }
  });
  it('finds one lane only', () => {
    expect(Object.keys(ways).filter((k) => wayMatches(ways[k], target('忠孝東路四段181巷')))).toEqual(['lane']);
  });
});

describe('NMS names in a language', () => {
  const t = { name: '忠孝東路', 'name:en': 'Zhongxiao East Road', 'name:zh': '忠孝東路' };
  it('writes the name in the script of the interface', () => {
    expect(pickName(t, 'en')).toBe('Zhongxiao East Road');
    expect(pickName(t, 'zh-Hant')).toBe('忠孝東路');
    expect(pickName(t, 'zh-Hans')).toBe('忠孝东路');
    expect(pickName({ name: 'Foo' }, 'zh-Hans')).toBe('Foo');
  });
});

// ---- one road, in English and in the language of the place (every country) ----------------------------------------------------------------
import { describe as d2, expect as e2, it as i2 } from 'vitest';
import { expandBases as xb, roadKey as rk, wayMatches as wm } from './names';
d2('a road is one road in English and in the local language', () => {
  const same = (a: string, b: string) => { const A = xb([rk(a).base]); return A.has(rk(b).base) || xb([rk(b).base]).has(rk(a).base); };
  i2('Indonesia: Kayoon St, Jalan Kayoon, Jl. Kayoon', () => { e2(same('Kayoon St', 'Jalan Kayoon')).toBe(true); e2(same('Kayoon St', 'Jl. Kayoon')).toBe(true); e2(same('Jl. Kayoon', 'Kayoon Road')).toBe(true); });
  i2('France: Rue de Rivoli, Rivoli Street', () => { e2(same('Rue de Rivoli', 'Rivoli Street')).toBe(true); e2(rk('Rue de la Paix').base).toBe('rue paix'); });
  i2('Spain, Italy, Portugal, Russia', () => { e2(same('Calle del Mar', 'Mar Street')).toBe(true); e2(same('Via della Spiga', 'Spiga Street')).toBe(true); e2(same('Avenida da Liberdade', 'Liberdade Avenue')).toBe(true); e2(same('Ulitsa Lenina', 'Lenina Street')).toBe(true); });
  i2('Germany: only German; Str. and Straße are one', () => { e2(rk('Hauptstr.').base).toBe(rk('Hauptstraße').base); e2(rk('Hauptstrasse').base).toBe('hauptstrasse'); });
  i2('different roads stay different', () => { e2(same('Park Avenue', 'Park Street')).toBe(false); e2(same('Rue de Rivoli', 'Rue de Seine')).toBe(false); e2(same('Zhongxiao East Road', 'Zhongxiao West Road')).toBe(false); });
  i2('a way is matched by its English or its local name, not by a third language', () => {
    const t = { bases: xb([rk('Kayoon St').base]), section: null, tail: '' };
    e2(wm({ name: 'Jalan Kayoon', 'name:en': 'Kayoon Street' }, t)).toBe(true);
    e2(wm({ name: 'Jalan Kayoon' }, t)).toBe(true);
    e2(wm({ name: 'Jalan Darmo', 'name:nl': 'Kajoen Straat' }, t)).toBe(false);
    e2(wm({ name: 'Jalan Darmo', 'name:de': 'Kayoon Street' }, t)).toBe(false);
  });
});
