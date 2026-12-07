import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

export const DEV_CHROME_STORAGE_KEY = "akiwisp.devChrome";

const DevChromeContext = createContext({
  enabled: false,
  setEnabled: () => {},
});

function readStored() {
  try {
    return localStorage.getItem(DEV_CHROME_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function DevChromeProvider({ children }) {
  const [enabled, setEnabledState] = useState(readStored);

  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === DEV_CHROME_STORAGE_KEY) {
        setEnabledState(event.newValue === "1");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setEnabled = useCallback((next) => {
    setEnabledState((prev) => {
      const value = typeof next === "function" ? next(prev) : Boolean(next);
      try {
        localStorage.setItem(DEV_CHROME_STORAGE_KEY, value ? "1" : "0");
      } catch {
        /* ignore */
      }
      return value;
    });
  }, []);

  return (
    <DevChromeContext.Provider value={{ enabled, setEnabled }}>
      {children}
    </DevChromeContext.Provider>
  );
}

export function useDevChrome() {
  return useContext(DevChromeContext);
}
