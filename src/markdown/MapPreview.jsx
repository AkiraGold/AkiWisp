import { memo, useEffect, useRef, useState } from "react";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import { fetchGeocode } from "../chat/api";
import FenceFrame from "./FenceFrame";
import { placeKey, usePlaceSelection } from "./placeSelection";
import "leaflet/dist/leaflet.css";

function latLngFromObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const lat = Number(value.lat ?? value.latitude);
  const lng = Number(value.lng ?? value.lon ?? value.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return [lat, lng];
  return null;
}

function latLngFromPair(value, order = "latlng") {
  if (!Array.isArray(value) || value.length < 2) return null;
  const a = Number(value[0]);
  const b = Number(value[1]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return order === "lnglat" ? [b, a] : [a, b];
}

function pointQuery(point) {
  if (!point) return "";
  if (typeof point === "string") return point.trim();
  return String(
    point.query || point.address || point.place || point.label || point.name || ""
  ).trim();
}

function asEndpoint(point, fallbackLabel = "") {
  if (!point) return null;
  if (typeof point === "string") {
    return { query: point.trim(), label: point.trim() || fallbackLabel, latlng: null };
  }
  const latlng =
    point.latlng ||
    latLngFromObject(point) ||
    latLngFromPair(point, "latlng") ||
    latLngFromPair(point.coordinates, "lnglat");
  const query = pointQuery(point);
  if (!latlng && !query) return null;
  return {
    latlng,
    query,
    label: point.label || point.title || point.name || query || fallbackLabel,
  };
}

export function parseMapPayload(source) {
  const data = JSON.parse(source);

  if (data?.type === "FeatureCollection" || data?.type === "Feature") {
    return { kind: "geojson", geojson: data, mode: data.mode || "driving" };
  }

  if (Array.isArray(data) && data.length >= 2 && Number.isFinite(Number(data[0]))) {
    const center = latLngFromPair(data, "latlng");
    if (!center) throw new Error("Invalid coordinates");
    return {
      kind: "points",
      center,
      zoom: Number(data[2]) || 12,
      markers: [{ latlng: center, label: "", query: "" }],
      mode: "driving",
    };
  }

  const markers = [];
  if (Array.isArray(data.markers)) {
    for (const marker of data.markers) {
      const parsed = asEndpoint(marker);
      if (parsed?.latlng) markers.push(parsed);
    }
  }

  const origin = asEndpoint(data.origin || data.from, "You");
  const destination = asEndpoint(
    data.destination || data.to || data.destinationQuery,
    "Destination"
  );
  if (typeof data.destinationQuery === "string" && destination && !destination.query) {
    destination.query = data.destinationQuery.trim();
  }

  if (!markers.length) {
    if (origin?.latlng) markers.push(origin);
    if (destination?.latlng) markers.push(destination);
  }

  let center =
    latLngFromObject(data.center) ||
    latLngFromObject(data) ||
    latLngFromPair(data.center, "latlng") ||
    origin?.latlng ||
    destination?.latlng ||
    markers[0]?.latlng ||
    null;

  if (!center && !destination?.query && !markers.length) {
    throw new Error("Map needs coordinates or a destination address");
  }

  return {
    kind: destination?.query && !destination?.latlng ? "route" : "points",
    center,
    zoom: Number(data.zoom) || (markers.length > 1 ? 12 : 14),
    markers,
    origin,
    destination,
    mode: data.mode || data.travelmode || "driving",
    needsGeocode: Boolean(destination?.query && !destination?.latlng),
  };
}

async function resolvePayload(source) {
  const parsed = parseMapPayload(source);
  if (!parsed.needsGeocode || !parsed.destination?.query) return parsed;

  try {
    const geo = await fetchGeocode(parsed.destination.query);
    if (geo?.lat != null && geo?.lng != null) {
      const destination = {
        ...parsed.destination,
        latlng: [geo.lat, geo.lng],
        label: parsed.destination.label || geo.label || parsed.destination.query,
      };
      const markers = [...parsed.markers];
      if (!markers.some((m) => m.latlng?.[0] === geo.lat && m.latlng?.[1] === geo.lng)) {
        markers.push(destination);
      }
      return {
        ...parsed,
        kind: "points",
        destination,
        markers,
        center: parsed.center || destination.latlng,
        needsGeocode: false,
      };
    }
  } catch {
    // Links still work with address-only destination.
  }
  return parsed;
}

function MapPreview({ source, language = "map", defer = false }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const markersByKeyRef = useRef(new Map());
  const sourceRef = useRef("");
  const setSelectedKeyRef = useRef(() => {});
  const { selectedKey, setSelectedKey } = usePlaceSelection();
  setSelectedKeyRef.current = setSelectedKey;
  const [error, setError] = useState(null);
  const [payload, setPayload] = useState(null);
  const showMap = Boolean(
    payload &&
      (payload.kind === "geojson" ||
        payload.center ||
        payload.markers?.some((marker) => marker.latlng))
  );

  useEffect(() => {
    if (defer) return undefined;
    let cancelled = false;

    (async () => {
      try {
        const nextPayload = await resolvePayload(source);
        if (cancelled) return;
        setPayload(nextPayload);
        setError(null);

        const hasCoords =
          nextPayload.center ||
          nextPayload.markers?.some((marker) => marker.latlng) ||
          nextPayload.kind === "geojson";
        if (!hasCoords) return;

        const L = (await import("leaflet")).default;
        if (cancelled || !containerRef.current) return;

        if (!mapRef.current) {
          const map = L.map(containerRef.current, {
            scrollWheelZoom: false,
            attributionControl: true,
          });
          L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          }).addTo(map);
          mapRef.current = map;
        }

        if (sourceRef.current === source && layerRef.current && mapRef.current) {
          return;
        }
        sourceRef.current = source;

        const map = mapRef.current;
        if (layerRef.current) {
          map.removeLayer(layerRef.current);
          layerRef.current = null;
        }
        markersByKeyRef.current = new Map();

        const icon = L.icon({
          iconUrl: markerIcon,
          iconRetinaUrl: markerIcon2x,
          shadowUrl: markerShadow,
          iconSize: [25, 41],
          iconAnchor: [12, 41],
          popupAnchor: [1, -34],
          shadowSize: [41, 41],
        });

        if (nextPayload.kind === "geojson") {
          const layer = L.geoJSON(nextPayload.geojson, {
            pointToLayer: (_feature, latlng) => L.marker(latlng, { icon }),
            onEachFeature: (feature, featureLayer) => {
              const label =
                feature?.properties?.name ||
                feature?.properties?.title ||
                feature?.properties?.label;
              if (label) featureLayer.bindPopup(String(label));
              const coords = featureLayer.getLatLng?.();
              const key = coords
                ? placeKey(coords.lat, coords.lng, label || "")
                : null;
              if (key) {
                markersByKeyRef.current.set(key, featureLayer);
                featureLayer.on("click", () => setSelectedKeyRef.current(key));
              }
            },
          }).addTo(map);
          layerRef.current = layer;
          const bounds = layer.getBounds();
          if (bounds.isValid()) map.fitBounds(bounds.pad(0.2));
          else map.setView([20, 0], 2);
        } else {
          const group = L.featureGroup();
          for (const marker of nextPayload.markers) {
            if (!marker.latlng) continue;
            const m = L.marker(marker.latlng, { icon });
            if (marker.label) m.bindPopup(String(marker.label));
            const key = placeKey(
              marker.latlng[0],
              marker.latlng[1],
              marker.label || ""
            );
            if (key) {
              markersByKeyRef.current.set(key, m);
              m.on("click", () => setSelectedKeyRef.current(key));
            }
            group.addLayer(m);
          }
          if (group.getLayers().length) {
            group.addTo(map);
            layerRef.current = group;
            if (group.getLayers().length > 1) {
              map.fitBounds(group.getBounds().pad(0.25));
            } else {
              map.setView(nextPayload.center || group.getBounds().getCenter(), nextPayload.zoom);
            }
          }
        }

        window.setTimeout(() => map.invalidateSize(), 50);
      } catch (err) {
        if (!cancelled) {
          setPayload(null);
          setError(err?.message || "Failed to render map");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [defer, source]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      layerRef.current = null;
      markersByKeyRef.current = new Map();
      sourceRef.current = "";
    };
  }, []);

  useEffect(() => {
    if (!showMap || !mapRef.current) return undefined;
    const timer = window.setTimeout(() => mapRef.current?.invalidateSize(), 40);
    return () => window.clearTimeout(timer);
  }, [showMap]);

  useEffect(() => {
    if (!selectedKey) return;
    const marker = markersByKeyRef.current.get(selectedKey);
    if (!marker || !mapRef.current) return;
    if (marker.getLatLng) {
      mapRef.current.panTo(marker.getLatLng(), { animate: true });
    }
    if (marker.openPopup) marker.openPopup();
  }, [selectedKey]);

  if (defer) {
    return (
      <div className="code-block rich-fence">
        <div className="code-block__header">
          <span className="code-block__lang">{language}</span>
        </div>
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">Map preview when reply finishes…</div>
        </div>
      </div>
    );
  }

  return (
    <FenceFrame language={language} source={source} error={error}>
      <div
        ref={containerRef}
        className="rich-fence__map"
        hidden={!showMap}
      />
    </FenceFrame>
  );
}

export default memo(MapPreview);