import React, { useCallback, useEffect, useState } from "react";
import Chat from "./Chat";
import UsageMeter from "./UsageMeter";
import { DevChromeProvider } from "./devChrome";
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
    <DevChromeProvider>
      <div className="box-border flex h-svh flex-col p-1.5 sm:p-3 md:p-4">
        <div className="flex min-h-0 w-full min-w-0 flex-1 overflow-hidden rounded-xl sm:rounded-[1.25rem] border border-shell-ink/15 bg-card shadow-[0_18px_50px_-28px_rgba(26,53,48,0.55)]">
          <Chat
            onUsageChange={handleUsageChange}
            onModelChange={handleModelChange}
            usageSlot={<UsageMeter usage={usage} placement="up" />}
          />
        </div>
      </div>
    </DevChromeProvider>
  );
}

export default App;
