import React, { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";

function groupModelsForPicker(models) {
  const groups = [];
  const indexByName = new Map();
  for (const model of models) {
    const name = model.group || model.provider || "Models";
    let entry = indexByName.get(name);
    if (!entry) {
      entry = { name, models: [] };
      indexByName.set(name, entry);
      groups.push(entry);
    }
    entry.models.push(model);
  }
  return groups;
}

function modelMatches(model, terms) {
  if (!terms.length) return true;
  const hay = `${model.label || ""} ${model.id} ${model.group || ""} ${model.provider || ""}`.toLowerCase();
  return terms.every((t) => hay.includes(t));
}

/** Single-select dropdown over the enabled model catalog (chat model, memory model, ...). */
export default function ChatModelSelect({
  models,
  value,
  onChange,
  disabled,
  placeholder = "Select model",
  menuPosition = "down",
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef(null);
  const searchRef = useRef(null);
  const active = models.find((m) => m.id === value) || models[0];
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = models.filter((m) => modelMatches(m, terms));
  const groups = groupModelsForPicker(filtered);
  const showSearch = models.length > 6;

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (open && showSearch) {
      searchRef.current?.focus();
    }
  }, [open, showSearch]);

  return (
    <div ref={rootRef} className="relative max-w-[16rem]">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Model"
        onClick={() => {
          setOpen((v) => !v);
          setQuery("");
        }}
        className="flex w-full max-w-[16rem] items-center gap-1.5 rounded-md border border-border/80 bg-card px-2 py-1 text-left text-xs text-foreground disabled:opacity-50"
      >
        <span className="min-w-0 flex-1 truncate">
          {active?.label || placeholder}
        </span>
        <svg
          viewBox="0 0 12 12"
          aria-hidden="true"
          className={`size-3 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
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
      </button>
      {open ? (
        <div
          className={`absolute left-0 z-40 w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-md border border-border bg-card shadow-lg ${
            menuPosition === "up" ? "bottom-full mb-1" : "top-full mt-1"
          }`}
        >
          {showSearch ? (
            <div className="border-b border-border/70 p-1.5">
              <Input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${models.length} models`}
                className="h-8 text-xs"
              />
            </div>
          ) : null}
          <ul role="listbox" className="max-h-56 overflow-y-auto py-1 text-xs">
            {filtered.length === 0 ? (
              <li className="px-2.5 py-2 text-muted-foreground">No matches</li>
            ) : (
              groups.map((group) => (
                <li key={group.name}>
                  {groups.length > 1 ? (
                    <div className="px-2.5 pt-1.5 pb-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      {group.name}
                    </div>
                  ) : null}
                  <ul>
                    {group.models.map((model) => {
                      const selected = model.id === (value || active?.id);
                      return (
                        <li key={model.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={selected}
                            className={`flex w-full px-2.5 py-1.5 text-left hover:bg-muted ${
                              selected ? "bg-muted/70 font-medium" : ""
                            }`}
                            onClick={() => {
                              onChange(model.id);
                              setOpen(false);
                              setQuery("");
                            }}
                          >
                            <span className="truncate">{model.label}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
