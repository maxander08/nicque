import { describe, expect, it } from 'vitest';
import {
  LineHighlighter, contentMismatch, countMatches, fitScale, id3Length, langOfExt, mediaProblem, pageAt, pageOffsets, pageWindow, pdfProblem,
  readId3v2, sniffFormat, stepZoom, tokenizeLine, ZOOM_MAX, ZOOM_MIN,
} from './viewer';

const bytes = (...v: (number | string)[]) => new Uint8Array(v.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])));

describe('sniffFormat', () => {
  it('recognises the formats that have a viewer', () => {
    expect(sniffFormat(bytes('%PDF-1.7\n'))?.format).toBe('PDF');
    expect(sniffFormat(bytes(0x89, 'PNG\r\n', 0x1a, 0x0a))?.format).toBe('PNG');
    expect(sniffFormat(bytes(0xff, 0xd8, 0xff, 0xe0))?.format).toBe('JPEG');
    expect(sniffFormat(bytes('GIF89a', 1, 0))?.format).toBe('GIF');
    expect(sniffFormat(bytes('RIFF', 0, 0, 0, 0, 'WEBP'))?.format).toBe('WebP');
    expect(sniffFormat(bytes('RIFF', 0, 0, 0, 0, 'WAVE'))?.format).toBe('WAV');
    expect(sniffFormat(bytes(0, 0, 0, 0x18, 'ftypisom'))).toMatchObject({ format: 'MP4', kind: 'video' });
    expect(sniffFormat(bytes(0, 0, 0, 0x18, 'ftypM4A '))).toMatchObject({ format: 'M4A', kind: 'audio' });
    expect(sniffFormat(bytes('ID3', 3, 0, 0, 0, 0, 0, 0))?.format).toBe('MP3');
    expect(sniffFormat(bytes('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>'))?.format).toBe('SVG');
  });
  it('finds a PDF header after a short preamble, as readers do', () => {
    expect(sniffFormat(bytes('\n\n  junk ', '%PDF-1.4'))?.kind).toBe('pdf');
  });
  it('returns null for text and for too little data', () => {
    expect(sniffFormat(bytes('hello world'))).toBeNull();
    expect(sniffFormat(bytes(1, 2))).toBeNull();
    expect(sniffFormat(new Uint8Array(0))).toBeNull();
  });
});

describe('contentMismatch', () => {
  const png = sniffFormat(bytes(0x89, 'PNG\r\n', 0x1a, 0x0a));
  it('reports the real format when the category disagrees', () => {
    expect(contentMismatch('pdf', png)).toBe('PNG');
    expect(contentMismatch('audio', png)).toBe('PNG');
  });
  it('stays silent when they agree, when the container is ambiguous, or for categories without a viewer', () => {
    expect(contentMismatch('image', png)).toBeNull();
    expect(contentMismatch('video', sniffFormat(bytes('OggS', 0, 2)))).toBeNull();
    expect(contentMismatch('audio', sniffFormat(bytes(0, 0, 0, 0x18, 'ftypisom')))).toBeNull(); // an audio-only MP4 is still av
    expect(contentMismatch('document', png)).toBeNull();
    expect(contentMismatch('image', null)).toBeNull();
  });
});

describe('source highlighting', () => {
  const join = (r: ReturnType<typeof tokenizeLine>) => r.toks.map((t) => `${t.t}:${t.v}`);
  it('splits a line into keyword, string, number, comment', () => {
    expect(join(tokenizeLine('const x = "a\\"b" + 42; // done', 'js'))).toEqual([
      'keyword:const', 'plain: x = ', 'string:"a\\"b"', 'plain: + ', 'number:42', 'plain:; ', 'comment:// done',
    ]);
  });
  it('carries block comments and template literals across lines', () => {
    const a = tokenizeLine('a /* start', 'js');
    expect(a.state).toEqual({ end: '*/' });
    const b = tokenizeLine('still comment', 'js', a.state);
    expect(b.toks).toEqual([{ t: 'comment', v: 'still comment' }]);
    const c = tokenizeLine('end */ let', 'js', b.state);
    expect(c.toks.map((t) => t.t)).toEqual(['comment', 'plain', 'keyword']);
    expect(c.state).toBe('');
    expect(tokenizeLine('`open', 'js').state).toEqual({ end: '`' });
  });
  it('does not carry an unclosed ordinary string to the next line', () => {
    expect(tokenizeLine('"oops', 'json').state).toBe('');
  });
  it('treats HTML tags and Python triple quotes', () => {
    expect(tokenizeLine('<p class="x">hi</p>', 'html').toks.map((t) => t.t)).toEqual(['tag', 'plain', 'tag']);
    expect(tokenizeLine('s = """doc', 'py').state).toEqual({ end: '"""' });
  });
  it('is case-insensitive where the language is (SQL)', () => {
    expect(tokenizeLine('SELECT 1', 'sql').toks[0]).toEqual({ t: 'keyword', v: 'SELECT' });
  });
  it('keeps every character: concatenated runs equal the line', () => {
    for (const [line, lang] of [['let s = `a${1}`; /* x */ y', 'js'], ['<a href="#">t</a>', 'html'], ['x := 0x1F + .5e3', 'go']] as const)
      expect(tokenizeLine(line, lang).toks.map((t) => t.v).join('')).toBe(line);
  });
  it('LineHighlighter can start anywhere and still knows it is inside a comment', () => {
    const lines = ['/*', ' * note', ' */', 'var a;'];
    const h = new LineHighlighter(lines, 'js');
    expect(h.tokens(1)).toEqual([{ t: 'comment', v: ' * note' }]);
    expect(h.tokens(3)[0]).toEqual({ t: 'keyword', v: 'var' });
    expect(h.tokens(1)).toBe(h.tokens(1));
  });
  it('maps extensions to languages, and leaves unknown ones plain', () => {
    expect(langOfExt('TSX')).toBe('js');
    expect(langOfExt('txt')).toBeNull();
  });
});

