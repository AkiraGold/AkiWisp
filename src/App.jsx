import React, { useCallback, useEffect, useState } from "react";
import Chat from "./Chat";
import UsageMeter from "./UsageMeter";
import { getStoredUsageSnapshot } from "./chatService";

function App() {
  const [usage, setUsage] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getStoredUsageSnapshot().then((snapshot) => {
      if (!cancelled) setUsage(snapshot);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleUsageChange = useCallback((next) => {
    setUsage(next);
  }, []);

  const handleModelChange = useCallback((modelId) => {
    getStoredUsageSnapshot(modelId).then(setUsage);
  }, []);

  return (
    <div className="min-h-screen">
      <header className="min-h-14 px-4 py-2 flex flex-wrap items-center justify-between gap-3 border-b">
        <h1 className="text-xl font-semibold">AkiWisp</h1>
        <UsageMeter usage={usage} />
      </header>
      <Chat onUsageChange={handleUsageChange} onModelChange={handleModelChange} />
    </div>
  );
}

export default App;
