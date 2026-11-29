import type { Ctx, ModuleDef } from '../types';
import { PROVIDER_LIST, coverOf, getSub, requestMusic, requestVideo, type MusicProviderId, type Provider, type VideoProviderId, type Want } from '../thirdparty';
import { getLang, tr } from '../../i18n';
import { out, sel, txt } from './kit';

// The Third-Party Nucleus section: one node for each app. The music apps (Apple Music, Spotify, TIDAL, YouTube Music, Deezer, SoundCloud)
// hold one song or one album, given as a link or as a typed title. The video apps (YouTube, Vimeo, X, Instagram, TikTok) hold one video,
// given as a link, and work the way a Video file does: the Item pin goes to a Projector, which plays it. Each node's face is the app's
// own logo; the details (cover, title, artist, year…) come out on pins, and the Item pin carries the whole thing to a Projector, which
// plays it with the app's own player.

const OUTS = {
  item: out('item', 'Item', 'data', 'The song or album as one value: wire it to a Projector to see it and play it. It holds the details, never the audio.', 'bottom'),
  cover: out('cover', 'Cover', 'image', 'The cover art as a picture, at most 256 px on its longer side.', 'bottom'),
  title: out('title', 'Title', 'text', 'The name of the song or album.', 'bottom'),
  artist: out('artist', 'Artist', 'text', 'The artist, or the artists as the service lists them.', 'bottom'),
  album: out('album', 'Album', 'text', 'The album a song is on. For an album, its own name.', 'bottom'),
  year: out('year', 'Year', 'num', 'The year of release.', 'right'),
  genre: out('genre', 'Genre', 'text', 'The main genre.', 'right'),
  tracks: out('tracks', 'Tracks', 'num', 'How many songs an album has. A song counts as 1.', 'right'),
  duration: out('duration', 'Duration', 'num', 'Length in seconds: of the song, or of the whole album.', 'right'),
  explicit: out('explicit', 'Explicit', 'bool', 'True when the service marks it as explicit.', 'right'),
  subscribed: out('subscribed', 'Subscribed', 'bool', 'Apple Music only: true when the person signed in here has an active Apple Music subscription, false when they don’t. No signal until they have signed in (open the node in the inspector).', 'right'),
};

const OUT_LIST = [OUTS.item, OUTS.cover, OUTS.title, OUTS.artist, OUTS.album, OUTS.year, OUTS.genre, OUTS.tracks, OUTS.duration, OUTS.explicit, OUTS.subscribed];

const GLYPH: Record<string, string> = { applemusic: 'AM', spotify: 'SP', tidal: 'TD', youtubemusic: 'YM', deezer: 'DZ', soundcloud: 'SC', youtube: 'YT', vimeo: 'VM', x: 'X', instagram: 'IG', tiktok: 'TT' };

// The video apps' pins: the same idea as a Video file's (Duration, Width, Height), plus what the service says about the video.
const V_OUTS = {
  item: out('item', 'Item', 'data', 'The video as one value: wire it to a Projector to see it and play it. It holds the details, never the video itself.', 'bottom'),
  cover: out('cover', 'Cover', 'image', 'The video’s picture as an image, at most 256 px on its longer side. Empty when the service shares none.', 'bottom'),
  title: out('title', 'Title', 'text', 'The title of the video, or the words of the post.', 'bottom'),
  author: out('author', 'Author', 'text', 'The channel, account or creator.', 'bottom'),
  year: out('year', 'Year', 'num', 'The year it was published, when the service says.', 'right'),
  duration: out('duration', 'Duration', 'num', 'Length of the video in seconds, when the service says.', 'right'),
  width: out('width', 'Width', 'num', 'Picture width in pixels, when the service says.', 'right'),
  height: out('height', 'Height', 'num', 'Picture height in pixels, when the service says.', 'right'),
};
const V_OUT_LIST = [V_OUTS.item, V_OUTS.cover, V_OUTS.title, V_OUTS.author, V_OUTS.year, V_OUTS.duration, V_OUTS.width, V_OUTS.height];

