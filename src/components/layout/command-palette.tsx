"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  COMMAND_PALETTE_SHORTCUT,
  filterCommandPalette,
  isEditableTarget,
  type CommandPaletteItem
} from "@/services/command-palette";

/**
 * Keyboard command palette for primary navigation only. It never exposes
 * payment or mutation actions, ignores shortcuts while typing in editable
 * fields, and restores focus to the previously focused element on close.
 */
export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const results = useMemo(() => filterCommandPalette(query), [query]);
  const activeId =
    results.length > 0 ? `command-option-${results[activeIndex]?.id ?? results[0]?.id}` : undefined;

  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      const isOpenShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
      if (!isOpenShortcut) return;
      if (isEditableTarget(event.target)) return;

      event.preventDefault();
      if (open) {
        setOpen(false);
        return;
      }

      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setQuery("");
      setActiveIndex(0);
      setOpen(true);
    }

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
  }, [open]);

  function closePalette(restoreFocus = true) {
    setOpen(false);
    if (!restoreFocus) return;

    const previous = previousFocusRef.current;
    previousFocusRef.current = null;
    if (previous && document.contains(previous)) {
      previous.focus();
    } else {
      triggerRef.current?.focus();
    }
  }

  function runCommand(item: CommandPaletteItem) {
    setOpen(false);
    router.push(item.href);
  }

  function handleDialogKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closePalette();
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (results.length > 0) {
        setActiveIndex((current) => (current + 1) % results.length);
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length > 0) {
        setActiveIndex((current) => (current - 1 + results.length) % results.length);
      }
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(Math.max(0, results.length - 1));
      return;
    }

    if (event.key === "Enter") {
      const item = results[activeIndex] ?? results[0];
      if (item !== undefined) {
        event.preventDefault();
        runCommand(item);
      }
      return;
    }

    if (event.key === "Tab") {
      event.preventDefault();
    }
  }

  return (
    <>
      <div className="fixed bottom-4 right-4 z-40">
        <button
          ref={triggerRef}
          className="inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-900 shadow-sm transition-colors hover:bg-slate-50"
          onClick={() => {
            previousFocusRef.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
            setQuery("");
            setActiveIndex(0);
            setOpen(true);
          }}
          type="button"
          aria-haspopup="dialog"
          aria-label={`Open command palette (${COMMAND_PALETTE_SHORTCUT} or Command+K)`}
        >
          <Search aria-hidden="true" className="h-4 w-4" />
          Commands
          <kbd className="ml-1 rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
            {COMMAND_PALETTE_SHORTCUT}
          </kbd>
        </button>
      </div>
      <p className="sr-only">
        Keyboard navigation help: press {COMMAND_PALETTE_SHORTCUT} or Command+K to open the command
        palette. Use Up and Down arrows to move between commands, Enter to open a route, and Escape
        to close. Commands only navigate to primary routes.
      </p>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/40 p-4 pt-[10vh]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closePalette();
            }
          }}
        >
          <div
            ref={dialogRef}
            aria-label="Command palette"
            aria-modal="true"
            className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl"
            onKeyDown={handleDialogKeyDown}
            role="dialog"
          >
            <div className="border-b border-slate-200 p-3">
              <label className="sr-only" htmlFor="command-palette-search">
                Search commands
              </label>
              <input
                ref={inputRef}
                aria-activedescendant={activeId}
                aria-autocomplete="list"
                aria-controls="command-palette-list"
                aria-expanded="true"
                aria-label="Search commands"
                autoComplete="off"
                className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-100"
                id="command-palette-search"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                placeholder="Search primary routes..."
                role="combobox"
                type="text"
                value={query}
              />
            </div>
            <div className="max-h-80 overflow-y-auto p-2">
              {results.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-slate-600" role="status">
                  No matching commands.
                </p>
              ) : (
                <ul aria-label="Commands" id="command-palette-list" role="listbox">
                  {results.map((item, index) => {
                    const selected = index === activeIndex;
                    return (
                      <li
                        aria-selected={selected}
                        className={`flex cursor-pointer flex-col rounded-md px-3 py-2 text-sm ${
                          selected ? "bg-teal-50 text-teal-950" : "text-slate-700 hover:bg-slate-50"
                        }`}
                        id={`command-option-${item.id}`}
                        key={item.id}
                        onClick={() => runCommand(item)}
                        onMouseEnter={() => setActiveIndex(index)}
                        role="option"
                      >
                        <span className="font-medium">{item.label}</span>
                        <span className="text-xs text-slate-500">{item.description}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 text-xs text-slate-500">
              <span>Navigation only. Payments and seller changes are excluded.</span>
              <span>↑ ↓ to move · Enter to open · Esc to close</span>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
