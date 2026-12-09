# Connected services: what is real, what is not (A-19)

Verified by reading `src/core/thirdparty.ts`, `src/core/modules/thirdparty.ts` and `src/runtime/thirdparty.ts`. No live request was made
to any service in this pass, so **runtime behaviour against the live services is not verified**.

| Service | Module id | What the code does | Account / key | Status |
| --- | --- | --- | --- | --- |
| Apple Music | `tp-applemusic` | Details from the public iTunes Search API; 30 s sample. Full songs via MusicKit JS after the person signs in with their own Apple ID. | MusicKit needs a developer token pasted by the user; kept in `localStorage`, never in the program file. | Functional (unverified live) |
| Spotify | `tp-spotify` | Link metadata via oEmbed; plays in Spotify's own embedded player; a typed title is matched in the **Apple** catalogue. | Sign-in handled by the embed | Link embed, not a Spotify API integration |
| TIDAL | `tp-tidal` | Same as Spotify (embed player, Apple catalogue for titles). | Embed handles sign-in | Link embed |
| YouTube Music, SoundCloud | `tp-youtubemusic`, `tp-soundcloud` | oEmbed metadata + own embedded player. | — | Link embed |
| Deezer | `tp-deezer` | Public API for details/search; own embedded player. | none | Functional (unverified live) |
| YouTube, Vimeo, TikTok, X | `tp-*` | oEmbed metadata (title, creator, picture) + own embedded player. | — | Link embed |
| Instagram | `tp-instagram` | Embedded player only; no details without an account. | — | Embed only |

None of these is a placeholder, but most are **link-embed adapters**, not full API integrations. Playback depends on the third party's
embed being available in the visitor's region and on their platform terms.

## Privacy

Using a node sends the link or title to the named service (oEmbed / public API) and loads that service's embed iframe, which can set
its own cookies. Nothing is sent until a node is configured, and the section can be switched off in Settings
("Connected services"). Whether the in-app text discloses this clearly enough has not been reviewed.

## Branding and endorsement risk (not resolved)

* Each node uses the service's name and a brand colour (`brandlogos.tsx` draws the logo marks). Logo and colour use must be checked
  against each company's brand guidelines. **Requires professional/brand review before a public release.**
* Nicque is not affiliated with or endorsed by any of these companies (stated in `THIRD_PARTY_NOTICES.md`). The in-app wording
  should avoid implying a partnership.
* Platform terms (oEmbed usage, MusicKit developer-token handling, embedding of X/Instagram/TikTok) have not been reviewed.
* Nothing was removed: the integrations work as designed and the audit asked not to remove working integrations.
