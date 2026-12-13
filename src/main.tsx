import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Design tokens: base spacing unit S = 4px, control sizes and type scale (no font families); the node world's --n-* tokens; view stages.
import "./ui/tokens.css";
import "./index.css";
import App from "./App";
import { AppearanceRoot } from "./ui/appearance";
import { TooltipProvider } from "@/components/ui/tooltip";
// File Converter actor: registers the browser-side conversion runner.
import "./runtime/convert";
// Map and Globe: registers the place look-up (OpenStreetMap Nominatim).
import "./runtime/geocode";
// Connected Services (music: Apple Music, Spotify, TIDAL, YouTube Music, Deezer, SoundCloud; video: YouTube, Vimeo, X, Instagram, TikTok):
// registers the song, album and video look-up and the Apple Music sign-in.
import "./runtime/thirdparty";
// Shell layer: loaded last so it overrides index.css / docs.css for shell selectors only.
import "./ui/shell.css";
// GUI layer: the redesigned surrounding interface (dark specimen theme). Scoped to shell containers; never targets nodes, canvas or map.
import "./ui/gui.css";
// System layer: spacing / control size / type scale of every shell surface, from the tokens. Geometry only; never nodes or pins.
import "./ui/system.css";
// Node layer: frame, content edges, radii, rhythm and type roles of every node face, from the --n-* tokens. Never pins, wires or canvas.
import "./ui/nodes.css";
// View layer: one frame for every window stage (picture, plot, map, player), the floating stage controls, legends and shell leftovers.
import "./ui/views.css";
// Geometry layer: concentric radii for every shell surface (inner = outer − padding − border) and the selective glass material. Never nodes, pins or wires.
import "./ui/geometry.css";
// Docs rhythm: one measure, one spacing scale and concentric corners for the Docs window (guidelines in the file header, checked by docs-rhythm.test.ts).
import "./ui/docs/docs-rhythm.css";
// Typography layer: loaded after everything else. Single source of every font stack; Chinese = Noto Sans SC / TC only.
// Glass shell layer: neutral black/graphite tokens + Liquid Glass control geometry for the application chrome only (never nodes).
import "./ui/glass/glass-shell.css";
import "./ui/typography.css";
// Standardization layer: grabbers, the fixed toolbar, windowed Display sizes, selected-segment treatment. Never touches fonts, nodes or pins.
import "./ui/standard.css";
// Material layer: the single place the Liquid Glass on / off appearance of every canonical component is defined. Loaded last.
import "./ui/material.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppearanceRoot>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </AppearanceRoot>
  </StrictMode>
);
