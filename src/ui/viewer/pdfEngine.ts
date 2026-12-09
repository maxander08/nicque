// The one place that touches pdf.js (Apache-2.0). Imported only by PdfViewer, which is itself loaded on demand, so a program with no
// PDF in it never parses this code.
//
// pdf.js does its parsing in a Web Worker. The single-file build has no second file to point it at, so the worker's source is bundled
// as a string and started from a blob: URL. One URL serves every worker for the life of the page; each document gets its own worker,
// which the viewer terminates when the document is closed or replaced.
//
// The worker is started as a *classic* script, not a module: a page opened from disk (file://, which the README supports) has an opaque
// origin, and browsers refuse module workers from blob: URLs there. pdf.js ships its worker as an ES module whose only module syntax is
// the final `export{…}`; that statement is removed, and everything else, including the code that attaches to the message port, runs as is.
//
// The legacy build is used because it carries the polyfills older Safari and Firefox ESR need.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerSource from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?raw';

export { pdfjs };
export type { PDFDocumentProxy, PDFPageProxy, RenderTask, TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs';

let workerUrl: string | undefined;

export function createPdfWorker(): Worker {
  workerUrl ??= URL.createObjectURL(new Blob([workerSource.replace(/export\s*\{[^}]*\}\s*;?\s*$/, '')], { type: 'text/javascript' }));
  return new Worker(workerUrl);
}
