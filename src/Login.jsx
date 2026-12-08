import React, { useEffect, useState } from "react";
import {
  getApiAccessToken,
  needsNetworkAccessCode,
  setApiAccessToken,
} from "./chat/accessToken";
import { authAppOrigin } from "./chat/authOrigin";
import { authClient } from "./chat/authClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function magicLinkErrorMessage(code) {
  const key = String(code || "").trim();
  if (!key) return null;
  if (key === "INVALID_TOKEN") {
    return "That sign-in link is invalid or already used. Request a new one.";
  }
  if (key === "new_user_signup_disabled") {
    return "No account for that email yet.";
  }
  return `Sign-in failed (${key}). Request a new link.`;
}

export default function Login({ onSignedIn }) {
  const showAccessCode = needsNetworkAccessCode();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [accessCode, setAccessCode] = useState(() => getApiAccessToken());
  const [busy, setBusy] = useState(false);
  const [linkSentTo, setLinkSentTo] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const message = magicLinkErrorMessage(params.get("error"));
    if (!message) return;
    setError(message);
    window.history.replaceState({}, "", window.location.pathname);
  }, []);

  const withBusy = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const sendMagicLink = (event) => {
    event?.preventDefault?.();
    const address = email.trim();
    const displayName = username.trim();
    if (!displayName) {
      setError("Enter a username.");
      return;
    }
    if (!address) {
      setError("Enter your email.");
      return;
    }
    withBusy(async () => {
      const { error: sendError } = await authClient.signIn.magicLink({
        email: address,
        name: displayName,
        callbackURL: `${authAppOrigin()}/`,
      });
      if (sendError) throw new Error(sendError.message || "Could not send link");
      setLinkSentTo(address);
    });
  };

  const signInPasskey = () => {
    withBusy(async () => {
      const { error: passError } = await authClient.signIn.passkey();
      if (passError) throw new Error(passError.message || "Passkey sign-in failed");
      onSignedIn?.();
    });
  };

  const createWithPasskey = () => {
    const address = email.trim();
    const displayName = username.trim();
    if (!displayName) {
      setError("Enter a username.");
      return;
    }
    if (!address) {
      setError("Enter your email.");
      return;
    }
    withBusy(async () => {
      if (!window.PublicKeyCredential) {
        throw new Error("This browser doesn’t support passkeys.");
      }
      const { error: passError } = await authClient.passkey.addPasskey({
        name: displayName,
        createSession: true,
        context: JSON.stringify({ email: address, name: displayName }),
      });
      if (passError) {
        throw new Error(passError.message || "Could not create account with passkey");
      }
      onSignedIn?.();
    });
  };

  if (linkSentTo) {
    return (
      <div className="box-border flex h-svh flex-col items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl border border-border/80 bg-card p-5 shadow-xl">
          <h1 className="font-display text-2xl font-medium tracking-tight">
            Check your email
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            We sent a sign-in link to{" "}
            <span className="font-medium text-foreground">{linkSentTo}</span>.
            Open it on this device to continue.
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            No email? If EmailJS isn’t configured, the link is in the API
            terminal log.
          </p>

          {error ? (
            <p className="mt-3 text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <div className="mt-5 flex flex-col gap-2">
            <Button
              type="button"
              className="w-full"
              disabled={busy}
              onClick={() => sendMagicLink()}
            >
              {busy ? "Sending…" : "Resend link"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              disabled={busy}
              onClick={signInPasskey}
            >
              Continue with passkey
            </Button>
            <button
              type="button"
              className="mt-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
              disabled={busy}
              onClick={() => {
                setLinkSentTo(null);
                setError(null);
              }}
            >
              Use a different email
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="box-border flex h-svh flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl border border-border/80 bg-card p-5 shadow-xl">
        <h1 className="font-display text-2xl font-medium tracking-tight">
          AkiWisp
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          New accounts: username + email + passkey (or magic link). Returning:
          passkey or email link.
        </p>

        <form onSubmit={sendMagicLink} className="mt-5 space-y-3">
          {showAccessCode ? (
            <label className="block space-y-1.5">
              <span className="text-xs font-medium">Network access code</span>
              <Input
                type="password"
                autoComplete="off"
                placeholder="From the host .env (AKI_WISP_API_TOKEN)"
                value={accessCode}
                onChange={(e) => {
                  setAccessCode(e.target.value);
                  setApiAccessToken(e.target.value);
                }}
                disabled={busy}
              />
            </label>
          ) : null}
          <label className="block space-y-1.5">
            <span className="text-xs font-medium">Username</span>
            <Input
              type="text"
              autoComplete="username"
              required
              placeholder="Your name"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={busy}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium">Email</span>
            <Input
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
            />
          </label>
          <Button
            type="button"
            className="w-full"
            disabled={busy}
            onClick={createWithPasskey}
          >
            {busy ? "Waiting for device…" : "Create account with passkey"}
          </Button>
          <Button type="submit" variant="secondary" className="w-full" disabled={busy}>
            {busy ? "Sending…" : "Email me a link"}
          </Button>
        </form>

        <div className="my-4 flex items-center gap-2 text-[11px] text-muted-foreground">
          <span className="h-px flex-1 bg-border" />
          already have a passkey
          <span className="h-px flex-1 bg-border" />
        </div>

        <Button
          type="button"
          variant="secondary"
          className="w-full"
          disabled={busy}
          onClick={signInPasskey}
        >
          Continue with passkey
        </Button>

        {error ? (
          <p className="mt-3 text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