function runVideoFor(P: Provider) {
  const ids = V_OUT_LIST.map((o) => o.id);
  return (c: Ctx) => {
    const none = () => ids.forEach((id) => c.emit(id, undefined));
    const r = requestVideo(P.id as VideoProviderId, c.str('link'), getLang());
    if (!r) { none(); c.view({ state: 'empty' }); return; }
    if (r.status === 'pending') { none(); c.view({ state: 'loading' }); return; }
    if (r.status === 'error') { none(); c.view({ state: 'error', message: r.message }); c.warn(r.message); return; }
    const it = r.item;
    c.emit('item', it);
    const cover = coverOf(it.thumbnail);
    c.emit('cover', cover);
    c.emit('title', it.title || tr('{name} video', { name: P.name }));
    c.emit('author', it.author || undefined);
    c.emit('year', it.year ?? undefined);
    c.emit('duration', it.duration || undefined);
    c.emit('width', it.width || undefined);
    c.emit('height', it.height || undefined);
    c.view({ state: 'ready', item: it, hasCover: !!cover });
  };
}

function runFor(P: Provider) {
  const ids = OUT_LIST.filter((o) => P.id === 'applemusic' || o.id !== 'subscribed').map((o) => o.id);
  return (c: Ctx) => {
    const none = () => ids.forEach((id) => c.emit(id, undefined));
    const r = requestMusic(P.id as MusicProviderId, c.str('link'), c.str('lookingFor') as Want, getLang());
    if (!r) { none(); c.view({ state: 'empty' }); return; }
    if (r.status === 'pending') { none(); c.view({ state: 'loading' }); return; }
    if (r.status === 'error') { none(); c.view({ state: 'error', message: r.message }); c.warn(r.message); return; }
    const it = r.item;
    c.emit('item', it);
    const cover = coverOf(it.artwork);
    c.emit('cover', cover);
    c.emit('title', it.title);
    c.emit('artist', it.artist || undefined);
    c.emit('album', it.album || undefined);
    c.emit('year', it.year ?? undefined);
    c.emit('genre', it.genre || undefined);
    c.emit('tracks', it.trackCount || undefined);
    c.emit('duration', it.duration || undefined);
    c.emit('explicit', it.explicit);
    if (P.id === 'applemusic') {
      const s = getSub('applemusic').state;
      c.emit('subscribed', s === 'active' ? true : s === 'inactive' ? false : undefined);
    }
    c.view({ state: 'ready', item: it, hasCover: !!cover });
  };
}

