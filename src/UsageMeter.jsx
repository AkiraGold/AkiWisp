function formatCount(value) {
  if (value == null || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en", {
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
}

function Meter({ label, used, max, hint }) {
  const safeMax = max > 0 ? max : 1;
  const safeUsed = Math.max(0, used ?? 0);
  const pct = Math.min(100, Math.round((safeUsed / safeMax) * 100));
  const hot = pct >= 90;

  return (
    <div className="min-w-[7.5rem]" title={hint}>
      <div className="flex justify-between gap-2 text-[11px] text-muted-foreground mb-0.5">
        <span>{label}</span>
        <span className={hot ? "text-destructive font-medium" : ""}>
          {formatCount(safeUsed)} / {formatCount(max)}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] ${
            hot ? "bg-destructive" : "bg-primary"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function UsageMeter({ usage }) {
  if (!usage) return null;

  const requestsUsed =
    usage.remainingRequests != null && usage.dailyRequestLimit != null
      ? usage.dailyRequestLimit - usage.remainingRequests
      : usage.dailyRequests;

  const tpmUsed =
    usage.remainingTokensPerMinute != null && usage.tokensPerMinuteLimit != null
      ? usage.tokensPerMinuteLimit - usage.remainingTokensPerMinute
      : null;

  return (
    <div className="flex flex-wrap items-end gap-4">
      <Meter
        label="Requests / day"
        used={requestsUsed}
        max={usage.dailyRequestLimit}
        hint={
          usage.resetRequests
            ? `Resets in ${usage.resetRequests}`
            : "Free tier request budget (RPD)"
        }
      />
      <Meter
        label="Tokens / day"
        used={usage.dailyTokens}
        max={usage.dailyTokenLimit}
        hint="Tracked locally against free-tier TPD (200k). Groq headers only expose TPM."
      />
      {tpmUsed != null && (
        <Meter
          label="Tokens / min"
          used={tpmUsed}
          max={usage.tokensPerMinuteLimit}
          hint={
            usage.resetTokens
              ? `Window resets in ${usage.resetTokens}`
              : "Live from Groq rate-limit headers (TPM)"
          }
        />
      )}
    </div>
  );
}
