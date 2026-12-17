// Source imported as a string (`import src from '…?raw'`): the PDF worker is bundled this way so the single-file build stays self-contained.
declare module '*?raw' {
  const source: string;
  export default source;
}

declare module '*?worker&inline' { const W: new () => Worker; export default W; }
