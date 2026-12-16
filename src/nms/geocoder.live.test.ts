// Runs the geocoder against the real Nominatim and Overpass servers. Off by default: NMS_LIVE=1 npx vitest run src/nms/geocoder.live.test.ts
import { describe, expect, it } from 'vitest';
import { geocode } from './geocoder';
import { networkIo } from './io';

const live = process.env.NMS_LIVE ? describe : describe.skip;
const io = networkIo({ 'User-Agent': 'nicque-nms-test/1.0 (https://github.com/maxander08/nicque)' });
const span = (p: { bbox: number[] }) => ({ ns: +(p.bbox[2] - p.bbox[0]).toFixed(3), ew: +(p.bbox[3] - p.bbox[1]).toFixed(3) });
const lenKm = (lines: [number, number][][]) => lines.reduce((t, l) => t + l.slice(1).reduce((a, p, i) => a + Math.hypot((p[0] - l[i][0]) * 101, (p[1] - l[i][1]) * 111), 0), 0);

live('NMS live geocoding', () => {
  it('finds the whole of Zhongxiao East Road in every writing, and only that', async () => {
    const out: Record<string, { name: string; label: string; ways: number; km: number }> = {};
    for (const q of ['Zhongxiao E Rd, Taipei', '台北市忠孝東路', '台北市忠孝东路']) {
      const p = await geocode(q, q.includes('东') ? 'zh-Hans' : q.includes('東') ? 'zh-Hant' : 'en', io);
      expect(p?.lines?.length, q).toBeGreaterThan(5);
      out[q] = { name: p!.name, label: p!.label, ways: p!.lines!.length, km: +lenKm(p!.lines!).toFixed(1) };
      console.log(q, JSON.stringify(out[q]), JSON.stringify(span(p!)));
    }
    const k = Object.values(out).map((o) => o.km);
    expect(Math.abs(k[0] - k[1])).toBeLessThan(0.5);
    expect(Math.abs(k[1] - k[2])).toBeLessThan(0.5);
    expect(k[0]).toBeGreaterThan(8);
  }, 120000);
  it('finds only section 3', async () => {
    const whole = await geocode('Zhongxiao E Rd, Taipei', 'en', io);
    const s3 = await geocode('Zhongxiao E Rd Sec 3, Taipei', 'en', io);
    const s3b = await geocode('台北市忠孝東路三段', 'zh-Hant', io);
    console.log('section 3', lenKm(s3!.lines!).toFixed(2), 'km of', lenKm(whole!.lines!).toFixed(2), s3!.name, '|', s3b!.name, lenKm(s3b!.lines!).toFixed(2));
    expect(lenKm(s3!.lines!)).toBeLessThan(lenKm(whole!.lines!) / 2);
    expect(Math.abs(lenKm(s3!.lines!) - lenKm(s3b!.lines!))).toBeLessThan(0.3);
  }, 120000);
  it('finds a district and a road elsewhere', async () => {
    const d = await geocode("Da'an District, Taipei", 'en', io);
    expect(d?.outline?.length).toBeGreaterThan(0);
    const f = await geocode('Rue de Rivoli, Paris', 'en', io);
    console.log('rivoli', f?.name, f?.label, f?.lines?.length, lenKm(f!.lines!).toFixed(1));
    expect(f?.lines?.length).toBeGreaterThan(1);
  }, 120000);
});
