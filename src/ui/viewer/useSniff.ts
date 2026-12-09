// What a file's first bytes say it is, so a viewer can tell a PNG named .pdf from a PDF.
import { useEffect, useState } from 'react';
import { sniffFormat, type Sniffed } from '../../core/viewer';

export function useSniff(blob: Blob | undefined): Sniffed | null {
  const [st, setSt] = useState<{ blob?: Blob; v: Sniffed | null }>({ v: null });
  useEffect(() => {
    if (!blob) return;
    let alive = true;
    blob.slice(0, 1024).arrayBuffer().then((b) => alive && setSt({ blob, v: sniffFormat(new Uint8Array(b)) })).catch(() => alive && setSt({ blob, v: null }));
    return () => { alive = false; };
  }, [blob]);
  return st.blob === blob ? st.v : null;
}