describe('ID3v2 tags', () => {
  const synch = (n: number) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
  const frame = (id: string, body: number[]) => [...[...id].map((c) => c.charCodeAt(0)), ...synch(body.length), 0, 0, ...body];
  const text = (s: string) => [3, ...new TextEncoder().encode(s)];
  const tag = (frames: number[]) => new Uint8Array([...bytes('ID3'), 4, 0, 0, ...synch(frames.length), ...frames]);

  it('reads title, artist, album, year and cover only when present', () => {
    const pic = [3, ...bytes('image/png'), 0, 3, 0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1];
    const t = readId3v2(tag([...frame('TIT2', text('Étude')), ...frame('TPE1', text('A. Composer')), ...frame('TDRC', text('1999-05-01')), ...frame('APIC', pic)]));
    expect(t).toMatchObject({ title: 'Étude', artist: 'A. Composer', year: '1999' });
    expect(t?.album).toBeUndefined();
    expect(t?.picture?.mime).toBe('image/png');
    expect(t?.picture?.data[0]).toBe(0x89);
  });
  it('returns null when there is no tag or nothing useful in it', () => {
    expect(readId3v2(bytes('not a tag at all'))).toBeNull();
    expect(readId3v2(tag(frame('TXXX', text('x'))))).toBeNull();
    expect(id3Length(bytes('ID3', 4, 0, 0, 0, 0, 2, 0))).toBe(10 + 256);
  });
  it('does not run past a truncated tag', () => {
    const full = tag(frame('TIT2', text('Long title here')));
    expect(() => readId3v2(full.subarray(0, 18))).not.toThrow();
  });
});

describe('zoom and fit', () => {
  it('steps by a fixed ratio inside the limits', () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1.25, -1)).toBe(1);
    expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(stepZoom(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
  });
  it('fits width or whole page, and never returns 0', () => {
    expect(fitScale(400, 300, 800, 200, 'width')).toBe(0.5);
    expect(fitScale(400, 300, 200, 800, 'page')).toBe(0.375);
    expect(fitScale(0, 0, 10, 10, 'page')).toBe(1);
    expect(fitScale(100, 100, 0, 0, 'width')).toBe(1);
  });
});

describe('paging a long document', () => {
  const heights = Array.from({ length: 1000 }, () => 100);
  const off = pageOffsets(heights, 10, 8);
  it('lays pages out with a gap and a margin', () => {
    expect(off[0]).toBe(8);
    expect(off[1]).toBe(118);
    expect(off[1000]).toBe(8 + 1000 * 110 - 10 + 8);
  });
  it('windows only the pages near the viewport', () => {
    const [a, b] = pageWindow(off, heights, 55_000, 600, 200);
    expect(b - a).toBeLessThan(12);
    expect(a).toBeLessThanOrEqual(pageAt(off, heights, 55_000));
    expect(b).toBeGreaterThan(pageAt(off, heights, 55_600));
    expect(pageWindow(off, heights, 0, 600, 0)[0]).toBe(0);
    expect(pageWindow(off, heights, 1e9, 600, 0)).toEqual([999, 1000]);
    expect(pageWindow([0], [], 0, 10, 0)).toEqual([0, 0]);
  });
  it('finds the page under a line', () => {
    expect(pageAt(off, heights, 0)).toBe(0);
    expect(pageAt(off, heights, 118)).toBe(1);
    expect(pageAt(off, heights, 1e9)).toBe(999);
  });
});

describe('search and failures', () => {
  it('counts non-overlapping, case-insensitive matches', () => {
    expect(countMatches('Aaaa aA', 'aa')).toBe(3);
    expect(countMatches('abc', '')).toBe(0);
  });
  it('maps pdf.js and media failures', () => {
    expect(pdfProblem({ name: 'PasswordException' })).toBe('password');
    expect(pdfProblem({ name: 'InvalidPDFException' })).toBe('invalid');
    expect(pdfProblem(new Error('x'))).toBe('other');
    expect(mediaProblem(3)).toBe('decode');
    expect(mediaProblem(4)).toBe('unsupported');
    expect(mediaProblem(undefined)).toBe('other');
  });
});
