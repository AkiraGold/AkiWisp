import React, { useEffect, useState } from "react";
import {
  getApiAccessToken,
  needsNetworkAccessCode,
  setApiAccessToken,
} from "./chat/accessToken";
import {
  createOpenAiEndpoint,
  deleteOpenAiEndpoint,
  discoverProviderModels,
  downloadBridgeBinary,
  fetchBridgeStatus,
  fetchOpenAiEndpoints,
  fetchProviderKeys,
  fetchProviderModels,
  putProviderKeys,
  putProviderModels,
} from "./chat/api";
import { authClient } from "./chat/authClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const OPENAI_PRESETS = [
  {
    id: "groq",
    label: "Groq",
    kind: "builtin",
    provider: "groq",
    baseUrl: "https://api.groq.com/openai/v1",
    hint: "api.groq.com/openai/v1",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    kind: "endpoint",
    baseUrl: "https://openrouter.ai/api/v1",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    kind: "endpoint",
    baseUrl: "https://api.deepseek.com/v1",
  },
  {
    id: "together",
    label: "Together",
    kind: "endpoint",
    baseUrl: "https://api.together.xyz/v1",
  },
  {
    id: "ollama",
    label: "Ollama",
    kind: "endpoint",
    baseUrl: "http://127.0.0.1:11434/v1",
    noKey: true,
  },
  {
    id: "custom",
    label: "Custom",
    kind: "endpoint",
    baseUrl: "",
  },
];

function passkeyLabel(passkey, index) {
  const named = String(passkey?.name || "").trim();
  if (named) return named;
  return `Passkey ${index + 1}`;
}

async function loadPasskeys() {
  const { data, error } = await authClient.passkey.listUserPasskeys();
  if (error) throw new Error(error.message || "Could not load passkeys");
  return Array.isArray(data) ? data : [];
}

