import { createContext, useContext, useMemo, useState } from "react";

const PlaceSelectionContext = createContext({
  selectedKey: null,
  setSelectedKey: () => {},
});

export function placeKey(lat, lng, label = "") {
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return `${a.toFixed(5)},${b.toFixed(5)}:${String(label || "").trim().toLowerCase()}`;
}

export function PlaceSelectionProvider({ children }) {
  const [selectedKey, setSelectedKey] = useState(null);
  const value = useMemo(
    () => ({ selectedKey, setSelectedKey }),
    [selectedKey]
  );
  return (
    <PlaceSelectionContext.Provider value={value}>
      {children}
    </PlaceSelectionContext.Provider>
  );
}

export function usePlaceSelection() {
  return useContext(PlaceSelectionContext);
}
