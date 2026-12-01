import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Design tokens: base spacing unit S = 4px, control sizes and type scale (no font families).
import "./ui/tokens.css";
import "./index.css";
import App from "./App";
// File Converter actor: registers the browser-side conversion runner.
import "./runtime/convert";
// Map and Globe: registers the place look-up (OpenStreetMap Nominatim).
import "./runtime/geocode";
// Third-Party Nuclei (music: Apple Music, Spotify, TIDAL, YouTube Music, Deezer, SoundCloud; video: YouTube, Vimeo, X, Instagram, TikTok):
// registers the song, album and video look-up and the Apple Music sign-in.
import "./runtime/thirdparty";
// Shell layer: loaded last so it overrides index.css / docs.css for shell selectors only.
import "./ui/shell.css";
// GUI layer: the redesigned surrounding interface (dark specimen theme). Scoped to shell containers; never targets nodes, canvas or map.
import "./ui/gui.css";
// System layer: spacing / control size / type scale of every shell surface, from the tokens. Geometry only; never nodes or pins.
import "./ui/system.css";
// Typography layer: loaded after everything else. Single source of every font stack; Chinese = Noto Sans SC / TC only.
import "./ui/typography.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
