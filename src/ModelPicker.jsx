import React, { useDeferredValue, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";

const ROW_H = 44;
const OVERSCAN = 8;

function matches(row, terms) {
  if (!terms.length) return true;
  const hay = `${row.label || ""} ${row.id} ${row.group || ""}`.toLowerCase();
  return terms.every((t) => hay.includes(t));
}

export default function ModelPicker({
  models,
  selected,
  onChange,
  disabled = false,
  height = 352,
}) {
  const [query, setQuery] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const listRef = useRef(null);
  const deferred = useDeferredValue(query);

  const terms = useMemo(
    () => deferred.toLowerCase().split(/\s+/).filter(Boolean),
    [deferred]
  );
  const filtered = useMemo(
    () => models.filter((row) => matches(row, terms)),
    [models, terms]
  );
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const filteredSelected = filtered.reduce(
    (n, row) => n + (selectedSet.has(row.id) ? 1 : 0),
    0
  );
  const searching = terms.length > 0;

  const apply = (pick) => {
    const ids = filtered.filter(pick).map((row) => row.id);
    if (!searching) {
      onChange(ids);
      return;
    }
    // Replace selection only among current matches; leave the rest alone.
    const drop = new Set(filtered.map((row) => row.id));
    onChange([
      ...selected.filter((id) => !drop.has(id)),
      ...ids,
    ]);
  };
  const clear = () => {
    if (!searching) return onChange([]);
    const drop = new Set(filtered.map((row) => row.id));
    onChange(selected.filter((id) => !drop.has(id)));
  };

  const toggle = (id) =>
    onChange(
      selectedSet.has(id) ? selected.filter((x) => x !== id) : [...selected, id]
    );

  const resetScroll = () => {
    setScrollTop(0);
    if (listRef.current) listRef.current.scrollTop = 0;
  };

  const start = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const end = Math.min(
    filtered.length,
    Math.ceil((scrollTop + height) / ROW_H) + OVERSCAN
  );

  return (
    <div className="space-y-2">
      <Input
        type="search"
        placeholder={`Search ${models.length} models — name, id, or maker`}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          resetScroll();
        }}
        spellCheck={false}
        autoComplete="off"
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
        <button
          type="button"
          className="text-mark hover:underline"
          onClick={() => apply((row) => row.chat !== false)}
        >
          Chat only
        </button>
        <button
          type="button"
          className="text-mark hover:underline"
          onClick={() => apply(() => true)}
        >
          {searching ? "All matches" : "All"}
        </button>
        <button
          type="button"
          className="text-muted-foreground hover:underline"
          onClick={clear}
        >
          {searching ? "None of matches" : "None"}
        </button>
        <span className="ml-auto text-muted-foreground">
          {searching
            ? `${filtered.length} match${filtered.length === 1 ? "" : "es"} · ${filteredSelected} selected · `
            : ""}
          {selected.length}/{models.length} enabled
        </span>
      </div>
      {filtered.length ? (
        <div
          ref={listRef}
          className="overflow-y-auto rounded-md border border-border/70"
          style={{ height: Math.min(height, filtered.length * ROW_H) }}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        >
          <div style={{ height: filtered.length * ROW_H, position: "relative" }}>
            {filtered.slice(start, end).map((row, i) => (
              <label
                key={row.id}
                className="absolute inset-x-0 flex cursor-pointer items-center gap-2 px-2 text-xs hover:bg-muted/40"
                style={{ top: (start + i) * ROW_H, height: ROW_H }}
              >
                <input
                  type="checkbox"
                  checked={selectedSet.has(row.id)}
                  onChange={() => toggle(row.id)}
                  disabled={disabled}
                />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-foreground">
                    {row.label || row.id}
                    {row.chat === false ? (
                      <span className="ml-1 font-normal text-muted-foreground">
                        · non-chat?
                      </span>
                    ) : null}
                  </span>
                  <span className="block truncate text-muted-foreground">
                    {row.group && row.group !== row.label ? `${row.group} · ` : ""}
                    {row.id}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      ) : (
        <p className="rounded-md border border-dashed border-border/70 px-3 py-4 text-center text-xs text-muted-foreground">
          No models match “{deferred}”.
        </p>
      )}
    </div>
  );
}
