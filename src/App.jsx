import React, { useCallback, useEffect, useState } from "react";
import Chat from "./Chat";
import Login from "./Login";
import { authClient } from "./chat/authClient";
import { DevChromeProvider } from "./devChrome";

function App() {
  const [session, setSession] = useState(undefined);

  const refreshSession = useCallback(async () => {
    const { data } = await authClient.getSession();
    setSession(data ?? null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    refreshSession().finally(() => {
      if (cancelled) return;
    });
    return () => {
      cancelled = true;
    };
  }, [refreshSession]);

  const handleSignOut = useCallback(async () => {
    await authClient.signOut();
    setSession(null);
  }, []);

  if (session === undefined) {
    return (
      <div className="flex h-svh items-center justify-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  if (!session?.user) {
    return <Login onSignedIn={refreshSession} />;
  }

  return (
    <DevChromeProvider>
      <div className="box-border flex h-svh flex-col p-1.5 sm:p-3 md:p-4">
        <div className="flex min-h-0 w-full min-w-0 flex-1 overflow-hidden rounded-xl sm:rounded-[1.25rem] border border-shell-ink/15 bg-card shadow-[0_18px_50px_-28px_rgba(26,53,48,0.55)]">
          <Chat user={session.user} onSignOut={handleSignOut} />
        </div>
      </div>
    </DevChromeProvider>
  );
}

export default App;
