import React, { useEffect, useId, useRef, useState } from "react";

const HOT_PCT = 90;

function formatCount(value) {
  if (value == null || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en", {
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
}

function quota(used, max) {
  const safeUsed = Math.max(0, Number(used) || 0);
  const safeMax = Number(max) > 0 ? Number(max) : null;
  const pct = safeMax ? Math.min(100, Math.round((safeUsed / safeMax) * 100)) : 0;
  return {
    used: safeUsed,
    max: safeMax,
    left: safeMax ? Math.max(0, safeMax - safeUsed) : null,
    pct,
    hot: pct >= HOT_PCT,
  };
}

function Chevron({ open }) {
  return (
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      className={`size-3 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none ${
        open ? "rotate-180" : ""
      }`}
    >
      <path
        d="M3 4.5 6 7.5 9 4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CostRow({ label, cost, note }) {
  return (
    <>
      <dt className="text-muted-foreground">
        {label}
        {note ? <span className="block text-[11px] opacity-80">{note}</span> : null}
      </dt>
      <dd className="text-right font-medium tabular-nums text-foreground">
        {cost?.costLabel || "$0"}
      </dd>
      <dd className="text-right tabular-nums text-muted-foreground">
        {cost?.costCzkLabel || "0 Kč"}
      </dd>
    </>
  );
}

function QuotaRow({ label, q, note }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-muted-foreground">{label}</span>
        <span
          className={`tabular-nums ${q.hot ? "font-medium text-destructive" : "text-foreground"}`}
        >
          {formatCount(q.used)}
          <span className="text-muted-foreground"> of {formatCount(q.max)}</span>
        </span>
      </div>
      <div className="mt-1 h-0.5 bg-muted">
        <div
          className={`h-full ${q.hot ? "bg-destructive" : "bg-foreground/60"}`}
          style={{ width: `${q.pct}%` }}
        />
      </div>
      {note ? <div className="mt-0.5 text-[11px] text-muted-foreground">{note}</div> : null}
    </div>
  );
}

export default function UsageMeter({ usage, placement = "down" }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!usage) return null;

  const requests = quota(usage.dailyRequests, usage.dailyRequestLimit);
  const tokens = quota(usage.dailyTokens, usage.dailyTokenLimit);
  const tpm =
    usage.remainingTokensPerMinute != null && usage.tokensPerMinuteLimit != null
      ? quota(
          usage.tokensPerMinuteLimit - usage.remainingTokensPerMinute,
          usage.tokensPerMinuteLimit
        )
      : null;

  const hottest = [
    { name: "requests", q: requests },
    { name: "tokens", q: tokens },
    { name: "tokens/min", q: tpm },
  ]
    .filter((entry) => entry.q?.hot)
    .sort((a, b) => b.q.pct - a.q.pct)[0];

  const lastTokensNote = usage.lastRequestTokens
    ? `${formatCount(usage.promptTokens)} in, ${formatCount(usage.completionTokens)} out`
    : null;

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        title="Usage details"
        className="flex min-w-0 items-baseline gap-x-3 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {usage.priced ? (
          <>
            <span className="whitespace-nowrap">
              <span className="text-sm font-semibold tabular-nums text-foreground">
                {usage.dailyCost?.costLabel || "$0"}
              </span>{" "}
              today
            </span>
            <span className="hidden whitespace-nowrap tabular-nums md:inline">
              {usage.monthCost?.costLabel || "$0"} this month
            </span>
            <span className="hidden whitespace-nowrap tabular-nums lg:inline">
              last {usage.lastRequestCost?.costLabel || "$0"}
            </span>
            {hottest ? (
              <span className="whitespace-nowrap font-medium text-destructive">
                {hottest.q.pct}% of {hottest.name}
              </span>
            ) : null}
          </>
        ) : (
          <>
            <span className="whitespace-nowrap">
              <span
                className={`text-sm font-semibold tabular-nums ${
                  requests.hot ? "text-destructive" : "text-foreground"
                }`}
              >
                {requests.left != null && requests.used >= (requests.max || 0)
                  ? formatCount(requests.used)
                  : formatCount(requests.left)}
              </span>{" "}
              {requests.left != null && requests.used >= (requests.max || 0)
                ? "requests today"
                : "requests left"}
            </span>
            <span
              className={`hidden whitespace-nowrap tabular-nums sm:inline ${
                tokens.hot ? "font-medium text-destructive" : ""
              }`}
            >
              {tokens.left != null && tokens.used >= (tokens.max || 0)
                ? `${formatCount(tokens.used)} today`
                : `${formatCount(tokens.left)} tokens left`}
            </span>
          </>
        )}
        <span className="self-center">
          <Chevron open={open} />
        </span>
      </button>

      {open ? (
        <div
          id={panelId}
          role="region"
          aria-label="Usage details"
          className={`absolute right-0 z-50 ${
            placement === "up" ? "bottom-full mb-2" : "top-full mt-2"
          } w-[min(19rem,calc(100vw-2rem))] rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-lg`}
        >
          {usage.priced ? (
            <dl className="grid grid-cols-[1fr_auto_auto] items-baseline gap-x-3 gap-y-1.5">
              <CostRow label="Today" cost={usage.dailyCost} />
              <CostRow label="This month" cost={usage.monthCost} />
              <CostRow label="Last reply" cost={usage.lastRequestCost} note={lastTokensNote} />
            </dl>
          ) : null}

          <div className={`space-y-2.5 ${usage.priced ? "mt-3 border-t pt-3" : ""}`}>
            <QuotaRow
              label="Requests today"
              q={requests}
              note={
                requests.hot
                  ? "Soft catalog cap — provider may still accept requests."
                  : null
              }
            />
            <QuotaRow
              label="Tokens today"
              q={tokens}
              note={
                tokens.hot
                  ? "Soft catalog cap — provider may still accept requests."
                  : null
              }
            />
            {tpm ? (
              <QuotaRow
                label="Tokens per minute"
                q={tpm}
                note={usage.resetTokens ? `Resets in ${usage.resetTokens}` : null}
              />
            ) : null}
            {!usage.priced && lastTokensNote ? (
              <p className="text-muted-foreground">Last reply: {lastTokensNote}</p>
            ) : null}
          </div>

          <p className="mt-3 text-[11px] leading-snug text-muted-foreground">
            {usage.modelId || "Selected model"}.{" "}
            {usage.priced
              ? "Estimated from list price + cache rates, Kč at 23 per dollar. "
              : ""}
            Days count in UTC
            {usage.resetRequests ? `; request window resets in ${usage.resetRequests}` : ""}.
          </p>
        </div>
      ) : null}
    </div>
  );
}
