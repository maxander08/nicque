// NMS — the looks of the four modes, for the Map and the Globe.
//   street     the program's own look: black ground and grey streets (or the light version of it)
//   night      deep blue ground, teal water and pale blue streets, the look of a night-time game map
//   satellite  Copernicus Sentinel-2 imagery, with the streets and names drawn over it
//   terrain    relief: elevation colours and hill shade, with water, rivers and only the main roads
export type Mode = 'street' | 'night' | 'satellite' | 'terrain';
export const MODES: Mode[] = ['street', 'night', 'satellite', 'terrain'];
export const isMode = (v: unknown): v is Mode => typeof v === 'string' && (MODES as string[]).includes(v);

/** The blue of a river: the Map writes the names of rivers in it, and the Globe draws its rivers in it, in every mode. */
export const RIVER_BLUE = '#6fa6c8';

/** The accent of the program: the colour of everything NMS highlights (a road, a section of road, a lane). */
export const ACCENT = '#ED734B';

type Road = { fill: string; casing: string; w: number };
export interface Palette {
  bg: string; land: string; water: string; waterEdge: string; park: string; wood: string; landuse: string; sand: string; farm: string; airport: string; apron: string; runway: string; taxiway: string;
  building: string; buildingEdge: string; boundary: string; coast: string;
  road: Record<'motorway' | 'primary' | 'secondary' | 'tertiary' | 'street' | 'service' | 'path', Road>;
  rail: string; river: string;
  label: string; halo: string; dim: string; placeLabel: string;
  /** drawn on top of imagery or relief: a light that is gentler than the full style */
  overlay: boolean;
}

const roads = (c: string[], casing: string, w = [4.4, 3.6, 3, 2.4, 1.9, 1.1, 0.7]): Palette['road'] => ({
  motorway: { fill: c[0], casing, w: w[0] }, primary: { fill: c[1], casing, w: w[1] }, secondary: { fill: c[2], casing, w: w[2] }, tertiary: { fill: c[3], casing, w: w[3] },
  street: { fill: c[4], casing, w: w[4] }, service: { fill: c[5], casing, w: w[5] }, path: { fill: c[6], casing, w: w[6] },
});

const STREET_DARK: Palette = {
  bg: '#050505', land: '#141414', water: '#08090a', waterEdge: '#2c3136', park: '#191b19', wood: '#171a17', landuse: '#171717', sand: '#1a1a18', farm: '#161616', airport: '#1b1b1b', apron: '#262626', runway: '#9a9a9a', taxiway: '#5e5e5e',
  building: '#202020', buildingEdge: '#2e2e2e', boundary: '#555555', coast: '#3a3f44',
  road: roads(['#9a9a9a', '#7e7e7e', '#686868', '#555555', '#444444', '#333333', '#2a2a2a'], '#050505'), rail: '#3c3c3c', river: '#2c3136',
  label: '#dcdcdc', halo: '#000000', dim: '#8a8a8a', placeLabel: '#f2f2f2', overlay: false,
};
const STREET_LIGHT: Palette = {
  bg: '#dcd9d2', land: '#f3f1ec', water: '#bcd7e6', waterEdge: '#9cc0d4', park: '#d8e7cc', wood: '#c9ddbd', landuse: '#ebe8e1', sand: '#f0e8cf', farm: '#eef0df', airport: '#e8e6ef', apron: '#dedbe8', runway: '#a7a3b8', taxiway: '#c5c1d3',
  building: '#e1ddd3', buildingEdge: '#cdc7ba', boundary: '#a39d92', coast: '#9cc0d4',
  road: roads(['#f2a65a', '#f7cf7d', '#fbe6a3', '#ffffff', '#ffffff', '#fafafa', '#d8cdbd'], '#c7c0b3'), rail: '#b8b2a7', river: '#9cc0d4',
  label: '#3b3b3b', halo: '#ffffff', dim: '#7a7a7a', placeLabel: '#1f1f1f', overlay: false,
};
const NIGHT: Palette = {
  bg: '#070d14', land: '#15212e', water: '#0a3550', waterEdge: '#14587d', park: '#15302f', wood: '#12292a', landuse: '#192735', sand: '#1d2d38', farm: '#16242f', airport: '#1b2b3a', apron: '#243a4f', runway: '#84abcc', taxiway: '#506f8b',
  building: '#21334a', buildingEdge: '#2e465f', boundary: '#4a7090', coast: '#1c6a94',
  road: roads(['#8cc4ea', '#6aa3cb', '#5588ac', '#44708f', '#36597a', '#2a4560', '#22384d'], '#0a121a'), rail: '#2e4a60', river: '#14587d',
  label: '#cfe6f5', halo: '#06101a', dim: '#7ea2bc', placeLabel: '#eaf6ff', overlay: false,
};
const SATELLITE: Palette = {
  ...STREET_DARK, apron: 'transparent', runway: 'rgba(255,255,255,.6)', taxiway: 'rgba(255,255,255,.36)', bg: '#0b1218', land: '#0b1218', water: '#0b1218', park: 'transparent', wood: 'transparent', landuse: 'transparent', building: 'transparent', buildingEdge: 'transparent',
  road: roads(['rgba(255,255,255,.75)', 'rgba(255,255,255,.62)', 'rgba(255,255,255,.5)', 'rgba(255,255,255,.4)', 'rgba(255,255,255,.3)', 'rgba(255,255,255,.2)', 'rgba(255,255,255,.14)'], 'rgba(0,0,0,.35)', [3, 2.6, 2.2, 1.8, 1.4, 0.9, 0.6]),
  label: '#ffffff', halo: 'rgba(0,0,0,.85)', dim: '#d6d6d6', placeLabel: '#ffffff', boundary: 'rgba(255,255,255,.55)', coast: 'rgba(255,255,255,.35)', overlay: true,
};
const TERRAIN: Palette = {
  ...STREET_LIGHT, bg: '#96c1db', land: '#dfe0b8', water: '#96c1db', waterEdge: '#6e9fbb', park: 'transparent', wood: 'rgba(86,130,80,.22)', landuse: 'transparent', building: 'transparent', buildingEdge: 'transparent',
  road: roads(['rgba(120,86,58,.85)', 'rgba(120,86,58,.7)', 'rgba(120,86,58,.55)', 'rgba(120,86,58,.4)', 'rgba(120,86,58,.28)', 'rgba(120,86,58,.18)', 'rgba(120,86,58,.1)'], 'rgba(255,255,255,.3)', [2.6, 2.2, 1.8, 1.4, 1.1, 0.8, 0.5]),
  boundary: '#7f5f46', river: '#6e9fbb', coast: '#6e9fbb', label: '#4a3a2c', halo: 'rgba(255,255,255,.8)', dim: '#6c5a49', placeLabel: '#2e2318', overlay: true,
};

export function paletteFor(mode: Mode, light = false): Palette {
  if (mode === 'night') return NIGHT;
  if (mode === 'satellite') return SATELLITE;
  if (mode === 'terrain') return TERRAIN;
  return light ? STREET_LIGHT : STREET_DARK;
}
