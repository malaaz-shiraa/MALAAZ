import L from 'leaflet';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import MarkerClusterGroup from 'react-leaflet-cluster';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';

import { countLabel, nouns } from '../lib/format.js';
import {
  OSM_ATTRIBUTION,
  OSM_TILE_URL,
  tileProvider,
} from '../lib/map-tiles.js';
import { statusLabels, typeLabels } from './CenterCard.jsx';
import { MapUnavailableNotice } from './MapNotice.jsx';

export { OSM_ATTRIBUTION };
export const DEFAULT_TILE_URL = OSM_TILE_URL;

// Base-map health. A blocked or unreachable tile server must never hide the
// centers: markers keep rendering, and the user is offered the center list,
// which also works offline.
function useTileHealth() {
  const [state, setState] = useState(() =>
    globalThis.navigator?.onLine === false ? 'offline' : 'ok',
  );
  const counts = useRef({ loaded: 0, failed: 0 });
  useEffect(() => {
    const update = () => {
      counts.current = { loaded: 0, failed: 0 };
      setState(navigator.onLine === false ? 'offline' : 'ok');
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const eventHandlers = useMemo(
    () => ({
      tileload() {
        counts.current.loaded += 1;
        setState((current) => (current === 'failed' ? 'ok' : current));
      },
      tileerror() {
        counts.current.failed += 1;
        const { loaded, failed } = counts.current;
        if (failed >= 3 && failed > loaded) setState('failed');
      },
    }),
    [],
  );
  return { state, eventHandlers };
}

// Lucide icon geometry (ISC) inlined because Leaflet markers are HTML strings.
const markerGlyphs = {
  aid_center:
    '<path d="M11 14h2a2 2 0 0 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 16"/><path d="m14.45 13.39 5.05-4.694C20.196 8 21 6.85 21 5.75a2.75 2.75 0 0 0-4.797-1.837.276.276 0 0 1-.406 0A2.75 2.75 0 0 0 11 5.75c0 1.2.802 2.248 1.5 2.946L16 11.95"/><path d="m2 15 6 6"/><path d="m7 20 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a1 1 0 0 0-2.75-2.91"/>',
  hospital:
    '<path d="M12 7v4"/><path d="M14 21v-3a2 2 0 0 0-4 0v3"/><path d="M14 9h-4"/><path d="M18 11h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2"/><path d="M18 21V5a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16"/>',
  clinic:
    '<path d="M11 2v2"/><path d="M5 2v2"/><path d="M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1"/><path d="M8 15a6 6 0 0 0 12 0v-3"/><circle cx="20" cy="10" r="2"/>',
  water_point:
    '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
};

function createCenterIcon(center, selected, badge) {
  const classes = [
    'malaz-marker',
    center.type,
    center.operationalStatus !== 'active' && 'inactive',
    selected && 'selected',
  ]
    .filter(Boolean)
    .join(' ');
  const glyph = markerGlyphs[center.type] ?? markerGlyphs.aid_center;
  // Only an integer ever reaches the HTML string.
  const count = Number.isInteger(badge) ? badge : null;
  const badgeHtml =
    count === null
      ? ''
      : `<span class="malaz-marker-badge">${count > 999 ? '999+' : count}</span>`;
  return L.divIcon({
    className: 'malaz-marker-wrapper',
    html: `<span class="${classes}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${glyph}</svg>${badgeHtml}</span>`,
    iconSize: [34, 42],
    iconAnchor: [17, 40],
    popupAnchor: [0, -37],
  });
}

const userIcon = L.divIcon({
  className: 'malaz-marker-wrapper',
  html: '<span class="user-location-marker" aria-hidden="true"></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

function createClusterIcon(cluster) {
  const count = cluster.getChildCount();
  return L.divIcon({
    className: 'malaz-cluster-wrapper',
    html: `<span class="malaz-cluster">${count}</span>`,
    iconSize: [44, 44],
  });
}

// Leaflet measures its container once and only listens to window resizes.
// When the surrounding layout changes (lazy content, grids reflowing, a
// panel opening), part of the map would stay grey. Keep it in sync.
function KeepMapSized() {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    if (typeof ResizeObserver === 'undefined') return undefined;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => map.invalidateSize({ pan: false }));
    });
    observer.observe(container);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [map]);
  return null;
}

function FitVisibleCenters({ centers, userPosition }) {
  const map = useMap();
  useEffect(() => {
    const points = centers.map((center) => [
      center.location.latitude,
      center.location.longitude,
    ]);
    if (userPosition)
      points.push([userPosition.latitude, userPosition.longitude]);
    if (points.length === 1) map.setView(points[0], 14);
    else if (points.length > 1)
      map.fitBounds(points, { padding: [35, 35], maxZoom: 14 });
  }, [centers, map, userPosition]);
  return null;
}

function RevealSelectedCenter({ centers, selectedId }) {
  const map = useMap();
  useEffect(() => {
    const center = centers.find((item) => item.id === selectedId);
    if (!center) return;
    const point = [center.location.latitude, center.location.longitude];
    if (!map.getBounds().contains(point)) map.panTo(point);
  }, [centers, map, selectedId]);
  return null;
}

const CenterMarker = memo(function CenterMarker({
  center,
  onSelect,
  selected,
  badge,
}) {
  const icon = useMemo(
    () => createCenterIcon(center, selected, badge),
    [center, selected, badge],
  );
  return (
    <Marker
      position={[center.location.latitude, center.location.longitude]}
      icon={icon}
      eventHandlers={{ click: () => onSelect(center.id) }}
      title={
        badge === undefined
          ? center.name
          : `${center.name} — ${countLabel(badge, nouns.requests)}`
      }
      alt={center.name}
      keyboard
      zIndexOffset={selected ? 1000 : 0}
    >
      <Popup>
        <div className="map-popup" dir="rtl">
          <strong>{center.name}</strong>
          <span>{typeLabels[center.type]}</span>
          <span>
            {center.location.city}، {center.location.governorate}
          </span>
          {center.phone && <span dir="ltr">{center.phone}</span>}
          <span className={`popup-status ${center.operationalStatus}`}>
            {statusLabels[center.operationalStatus]}
          </span>
        </div>
      </Popup>
    </Marker>
  );
});

export const CenterMap = memo(function CenterMap({
  centers,
  onSelect,
  userPosition,
  selectedId,
  badgeFor,
  onShowList,
  label = 'خريطة مراكز الخدمات',
}) {
  const tiles = useTileHealth();
  // Out-of-service centers stay outside the clusters so they are always
  // visible, in grey, at any zoom (the plan's "closed center turns grey").
  const inService = centers.filter((c) => c.operationalStatus === 'active');
  const outOfService = centers.filter((c) => c.operationalStatus !== 'active');
  return (
    <div className="map-frame" role="region" aria-label={label}>
      <MapContainer
        center={[30.0444, 31.2357]}
        zoom={10}
        minZoom={8}
        maxZoom={18}
        scrollWheelZoom
        className="centers-map"
      >
        <TileLayer
          url={tileProvider.url}
          attribution={tileProvider.attribution}
          maxZoom={tileProvider.maxZoom}
          referrerPolicy={tileProvider.referrerPolicy}
          keepBuffer={tileProvider.keepBuffer}
          eventHandlers={tiles.eventHandlers}
        />
        <KeepMapSized />
        <FitVisibleCenters centers={centers} userPosition={userPosition} />
        <RevealSelectedCenter centers={centers} selectedId={selectedId} />
        <MarkerClusterGroup
          chunkedLoading={import.meta.env.MODE !== 'test'}
          showCoverageOnHover={false}
          maxClusterRadius={48}
          spiderfyOnMaxZoom
          iconCreateFunction={createClusterIcon}
        >
          {inService.map((center) => (
            <CenterMarker
              key={center.id}
              center={center}
              onSelect={onSelect}
              selected={center.id === selectedId}
              badge={badgeFor ? badgeFor(center) : undefined}
            />
          ))}
        </MarkerClusterGroup>
        {outOfService.map((center) => (
          <CenterMarker
            key={center.id}
            center={center}
            onSelect={onSelect}
            selected={center.id === selectedId}
            badge={badgeFor ? badgeFor(center) : undefined}
          />
        ))}
        {userPosition && (
          <Marker
            position={[userPosition.latitude, userPosition.longitude]}
            icon={userIcon}
            title="موقعك التقريبي"
          >
            <Popup>موقعك التقريبي - لا يتم إرساله إلى الخادم.</Popup>
          </Marker>
        )}
      </MapContainer>
      {tiles.state !== 'ok' && (
        <MapUnavailableNotice reason={tiles.state} onShowList={onShowList} />
      )}
    </div>
  );
});