const DOCS: Record<string, { summary: string; runtime: string; examples: string[] }> = {
  applemusic: {
    summary: 'Holds one Apple Music song or album, and tells you about it.',
    runtime: 'Paste a song or album link from Apple Music into the Link or title setting, or type a title and the node finds it. The cover, title, artist, album, year, genre, number of tracks and length come out on the pins, and the Item pin carries the whole thing to a Projector, which shows it with a player. Without signing in, the Projector plays the 30-second sample Apple offers openly. To play full songs, open the node in the inspector, paste your MusicKit developer token and sign in with your Apple ID: the node then checks that your Apple Music subscription is active (the Subscribed pin) and the Projector plays the whole song or album. The token and your sign-in stay in this browser and are never saved in the program.',
    examples: ['Apple Music Item → Projector: see the album and play it.', 'Apple Music Cover → Image Display: show the cover art.', 'Apple Music Tracks → Meter: plot how many songs an album has.'],
  },
  spotify: {
    summary: 'Holds one Spotify song or album, and tells you about it.',
    runtime: 'Paste a song or album link from Spotify into the Link or title setting. The cover and title come from Spotify, and the Item pin carries it to a Projector, which plays it in Spotify’s own player: sign in inside that player and a Premium account plays the whole song, otherwise Spotify plays a preview. If you type a title instead, the node finds the cover, artist, year and a 30-second sample in a public music catalogue, and the Projector links you to Spotify to play it in full. Spotify doesn’t share more details for a link without an account, so for links only the cover and title come out on the pins.',
    examples: ['Spotify Item → Projector: see the track and play it.', 'Spotify Cover → Image Display: show the cover art.'],
  },
  youtubemusic: {
    summary: 'Holds one YouTube Music song or album, and tells you about it.',
    runtime: 'Paste a song link (music.youtube.com/watch…) or an album link (the Share link, music.youtube.com/playlist?list=OLAK5uy…) from YouTube Music into the Link or title setting. The cover, title and artist come from YouTube, and the Item pin carries it to a Projector, which plays it in YouTube’s own player: sign in inside that player and a YouTube Music Premium account plays it without ads. If you type a title instead, the node finds the cover, artist, year and a 30-second sample in a public music catalogue, and the Projector links you to YouTube Music to play it in full. YouTube doesn’t share more details for a link, so for links only the cover, title and artist come out on the pins.',
    examples: ['YouTube Music Item → Projector: see the track and play it.', 'YouTube Music Cover → Image Display: show the cover art.'],
  },
  deezer: {
    summary: 'Holds one Deezer song or album, and tells you about it.',
    runtime: 'Paste a song or album link from Deezer into the Link or title setting, or type a title and the node finds it on Deezer. The cover, title, artist, album, year, genre, number of tracks and length come out on the pins, and the Item pin carries the whole thing to a Projector, which plays it in Deezer’s own player: sign in inside that player and a Deezer account plays the whole song, otherwise Deezer plays a 30-second preview. Short share links (link.deezer.com) can’t be followed from here: paste the full address instead.',
    examples: ['Deezer Item → Projector: see the album and play it.', 'Deezer Cover → Image Display: show the cover art.', 'Deezer Tracks → Meter: plot how many songs an album has.'],
  },
  soundcloud: {
    summary: 'Holds one SoundCloud song or album, and tells you about it.',
    runtime: 'Paste a track link (soundcloud.com/artist/track) or a set link (soundcloud.com/artist/sets/name) from SoundCloud into the Link or title setting. The cover, title and artist come from SoundCloud, and the Item pin carries it to a Projector, which plays it in SoundCloud’s own player. If you type a title instead, the node finds the cover, artist, year and a 30-second sample in a public music catalogue, and the Projector links you to SoundCloud to play it in full. SoundCloud doesn’t share more details for a link, so for links only the cover, title and artist come out on the pins.',
    examples: ['SoundCloud Item → Projector: see the track and play it.', 'SoundCloud Title → Text Display: show what was found.'],
  },
  tidal: {
    summary: 'Holds one TIDAL song or album, and tells you about it.',
    runtime: 'Paste a song or album link from TIDAL into the Link or title setting. The Item pin carries it to a Projector, which plays it in TIDAL’s own player: sign in inside that player to hear the whole song, otherwise TIDAL plays a preview. TIDAL doesn’t share details for a link without an account, so for links the player shows the title and cover itself. If you type a title instead, the node finds the cover, artist, year and a 30-second sample in a public music catalogue, and the Projector links you to TIDAL to play it in full.',
    examples: ['TIDAL Item → Projector: see the track and play it.', 'TIDAL Title → Text Display: show what was found.'],
  },
};

