// The Map and Globe pictures, loaded when the first one is on screen. All of NMS (the renderer, the vector-tile decoder, the baked world data) lives in the
// PlaceViews chunk, so a program without a map or a globe never downloads it. While the chunk is on its way the node shows the same empty frame the map
// has before it is drawn (same class, same size), so nothing moves when the picture arrives.
import { Suspense, lazy, type ComponentProps } from 'react';

const MapImpl = lazy(() => import('./PlaceViews').then((m) => ({ default: m.MapView })));
const GlobeImpl = lazy(() => import('./PlaceViews').then((m) => ({ default: m.GlobeView })));

type MapProps = ComponentProps<typeof import('./PlaceViews').MapView>;
type GlobeProps = ComponentProps<typeof import('./PlaceViews').GlobeView>;

export function MapView(props: MapProps) {
  return <Suspense fallback={<div className={`mapv dark ${props.interactive ? 'live' : ''}`} />}><MapImpl {...props} /></Suspense>;
}

export function GlobeView(props: GlobeProps) {
  return <Suspense fallback={<div className={`globev ${props.interactive ? 'live' : ''}`} />}><GlobeImpl {...props} /></Suspense>;
}