export default function KeysSettings({ open, onClose, onSaved }) {
  const showAccessCode = needsNetworkAccessCode();
  const [screen, setScreen] = useState("list");
  const [status, setStatus] = useState(null);
  const [endpoints, setEndpoints] = useState([]);
  const [bridge, setBridge] = useState(null);
  const [passkeys, setPasskeys] = useState([]);
  const [passkeysLoaded, setPasskeysLoaded] = useState(false);
  const [managePasskeys, setManagePasskeys] = useState(false);
  const [justRegistered, setJustRegistered] = useState(false);
  const [presetId, setPresetId] = useState("groq");
  const [apiKey, setApiKey] = useState("");
  const [epLabel, setEpLabel] = useState("");
  const [epBaseUrl, setEpBaseUrl] = useState("");
  const [discovered, setDiscovered] = useState([]);
  const [selectedModels, setSelectedModels] = useState([]);
  const [manageTarget, setManageTarget] = useState(null);
  const [accessCode, setAccessCode] = useState("");
  const [showNetwork, setShowNetwork] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);

  const refresh = async () => {
    const [keys, keysList, endpointList, bridgeStatus] = await Promise.all([
      fetchProviderKeys(),
      loadPasskeys(),
      fetchOpenAiEndpoints(),
      fetchBridgeStatus().catch(() => null),
    ]);
    setStatus(keys);
    setPasskeys(keysList);
    setPasskeysLoaded(true);
    setEndpoints(endpointList);
    setBridge(bridgeStatus);
    return keys;
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setScreen("list");
    setError(null);
    setOk(null);
    setJustRegistered(false);
    setManagePasskeys(false);
    setApiKey("");
    setPresetId("groq");
    setEpLabel("");
    setEpBaseUrl("");
    setDiscovered([]);
    setSelectedModels([]);
    setManageTarget(null);
    setPasskeysLoaded(false);
    if (needsNetworkAccessCode()) setAccessCode(getApiAccessToken());
    refresh()
      .catch((err) => {
        if (!cancelled) setError(err.message || String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const hasPasskey = passkeysLoaded && passkeys.length > 0;
  const preset = OPENAI_PRESETS.find((row) => row.id === presetId) || OPENAI_PRESETS[0];
  const hasAnyProvider =
    status?.groq?.configured ||
    status?.anthropic?.configured ||
    endpoints.length > 0 ||
    bridge?.running;

  const goList = (message) => {
    setScreen("list");
    setApiKey("");
    setManageTarget(null);
    setDiscovered([]);
    setSelectedModels([]);
    setError(null);
    if (message) setOk(message);
  };

  const saveAccessCode = () => {
    setApiAccessToken(accessCode);
    setOk("Network access code saved for this browser.");
    setError(null);
    refresh().then((keys) => onSaved?.(keys)).catch((err) => setError(err.message || String(err)));
  };

  const registerPasskey = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    setJustRegistered(false);
    try {
      if (!window.PublicKeyCredential) {
        throw new Error("This browser doesn’t support passkeys.");
      }
      const { error: passError } = await authClient.passkey.addPasskey({
        name: "AkiWisp",
      });
      if (passError) throw new Error(passError.message || "Passkey failed");
      setPasskeys(await loadPasskeys());
      setPasskeysLoaded(true);
      setJustRegistered(true);
      setManagePasskeys(true);
    } catch (err) {
      const raw = err?.message || String(err);
      if (/rpId|relying party|invalid domain|secure context|NotAllowedError/i.test(raw)) {
        setError(
          "Passkey failed. Use http://localhost:5173 (not 127.0.0.1), allow the prompt, and try again."
        );
      } else {
        setError(raw);
      }
    } finally {
      setBusy(false);
    }
  };

  const removePasskey = async (id) => {
    setBusy(true);
    setError(null);
    try {
      const { error: delError } = await authClient.passkey.deletePasskey({ id });
      if (delError) throw new Error(delError.message || "Could not remove passkey");
      setPasskeys(await loadPasskeys());
      setJustRegistered(false);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const clearBuiltin = async (provider) => {
    setBusy(true);
    setError(null);
    try {
      const keys = await putProviderKeys({ [provider]: null });
      setStatus(keys);
      setOk(provider === "groq" ? "Removed Groq." : "Removed Anthropic.");
      onSaved?.(keys);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const removeEndpoint = async (id) => {
    setBusy(true);
    setError(null);
    try {
      await deleteOpenAiEndpoint(id);
      setEndpoints((prev) => prev.filter((row) => row.id !== id));
      setOk("Removed endpoint.");
      onSaved?.();
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const loadDiscoveredModels = async (kind = "openai") => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      let models = [];
      if (kind === "anthropic") {
        if (!apiKey.trim()) throw new Error("Enter an Anthropic API key first.");
        models = await discoverProviderModels({
          kind: "anthropic",
          apiKey: apiKey.trim(),
        });
      } else if (preset.kind === "builtin" && preset.provider === "groq") {
        if (!apiKey.trim()) throw new Error("Enter a Groq API key first.");
        models = await discoverProviderModels({
          kind: "groq",
          apiKey: apiKey.trim(),
        });
      } else {
        const baseUrl = (epBaseUrl.trim() || preset.baseUrl || "").trim();
        const key = preset.noKey ? "ollama-local" : apiKey.trim();
        if (!baseUrl) throw new Error("Base URL required.");
        if (!preset.noKey && !key) throw new Error("API key required.");
        models = await discoverProviderModels({
          kind: "openai",
          baseUrl,
          apiKey: key,
        });
      }
      setDiscovered(models);
      setSelectedModels([]);
      const chatCount = models.filter((row) => row.chat !== false).length;
      setOk(
        models.length
          ? `Loaded ${models.length} models${
              chatCount !== models.length ? ` (${chatCount} look chat-like)` : ""
            }. Select the ones you want.`
          : "No models returned."
      );
    } catch (err) {
      setDiscovered([]);
      setSelectedModels([]);
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleModel = (id) => {
    setSelectedModels((prev) =>
      prev.includes(id) ? prev.filter((row) => row !== id) : [...prev, id]
    );
  };

  const openManageModels = async (target) => {
    setBusy(true);
    setError(null);
    setOk(null);
    setManageTarget(target);
    setScreen("manage");
    setDiscovered([]);
    setSelectedModels([]);
    try {
      const result = await fetchProviderModels(target);
      const models = Array.isArray(result?.models) ? result.models : [];
      setManageTarget({
        ...target,
        label: result?.label || target.label,
      });
      setDiscovered(models);
      setSelectedModels(models.filter((row) => row.enabled).map((row) => row.id));
      setOk(
        models.length
          ? `Latest models · ${models.filter((row) => row.enabled).length} enabled`
          : "No models returned."
      );
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const saveManagedModels = async () => {
    if (!manageTarget) return;
    setBusy(true);
    setError(null);
    try {
      if (!selectedModels.length) {
        throw new Error("Enable at least one model.");
      }
      const result = await putProviderModels({
        kind: manageTarget.kind,
        id: manageTarget.id,
        modelIds: selectedModels,
      });
      const models = Array.isArray(result?.models) ? result.models : [];
      setDiscovered(models);
      setSelectedModels(models.filter((row) => row.enabled).map((row) => row.id));
      if (manageTarget.kind === "endpoint") {
        const endpoints = await fetchOpenAiEndpoints();
        setEndpoints(endpoints);
      }
      onSaved?.();
      goList(`Updated ${result?.label || manageTarget.label} models.`);
      setManageTarget(null);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const connectOpenAi = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      if (!selectedModels.length) {
        throw new Error("Load models and select at least one.");
      }
      if (preset.kind === "builtin" && preset.provider === "groq") {
        if (!apiKey.trim()) throw new Error("Enter a Groq API key.");
        const keys = await putProviderKeys({
          groq: apiKey.trim(),
          modelIds: selectedModels,
        });
        setStatus(keys);
        onSaved?.(keys);
        goList(`Groq connected · ${selectedModels.length} models.`);
        return;
      }

      const label = (epLabel.trim() || preset.label || "Custom").trim();
      const baseUrl = (epBaseUrl.trim() || preset.baseUrl || "").trim();
      const key = preset.noKey ? "ollama-local" : apiKey.trim();
      if (!baseUrl) throw new Error("Base URL required.");
      if (!preset.noKey && !key) throw new Error("API key required.");

      const endpoint = await createOpenAiEndpoint({
        label,
        baseUrl,
        models: selectedModels,
        apiKey: key,
      });
      setEndpoints((prev) =>
        [...prev.filter((row) => row.id !== endpoint.id), endpoint].sort((a, b) =>
          a.label.localeCompare(b.label)
        )
      );
      onSaved?.();
      goList(`Added ${endpoint.label} · ${selectedModels.length} models.`);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const connectAnthropic = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!apiKey.trim()) throw new Error("Enter an Anthropic API key.");
      if (!selectedModels.length) {
        throw new Error("Load models and select at least one.");
      }
      const keys = await putProviderKeys({
        anthropic: apiKey.trim(),
        modelIds: selectedModels,
      });
      setStatus(keys);
      onSaved?.(keys);
      goList(`Anthropic connected · ${selectedModels.length} models.`);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const downloadBridge = async () => {
    setBusy(true);
    setError(null);
    try {
      await downloadBridgeBinary();
      setOk("Downloaded akiwisp-bridge. Make it executable, then run it.");
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const title =
    screen === "list"
      ? "Connections"
      : screen === "pick"
        ? "Add provider"
        : screen === "manage"
          ? manageTarget?.label || "Models"
          : screen === "openai"
            ? "OpenAI-compatible"
            : screen === "anthropic"
              ? "Anthropic"
              : "Apple on-device";

  const subtitle =
    screen === "list"
      ? "Keys are encrypted for your account."
      : screen === "manage"
        ? "Enable the models you want in the chat picker."
        : null;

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
        className="relative z-10 max-h-[min(92svh,40rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-border/80 bg-card p-4 shadow-xl sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            {screen !== "list" ? (
              <button
                type="button"
                className="mb-1 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setError(null);
                  if (screen === "openai" || screen === "anthropic" || screen === "bridge") {
                    setScreen("pick");
                    return;
                  }
                  setManageTarget(null);
                  setDiscovered([]);
                  setSelectedModels([]);
                  setScreen("list");
                }}
              >
                ← Back
              </button>
            ) : null}
            <h2
              id="keys-settings-title"
              className="font-display text-lg font-medium tracking-tight"
            >
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            className="rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted"
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {showAccessCode && screen === "list" && !getApiAccessToken() ? (
            <div className="rounded-lg border border-mark/30 bg-mark/10 px-3 py-2 text-xs">
              Network access needs a code from the host’s .env.
              <button
                type="button"
                className="ml-2 font-medium text-mark hover:underline"
                onClick={() => setShowNetwork(true)}
              >
                Enter code
              </button>
            </div>
          ) : null}

          {screen === "list" ? (
            <>
              {!hasAnyProvider ? (
                <p className="text-sm text-muted-foreground">
                  No providers yet. Add one to start chatting.
                </p>
              ) : (
                <ul className="divide-y divide-border/70 rounded-lg border border-border/70">
                  {status?.groq?.configured ? (
                    <li className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium">Groq</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {status.groq.hint || "connected"} · OpenAI-compatible
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          className="text-xs text-mark hover:underline"
                          disabled={busy}
                          onClick={() =>
                            openManageModels({ kind: "groq", label: "Groq" })
                          }
                        >
                          Models
                        </button>
                        <button
                          type="button"
                          className="text-xs text-destructive hover:underline"
                          disabled={busy}
                          onClick={() => clearBuiltin("groq")}
                        >
                          Remove
                        </button>
                      </div>
                    </li>
                  ) : null}
                  {status?.anthropic?.configured ? (
                    <li className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium">Anthropic</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {status.anthropic.hint || "connected"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          className="text-xs text-mark hover:underline"
                          disabled={busy}
                          onClick={() =>
                            openManageModels({
                              kind: "anthropic",
                              label: "Anthropic",
                            })
                          }
                        >
                          Models
                        </button>
                        <button
                          type="button"
                          className="text-xs text-destructive hover:underline"
                          disabled={busy}
                          onClick={() => clearBuiltin("anthropic")}
                        >
                          Remove
                        </button>
                      </div>
                    </li>
                  ) : null}
                  {endpoints.map((endpoint) => (
                    <li
                      key={endpoint.id}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{endpoint.label}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {endpoint.baseUrl} ·{" "}
                          {(endpoint.models || []).length} model
                          {(endpoint.models || []).length === 1 ? "" : "s"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          className="text-xs text-mark hover:underline"
                          disabled={busy}
                          onClick={() =>
                            openManageModels({
                              kind: "endpoint",
                              id: endpoint.id,
                              label: endpoint.label,
                            })
                          }
                        >
                          Models
                        </button>
                        <button
                          type="button"
                          className="text-xs text-destructive hover:underline"
                          disabled={busy}
                          onClick={() => removeEndpoint(endpoint.id)}
                        >
                          Remove
                        </button>
                      </div>
                    </li>
                  ))}
                  {bridge?.running ? (
                    <li className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium">Apple on-device</p>
                        <p className="text-xs text-muted-foreground">
                          Connected
                          {bridge.modelAvailable === false
                            ? " · model unavailable"
                            : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="shrink-0 text-xs text-muted-foreground hover:underline"
                        onClick={() => setScreen("bridge")}
                      >
                        Details
                      </button>
                    </li>
                  ) : null}
                </ul>
              )}

              <Button
                type="button"
                className="w-full"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setOk(null);
                  setScreen("pick");
                }}
              >
                Add provider
              </Button>

              <div className="rounded-lg border border-border/70 px-3 py-2">
                {justRegistered ? (
                  <p className="text-sm font-semibold text-foreground">
                    Passkey registered
                  </p>
                ) : null}
                {hasPasskey ? (
                  <>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">
                        Passkey · {passkeys.length} device
                        {passkeys.length === 1 ? "" : "s"}
                      </span>
                      <button
                        type="button"
                        className="text-mark hover:underline"
                        onClick={() => setManagePasskeys((v) => !v)}
                      >
                        {managePasskeys ? "Hide" : "Manage"}
                      </button>
                    </div>
                    {managePasskeys ? (
                      <div className="mt-2 space-y-1.5">
                        {passkeys.map((passkey, index) => (
                          <div
                            key={passkey.id}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="truncate">
                              {passkeyLabel(passkey, index)}
                            </span>
                            <button
                              type="button"
                              className="text-destructive hover:underline"
                              disabled={busy}
                              onClick={() => removePasskey(passkey.id)}
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-8 px-2 text-xs"
                          disabled={busy}
                          onClick={registerPasskey}
                        >
                          {busy ? "Waiting…" : "Add another"}
                        </Button>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">
                      Sign in faster with a passkey
                    </span>
                    <button
                      type="button"
                      className="font-medium text-mark hover:underline"
                      disabled={busy}
                      onClick={registerPasskey}
                    >
                      Set up
                    </button>
                  </div>
                )}
              </div>

              {showAccessCode ? (
                <div className="rounded-lg border border-border/70 px-3 py-2">
                  <button
                    type="button"
                    className="flex w-full items-center justify-between text-xs"
                    onClick={() => setShowNetwork((v) => !v)}
                  >
                    <span className="text-muted-foreground">
                      Network access
                      {getApiAccessToken() ? " · saved" : " · code needed"}
                    </span>
                    <span className="text-mark">
                      {showNetwork ? "Hide" : "Edit"}
                    </span>
                  </button>
                  {showNetwork ? (
                    <div className="mt-2 space-y-2">
                      <Input
                        type="password"
                        autoComplete="off"
                        placeholder="AKI_WISP_API_TOKEN from host .env"
                        value={accessCode}
                        onChange={(e) => setAccessCode(e.target.value)}
                        disabled={busy}
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        className="w-full"
                        disabled={busy}
                        onClick={saveAccessCode}
                      >
                        Save code
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {!bridge?.running ? (
                <button
                  type="button"
                  className="w-full rounded-lg border border-dashed border-border/80 px-3 py-2 text-left text-xs text-muted-foreground hover:border-border hover:text-foreground"
                  onClick={() => setScreen("bridge")}
                >
                  Apple on-device bridge — download &amp; details
                </button>
              ) : null}
            </>
          ) : null}

          {screen === "pick" ? (
            <div className="space-y-2">
              <button
                type="button"
                className="w-full rounded-lg border border-border/80 px-3 py-3 text-left hover:bg-muted/40"
                onClick={() => {
                  setPresetId("groq");
                  setEpLabel("");
                  setEpBaseUrl("https://api.groq.com/openai/v1");
                  setApiKey("");
                  setDiscovered([]);
                  setSelectedModels([]);
                  setScreen("openai");
                }}
              >
                <p className="text-sm font-medium">OpenAI-compatible</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Groq, OpenRouter, DeepSeek, Ollama, or any /v1 endpoint.
                </p>
              </button>
              <button
                type="button"
                className="w-full rounded-lg border border-border/80 px-3 py-3 text-left hover:bg-muted/40"
                onClick={() => {
                  setApiKey("");
                  setDiscovered([]);
                  setSelectedModels([]);
                  setScreen("anthropic");
                }}
              >
                <p className="text-sm font-medium">Anthropic</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Claude models with your Anthropic API key.
                </p>
              </button>
              <button
                type="button"
                className="w-full rounded-lg border border-border/80 px-3 py-3 text-left hover:bg-muted/40"
                onClick={() => setScreen("bridge")}
              >
                <p className="text-sm font-medium">Apple on-device</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Run Apple’s on-device model on this Mac.
                </p>
              </button>
            </div>
          ) : null}

          {screen === "openai" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {OPENAI_PRESETS.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    className={
                      presetId === row.id
                        ? "rounded-md bg-foreground px-2 py-1 text-xs text-background"
                        : "rounded-md border border-border/80 px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
                    }
                    onClick={() => {
                      setPresetId(row.id);
                      setEpLabel(row.id === "custom" ? "" : row.label);
                      setEpBaseUrl(row.baseUrl || "");
                      setApiKey("");
                      setDiscovered([]);
                      setSelectedModels([]);
                    }}
                  >
                    {row.label}
                  </button>
                ))}
              </div>

              {preset.kind === "builtin" ? (
                <>
                  <p className="text-[11px] text-muted-foreground">
                    {preset.hint} · models loaded live from the API
                  </p>
                  <Input
                    type="password"
                    autoComplete="off"
                    placeholder="gsk_…"
                    value={apiKey}
                    onChange={(e) => {
                      setApiKey(e.target.value);
                      setDiscovered([]);
                      setSelectedModels([]);
                    }}
                    disabled={busy}
                  />
                </>
              ) : (
                <>
                  {preset.id === "custom" || !preset.baseUrl ? (
                    <>
                      <Input
                        placeholder="Label"
                        value={epLabel}
                        onChange={(e) => setEpLabel(e.target.value)}
                        disabled={busy}
                      />
                      <Input
                        placeholder="Base URL (https://…/v1)"
                        value={epBaseUrl}
                        onChange={(e) => {
                          setEpBaseUrl(e.target.value);
                          setDiscovered([]);
                          setSelectedModels([]);
                        }}
                        disabled={busy}
                        spellCheck={false}
                      />
                    </>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      {preset.baseUrl}
                    </p>
                  )}
                  {!preset.noKey ? (
                    <Input
                      type="password"
                      autoComplete="off"
                      placeholder="API key"
                      value={apiKey}
                      onChange={(e) => {
                        setApiKey(e.target.value);
                        setDiscovered([]);
                        setSelectedModels([]);
                      }}
                      disabled={busy}
                    />
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      No API key needed for local Ollama.
                    </p>
                  )}
                </>
              )}

              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={busy}
                onClick={() => loadDiscoveredModels("openai")}
              >
                {busy ? "Loading…" : "Load models"}
              </Button>

              {discovered.length ? (
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-border/70 p-2">
                  <div className="mb-1 flex flex-wrap gap-2 text-[11px]">
                    <button
                      type="button"
                      className="text-mark hover:underline"
                      onClick={() =>
                        setSelectedModels(
                          discovered
                            .filter((row) => row.chat !== false)
                            .map((row) => row.id)
                        )
                      }
                    >
                      Chat only
                    </button>
                    <button
                      type="button"
                      className="text-mark hover:underline"
                      onClick={() =>
                        setSelectedModels(discovered.map((row) => row.id))
                      }
                    >
                      All
                    </button>
                    <button
                      type="button"
                      className="text-muted-foreground hover:underline"
                      onClick={() => setSelectedModels([])}
                    >
                      None
                    </button>
                    <span className="text-muted-foreground">
                      {selectedModels.length}/{discovered.length}
                    </span>
                  </div>
                  {discovered.map((row) => (
                    <label
                      key={row.id}
                      className="flex cursor-pointer items-start gap-2 text-xs"
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={selectedModels.includes(row.id)}
                        onChange={() => toggleModel(row.id)}
                        disabled={busy}
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-foreground">
                          {row.label}
                          {row.chat === false ? (
                            <span className="ml-1 font-normal text-muted-foreground">
                              · non-chat?
                            </span>
                          ) : null}
                        </span>
                        {row.label !== row.id ? (
                          <span className="block truncate text-muted-foreground">
                            {row.id}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  ))}
                </div>
              ) : null}

              <Button
                type="button"
                className="w-full"
                disabled={busy || !selectedModels.length}
                onClick={connectOpenAi}
              >
                {busy ? "Connecting…" : "Connect"}
              </Button>
            </div>
          ) : null}

          {screen === "anthropic" ? (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Anthropic uses its own Messages API. Models are loaded live from
                their API.
              </p>
              <Input
                type="password"
                autoComplete="off"
                placeholder="sk-ant-…"
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setDiscovered([]);
                  setSelectedModels([]);
                }}
                disabled={busy}
              />
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={busy}
                onClick={() => loadDiscoveredModels("anthropic")}
              >
                {busy ? "Loading…" : "Load models"}
              </Button>
              {discovered.length ? (
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-border/70 p-2">
                  <div className="mb-1 flex flex-wrap gap-2 text-[11px]">
                    <button
                      type="button"
                      className="text-mark hover:underline"
                      onClick={() =>
                        setSelectedModels(
                          discovered
                            .filter((row) => row.chat !== false)
                            .map((row) => row.id)
                        )
                      }
                    >
                      Chat only
                    </button>
                    <button
                      type="button"
                      className="text-mark hover:underline"
                      onClick={() =>
                        setSelectedModels(discovered.map((row) => row.id))
                      }
                    >
                      All
                    </button>
                    <button
                      type="button"
                      className="text-muted-foreground hover:underline"
                      onClick={() => setSelectedModels([])}
                    >
                      None
                    </button>
                    <span className="text-muted-foreground">
                      {selectedModels.length}/{discovered.length}
                    </span>
                  </div>
                  {discovered.map((row) => (
                    <label
                      key={row.id}
                      className="flex cursor-pointer items-start gap-2 text-xs"
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={selectedModels.includes(row.id)}
                        onChange={() => toggleModel(row.id)}
                        disabled={busy}
                      />
                      <span className="min-w-0 truncate font-medium text-foreground">
                        {row.label}
                      </span>
                    </label>
                  ))}
                </div>
              ) : null}
              <Button
                type="button"
                className="w-full"
                disabled={busy || !selectedModels.length}
                onClick={connectAnthropic}
              >
                {busy ? "Saving…" : "Save"}
              </Button>
            </div>
          ) : null}

          {screen === "manage" ? (
            <div className="space-y-3">
              {discovered.length ? (
                <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border/70 p-2">
                  <div className="mb-1 flex flex-wrap gap-2 text-[11px]">
                    <button
                      type="button"
                      className="text-mark hover:underline"
                      onClick={() =>
                        setSelectedModels(
                          discovered
                            .filter((row) => row.chat !== false)
                            .map((row) => row.id)
                        )
                      }
                    >
                      Chat only
                    </button>
                    <button
                      type="button"
                      className="text-mark hover:underline"
                      onClick={() =>
                        setSelectedModels(discovered.map((row) => row.id))
                      }
                    >
                      All
                    </button>
                    <button
                      type="button"
                      className="text-muted-foreground hover:underline"
                      onClick={() => setSelectedModels([])}
                    >
                      None
                    </button>
                    <span className="text-muted-foreground">
                      {selectedModels.length}/{discovered.length}
                    </span>
                  </div>
                  {discovered.map((row) => (
                    <label
                      key={row.id}
                      className="flex cursor-pointer items-start gap-2 text-xs"
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={selectedModels.includes(row.id)}
                        onChange={() => toggleModel(row.id)}
                        disabled={busy}
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-foreground">
                          {row.label}
                          {row.chat === false ? (
                            <span className="ml-1 font-normal text-muted-foreground">
                              · non-chat?
                            </span>
                          ) : null}
                        </span>
                        {row.label !== row.id ? (
                          <span className="block truncate text-muted-foreground">
                            {row.id}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {busy ? "Loading models…" : "No models loaded."}
                </p>
              )}
              <Button
                type="button"
                className="w-full"
                disabled={busy || !selectedModels.length}
                onClick={saveManagedModels}
              >
                {busy ? "Saving…" : "Save models"}
              </Button>
            </div>
          ) : null}

          {screen === "bridge" ? (
            <div className="space-y-3 text-xs text-muted-foreground">
              <p>
                A small helper that runs Apple’s on-device model on this Mac.
              </p>
              <p>
                Local only — it listens on this machine and doesn’t send prompts
                off it.
              </p>
              <p>
                Status:{" "}
                <span className="font-medium text-foreground">
                  {bridge?.running ? "Running" : "Not detected"}
                </span>
                {bridge?.tokenConfigured
                  ? " · host token set"
                  : " · set AKI_WISP_BRIDGE_TOKEN in host .env"}
              </p>
              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  className="w-full"
                  disabled={busy || bridge?.downloadAvailable === false}
                  onClick={downloadBridge}
                >
                  {busy
                    ? "Preparing…"
                    : bridge?.downloadAvailable
                      ? "Download bridge"
                      : "Build first (unavailable)"}
                </Button>
                <p className="text-[11px]">
                  Build: <code className="text-foreground">{bridge?.buildCommand || "bun run bridge:build"}</code>
                  <br />
                  Run: <code className="text-foreground">{bridge?.runCommand || "bun run bridge"}</code>
                </p>
                <p className="text-[11px]">
                  Same Mac only. Put the token the helper prints into the host
                  `.env` as <code className="text-foreground">AKI_WISP_BRIDGE_TOKEN</code>.
                </p>
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          {ok ? <p className="text-xs text-muted-foreground">{ok}</p> : null}

          {screen === "list" ? (
            <div className="flex justify-end pt-1">
              <Button type="button" variant="secondary" onClick={onClose}>
                Done
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
