import L from 'leaflet';
import { memo, useEffect, useMemo } from 'react';
import MarkerClusterGroup from 'react-leaflet-cluster';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';

import { statusLabels, typeLabels } from './CenterCard.jsx';

export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const DEFAULT_TILE_URL =
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const markerSymbols = {
  aid_center: '+',
  hospital: 'H',
  clinic: '●',
  water_point: '◆',
};

function createCenterIcon(center) {
  const inactive = center.operationalStatus !== 'active' ? ' inactive' : '';
  return L.divIcon({
    className: 'malaz-marker-wrapper',
    html: `<span class="malaz-marker ${center.type}${inactive}" aria-hidden="true"><b>${markerSymbols[center.type]}</b></span>`,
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

const CenterMarker = memo(function CenterMarker({ center, onSelect }) {
  const icon = useMemo(() => createCenterIcon(center), [center]);
  return (
    <Marker
      position={[center.location.latitude, center.location.longitude]}
      icon={icon}
      eventHandlers={{ click: () => onSelect(center.id) }}
      title={center.name}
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
}) {
  const tileUrl = import.meta.env.VITE_MAP_TILE_URL ?? DEFAULT_TILE_URL;
  return (
    <div className="map-frame" aria-label="خريطة مراكز الخدمات">
      <MapContainer
        center={[30.0444, 31.2357]}
        zoom={10}
        minZoom={8}
        maxZoom={18}
        scrollWheelZoom
        className="centers-map"
      >
        <TileLayer attribution={OSM_ATTRIBUTION} url={tileUrl} maxZoom={19} />
        <FitVisibleCenters centers={centers} userPosition={userPosition} />
        <MarkerClusterGroup
          chunkedLoading={import.meta.env.MODE !== 'test'}
          showCoverageOnHover={false}
          maxClusterRadius={48}
          spiderfyOnMaxZoom
          iconCreateFunction={createClusterIcon}
        >
          {centers.map((center) => (
            <CenterMarker key={center.id} center={center} onSelect={onSelect} />
          ))}
        </MarkerClusterGroup>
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
    </div>
  );
});
