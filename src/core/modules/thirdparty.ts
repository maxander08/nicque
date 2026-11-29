import type { Ctx, ModuleDef } from '../types';
import { PROVIDER_LIST, coverOf, getSub, requestMusic, type Provider, type Want } from '../thirdparty';
import { getLang } from '../../i18n';
import { out, sel, txt } from './kit';

// The Third-Party Nucleus section: one node for each app (Apple Music, Spotify, TIDAL). A node holds one song or one album, given as a
// link or as a typed title. Its face is the app's own logo; the details (cover, title, artist, year…) come out on pins, and the Item
// pin carries the whole song or album to a Projector, which plays it with its own player.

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

const GLYPH: Record<string, string> = { applemusic: 'AM', spotify: 'SP', tidal: 'TD' };

function runFor(P: Provider) {
  const ids = OUT_LIST.filter((o) => P.id === 'applemusic' || o.id !== 'subscribed').map((o) => o.id);
  return (c: Ctx) => {
    const none = () => ids.forEach((id) => c.emit(id, undefined));
    const r = requestMusic(P.id, c.str('link'), c.str('lookingFor') as Want, getLang());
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
  tidal: {
    summary: 'Holds one TIDAL song or album, and tells you about it.',
    runtime: 'Paste a song or album link from TIDAL into the Link or title setting. The Item pin carries it to a Projector, which plays it in TIDAL’s own player: sign in inside that player to hear the whole song, otherwise TIDAL plays a preview. TIDAL doesn’t share details for a link without an account, so for links the player shows the title and cover itself. If you type a title instead, the node finds the cover, artist, year and a 30-second sample in a public music catalogue, and the Projector links you to TIDAL to play it in full.',
    examples: ['TIDAL Item → Projector: see the track and play it.', 'TIDAL Title → Text Display: show what was found.'],
  },
};

export const thirdParty: ModuleDef[] = PROVIDER_LIST.map((P): ModuleDef => {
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
