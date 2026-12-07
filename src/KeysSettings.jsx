import React, { useEffect, useState } from "react";
import {
  getApiAccessToken,
  setApiAccessToken,
} from "./chat/accessToken";
import { fetchProviderKeys, putProviderKeys } from "./chat/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function sourceLabel(source) {
  if (source === "store") return "encrypted for this account";
  return "not set";
}

export default function KeysSettings({ open, onClose, onSaved }) {
  const [status, setStatus] = useState(null);
  const [groq, setGroq] = useState("");
  const [anthropic, setAnthropic] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    setOk(null);
    setGroq("");
    setAnthropic("");
    setAccessCode(getApiAccessToken());
    fetchProviderKeys()
      .then((keys) => {
        if (!cancelled) setStatus(keys);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const saveAccessCode = () => {
    setApiAccessToken(accessCode);
    setOk("Network access code saved for this browser tab.");
    setError(null);
    fetchProviderKeys()
      .then((keys) => {
        setStatus(keys);
        onSaved?.(keys);
      })
      .catch((err) => setError(err.message || String(err)));
  };

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      if (accessCode.trim() !== getApiAccessToken()) {
        setApiAccessToken(accessCode);
      }
      const patch = {};
      if (groq.trim()) patch.groq = groq.trim();
      if (anthropic.trim()) patch.anthropic = anthropic.trim();
      if (!Object.keys(patch).length) {
        setError("Enter at least one new provider key to save.");
        return;
      }
      const keys = await putProviderKeys(patch);
      setStatus(keys);
      setGroq("");
      setAnthropic("");
      setOk("Keys saved. Models will refresh.");
      onSaved?.(keys);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const clearStored = async (provider) => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const keys = await putProviderKeys({ [provider]: null });
      setStatus(keys);
      setOk(
        provider === "groq"
          ? "Cleared Groq key."
          : "Cleared Anthropic key."
      );
      onSaved?.(keys);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-shell-ink/40 p-3 sm:items-center">
      <button
        type="button"
        className="absolute inset-0 cursor-default"
        aria-label="Close settings"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="keys-settings-title"
        className="relative z-10 w-full max-w-md rounded-2xl border border-border/80 bg-card p-4 shadow-xl sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="keys-settings-title"
              className="font-display text-lg font-medium tracking-tight"
            >
              API keys
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              You provide the keys. Encrypted per account in the database.
              Clear turns the provider off.
            </p>
          </div>
          <button
            type="button"
            className="rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted"
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <form onSubmit={save} className="mt-4 space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-foreground">
              Network access code
            </span>
            <Input
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="AKI_WISP_API_TOKEN from the host .env"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value)}
              disabled={busy}
            />
            <span className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>Required on LAN. Stored in this tab only.</span>
              <button
                type="button"
                className="text-mark hover:underline"
                disabled={busy}
                onClick={saveAccessCode}
              >
                Save code
              </button>
            </span>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-foreground">Groq</span>
            <Input
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={
                status?.groq?.hint
                  ? `Saved ${status.groq.hint} — paste to replace`
                  : "gsk_…"
              }
              value={groq}
              onChange={(e) => setGroq(e.target.value)}
              disabled={busy}
            />
            <span className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>{sourceLabel(status?.groq?.source)}</span>
              {status?.groq?.source === "store" ? (
                <button
                  type="button"
                  className="text-destructive hover:underline"
                  disabled={busy}
                  onClick={() => clearStored("groq")}
                >
                  Clear saved
                </button>
              ) : null}
            </span>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-foreground">
              Anthropic
            </span>
            <Input
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={
                status?.anthropic?.hint
                  ? `Saved ${status.anthropic.hint} — paste to replace`
                  : "sk-ant-…"
              }
              value={anthropic}
              onChange={(e) => setAnthropic(e.target.value)}
              disabled={busy}
            />
            <span className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>{sourceLabel(status?.anthropic?.source)}</span>
              {status?.anthropic?.source === "store" ? (
                <button
                  type="button"
                  className="text-destructive hover:underline"
                  disabled={busy}
                  onClick={() => clearStored("anthropic")}
                >
                  Clear saved
                </button>
              ) : null}
            </span>
          </label>

          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          {ok ? <p className="text-xs text-muted-foreground">{ok}</p> : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={busy}
            >
              Done
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save keys"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
