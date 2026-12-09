// Title, artist, album, year and cover of an MP3 from its ID3v2 tag, read from the stored bytes. Nothing is invented: a file with no
// tag (or in a format whose tags are not read here: only ID3v2 is) simply yields nothing, and the player shows the file name alone.
import { useEffect, useState } from 'react';
import { id3Length, readId3v2, type AudioTags } from '../../core/viewer';

/** A tag larger than this is not read: the cover alone can be several megabytes, but never this many in a well-formed file. */
const MAX_TAG = 16 * 1024 * 1024;

export interface AudioInfo { tags: AudioTags | null; coverUrl?: string }

export function useAudioTags(blob: Blob | undefined, enabled: boolean): AudioInfo {
  const [info, setInfo] = useState<AudioInfo & { blob?: Blob }>({ tags: null });
  useEffect(() => {
    if (!enabled || !blob) return;
    let alive = true;
    let url: string | undefined;
    void (async () => {
      const head = new Uint8Array(await blob.slice(0, 10).arrayBuffer());
      const len = id3Length(head);
      if (len === null || len > MAX_TAG) return alive && setInfo({ tags: null, blob });
      const tags = readId3v2(new Uint8Array(await blob.slice(0, len).arrayBuffer()));
      if (!alive) return;
      if (tags?.picture) url = URL.createObjectURL(new Blob([tags.picture.data.buffer as ArrayBuffer], { type: tags.picture.mime }));
      setInfo({ tags, coverUrl: url, blob });
    })().catch(() => alive && setInfo({ tags: null, blob }));
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [blob, enabled]);
  return info.blob === blob && enabled ? info : { tags: null };
}