const VIDEO_DOCS: Record<string, { summary: string; runtime: string; examples: string[] }> = {
  youtube: {
    summary: 'Holds one YouTube video, and tells you about it.',
    runtime: 'Paste a video link from YouTube (a watch, youtu.be, Shorts or live link) into the Link setting. The title, channel and a picture come out on the pins, and the Item pin carries the video to a Projector, which plays it in YouTube’s own player, the way a Video file plays. A link with a time (…&t=90) starts there. Sign in inside the player to use your account. A video can’t be found by its title from here, so only links are taken.',
    examples: ['YouTube Item → Projector: watch the video.', 'YouTube Cover → Image Display: show the video’s picture.', 'YouTube Title → Text Display: show what the video is called.'],
  },
  vimeo: {
    summary: 'Holds one Vimeo video, and tells you about it.',
    runtime: 'Paste a video link from Vimeo into the Link setting. The title, creator, year, length, picture size and a picture come out on the pins, and the Item pin carries the video to a Projector, which plays it in Vimeo’s own player, the way a Video file plays. Private videos that share a link with a code (vimeo.com/123/abc…) work with that code in the link.',
    examples: ['Vimeo Item → Projector: watch the video.', 'Vimeo Duration → Meter: plot clip lengths.'],
  },
  x: {
    summary: 'Holds one post on X, and tells you about it.',
    runtime: 'Paste the link to a post on X (x.com or twitter.com, …/status/…) into the Link setting. The words of the post and the account come out on the pins, and the Item pin carries the post to a Projector, which shows it in X’s own player, with its video, the way a Video file plays. X doesn’t share a picture or the length of a video for a link.',
    examples: ['X Item → Projector: see the post and play its video.', 'X Title → Text Display: read the words of the post.'],
  },
  instagram: {
    summary: 'Holds one Instagram reel or post, and tells you about it.',
    runtime: 'Paste the link to a reel or post from Instagram (…/reel/… or …/p/…) into the Link setting. The Item pin carries it to a Projector, which plays it in Instagram’s own player, the way a Video file plays. Instagram shares nothing about a link without an account, so the player shows the title and creator itself. Private accounts can’t be shown.',
    examples: ['Instagram Item → Projector: watch the reel.'],
  },
  tiktok: {
    summary: 'Holds one TikTok video, and tells you about it.',
    runtime: 'Paste a video link from TikTok (tiktok.com/@name/video/…) into the Link setting. The caption, creator, picture size and a picture come out on the pins, and the Item pin carries the video to a Projector, which plays it in TikTok’s own player, the way a Video file plays. Short share links (vm.tiktok.com) can’t be followed from here: open them and paste the full address instead.',
    examples: ['TikTok Item → Projector: watch the video.', 'TikTok Cover → Image Display: show the video’s picture.'],
  },
};

const VIDEO_DOC_ERRORS = [
  'A link that isn’t from this service (or is a playlist, channel or profile) gives a warning.',
  'A video that can’t be found, is private or removed, or no connection to the service, gives a warning. Press Run again to retry.',
];

export const thirdParty: ModuleDef[] = PROVIDER_LIST.map((P): ModuleDef => {
  if (P.medium === 'video') {
    const v = VIDEO_DOCS[P.id];
    return {
      type: P.type, name: P.name, caption: P.name, category: 'Third-Party Nucleus', family: P.id, glyph: GLYPH[P.id], size: 'tall',
      keywords: `third party app video clip movie watch stream post reel short link ${P.name.toLowerCase()} cover player`,
      source: true,
      inputs: [],
      outputs: V_OUT_LIST,
      params: [
        txt('link', 'Link', '', `A link to one video on ${P.name}.`, { maxLength: 300, placeholder: P.example }),
      ],
      run: runVideoFor(P),
      doc: { summary: v.summary, runtime: v.runtime, errors: VIDEO_DOC_ERRORS, examples: v.examples },
    };
  }
  const d = DOCS[P.id];
  return {
    type: P.type, name: P.name, caption: P.name, category: 'Third-Party Nucleus', family: P.id, glyph: GLYPH[P.id], size: 'tall',
    keywords: `third party app music song album track artist stream ${P.name.toLowerCase()} cover playlist listen subscription`,
    source: true,
    inputs: [],
    outputs: OUT_LIST.filter((o) => P.id === 'applemusic' || o.id !== 'subscribed'),
    params: [
      txt('link', 'Link or title', '', `A link to a song or album on ${P.name}, or the title of one. A link says by itself whether it is a song or an album.`, { maxLength: 300, placeholder: P.example }),
      sel('lookingFor', 'Looking for', 'auto', [['auto', 'Automatic'], ['song', 'Song'], ['album', 'Album']], 'What a typed title is searched for. Automatic searches for songs. A link always decides for itself.'),
    ],
    run: runFor(P),
    doc: {
      summary: d.summary,
      runtime: d.runtime,
      errors: [
        'A link that isn’t from this service (or is a playlist, artist or video) gives a warning.',
        'A title that can’t be found, or no connection to the service, gives a warning. Press Run again to retry.',
      ],
      examples: d.examples,
    },
  };
});
