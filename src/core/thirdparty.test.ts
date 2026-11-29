import { describe, expect, it } from 'vitest';
import { PROVIDERS, embedFor, isRefError, isVideoItem, parseRef, parseVideoRef } from './thirdparty';

const ok = <T,>(r: T | { error: string } | null): T => { expect(isRefError(r)).toBe(false); return r as T; };

describe('music links: YouTube Music, Deezer, SoundCloud', () => {
  it('reads YouTube Music songs and albums', () => {
    expect(ok(parseRef('youtubemusic', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM', 'auto'))).toMatchObject({ mode: 'link', type: 'song', id: 'dQw4w9WgXcQ' });
    expect(ok(parseRef('youtubemusic', 'https://music.youtube.com/playlist?list=OLAK5uy_abcdefghijk', 'auto'))).toMatchObject({ type: 'album', id: 'OLAK5uy_abcdefghijk' });
    expect(isRefError(parseRef('youtubemusic', 'https://music.youtube.com/playlist?list=PLabcdefghijkl', 'auto'))).toBe(true);
    expect(isRefError(parseRef('youtubemusic', 'https://www.deezer.com/track/1', 'auto'))).toBe(true);
  });
  it('reads Deezer links with or without a language, and refuses short links', () => {
    expect(ok(parseRef('deezer', 'https://www.deezer.com/en/track/3135556', 'auto'))).toMatchObject({ type: 'song', id: '3135556' });
    expect(ok(parseRef('deezer', 'deezer.com/album/302127', 'auto'))).toMatchObject({ type: 'album', id: '302127' });
    expect(isRefError(parseRef('deezer', 'https://link.deezer.com/s/abc', 'auto'))).toBe(true);
    expect(isRefError(parseRef('deezer', 'https://www.deezer.com/artist/27', 'auto'))).toBe(true);
  });
  it('reads SoundCloud tracks and sets, and types a title as a search', () => {
    expect(ok(parseRef('soundcloud', 'https://soundcloud.com/forss/flickermood?si=x', 'auto'))).toMatchObject({ type: 'song', id: 'forss/flickermood' });
    expect(ok(parseRef('soundcloud', 'https://soundcloud.com/forss/sets/soulhack', 'auto'))).toMatchObject({ type: 'album', id: 'forss/sets/soulhack' });
    expect(isRefError(parseRef('soundcloud', 'https://soundcloud.com/forss', 'auto'))).toBe(true);
    expect(parseRef('soundcloud', 'flickermood', 'auto')).toMatchObject({ mode: 'query' });
  });
  it('gives every music service an embedded player', () => {
    for (const id of ['youtubemusic', 'deezer', 'soundcloud'] as const) expect(embedFor(id, 'song', id === 'soundcloud' ? 'a/b' : '123')).toMatch(/^https:\/\//);
  });
});

describe('video links', () => {
  it('reads YouTube in all its shapes, with a start time', () => {
    for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ']) {
      expect(ok(parseVideoRef('youtube', u))).toMatchObject({ id: 'dQw4w9WgXcQ' });
    }
    expect(ok(parseVideoRef('youtube', 'https://youtu.be/dQw4w9WgXcQ?t=1m30s'))).toMatchObject({ start: 90 });
    expect(isRefError(parseVideoRef('youtube', 'https://www.youtube.com/playlist?list=PL1'))).toBe(true);
    expect(isRefError(parseVideoRef('youtube', 'cute cats'))).toBe(true);
  });
  it('reads Vimeo, X, Instagram and TikTok', () => {
    expect(ok(parseVideoRef('vimeo', 'https://vimeo.com/channels/staffpicks/76979871'))).toMatchObject({ id: '76979871' });
    expect(ok(parseVideoRef('vimeo', 'https://player.vimeo.com/video/76979871?h=abcdef1234'))).toMatchObject({ id: '76979871', hash: 'abcdef1234' });
    expect(ok(parseVideoRef('x', 'https://twitter.com/jack/status/20'.replace('20', '2000000000')))).toMatchObject({ id: '2000000000', user: 'jack' });
    expect(ok(parseVideoRef('instagram', 'https://www.instagram.com/reel/CuE2WNQs6vH/?igsh=1'))).toMatchObject({ id: 'CuE2WNQs6vH', shape: 'reel' });
    expect(ok(parseVideoRef('tiktok', 'https://www.tiktok.com/@scout2015/video/6718335390845095173'))).toMatchObject({ id: '6718335390845095173', user: 'scout2015' });
    expect(isRefError(parseVideoRef('tiktok', 'https://vm.tiktok.com/ZMabc/'))).toBe(true);
    expect(isRefError(parseVideoRef('vimeo', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'))).toBe(true);
  });
  it('knows the brand colours', () => {
    expect(PROVIDERS.x.color).toBe('#ffffff');
    expect(PROVIDERS.tiktok.color).toBe('#ffffff');
    expect(PROVIDERS.vimeo.color).toBe('#1ab7ea');
    expect(isVideoItem({ kind: 'video', provider: 'vimeo', embedUrl: 'https://player.vimeo.com/video/1' })).toBe(true);
  });
});
