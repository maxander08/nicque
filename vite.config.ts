import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** `viteSingleFile` inlines every asset, which turns the two Chinese typefaces into seven and a half megabytes of base64 the browser must download before a single line of
 *  the page shows (the page was 13.9 MB; the fonts were 7.8 MB of it). Small assets stay inline — the symbols, the Latin faces; the heavy ones are written next to the page
 *  and fetched only when they are used (their `unicode-range` keeps an English page from fetching them at all). Runs after viteSingleFile's own config hook (`enforce:
 *  "post"`, listed after it), so this is the value the build keeps. */
const externalizeHeavyAssets = (): Plugin => ({
  name: "externalize-heavy-assets",
  enforce: "post",
  config: (cfg) => {
    if (!cfg.build) cfg.build = {};
    cfg.build.assetsInlineLimit = (_file: string, content: Uint8Array) => content.length < 100_000;
  },
});

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile(), externalizeHeavyAssets()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
