"use client";

import { useEffect } from "react";

const MESSAGE = "You have unsaved changes. Leave this page without saving?";
const asked = new WeakSet<Event>(); // several dirty forms on one page (e.g. slot rows) ask once per click

/*
 * Browser Back button (tested in a real browser against Next 16's app router).
 *
 * While anything is unsaved: label the current history entry as a BASE and push one GUARD entry for the same url.
 * Next's patched pushState copies its router state into the guard, and on popstate Next re-renders the same tree,
 * so pressing Back only pops the guard: the page and the form stay as they are, and we can ask.
 *
 * Once the edits are saved, the guard/base pair is a duplicate of one page. Next may have reused the guard entry
 * (router.replace after "Create") or wiped our label on it (router.refresh), so we skip by id instead: landing on a
 * stale guard skips it; landing on a stale base skips it too, unless we just skipped its guard to get there.
 */
const GUARD = "__unsavedGuard";
const BASE = "__unsavedBase";
type State = Record<string, unknown> | null;

let dirtyCount = 0;
let currentId: string | null = null; // guard id of the active unsaved session
let consumed = false; // the user chose "leave", so this session's entries are real history, not leftovers
let leaving = false; // let the popstate caused by our own history.back() through
let justSkippedGuard = false;
let lastDir: "back" | "forward" = "back";
const stale = new Set<string>();

const state = () => window.history.state as State;
const newId = () => Math.random().toString(36).slice(2);

function pushGuard() {
  const st = state() ?? {};
  if (typeof st[GUARD] === "string") { currentId = st[GUARD] as string; stale.delete(currentId); return; } // guard already on top
  currentId ??= newId();
  // Spread keeps Next's own keys (__NA etc.), so its patched replaceState passes this through unchanged.
  window.history.replaceState({ ...st, [BASE]: currentId }, "");
  window.history.pushState({ [GUARD]: currentId }, "");
}

const skip = () => (lastDir === "forward" ? window.history.forward() : window.history.back());

function onPopState() {
  const skippedGuardBefore = justSkippedGuard;
  justSkippedGuard = false;
  if (leaving) { leaving = false; return; }
  if (dirtyCount > 0) {
    if (window.confirm(MESSAGE)) { leaving = true; consumed = true; window.history.back(); } // on to where they were going
    else pushGuard(); // stay: re-arm
    return;
  }
  const st = state() ?? {};
  const g = st[GUARD], b = st[BASE];
  if (typeof g === "string" && stale.has(g)) { justSkippedGuard = lastDir === "back"; skip(); return; }
  if (typeof b === "string" && stale.has(b) && !skippedGuardBefore) skip();
}

let installed = false;
function install() {
  if (installed) return;
  installed = true;
  window.addEventListener("popstate", onPopState);
  // Navigation API (where supported) tells Back from Forward, so a skip continues the way the user was going.
  const nav = (window as unknown as { navigation?: EventTarget & { currentEntry?: { index: number } } }).navigation;
  nav?.addEventListener("currententrychange", (e) => {
    // Only real Back/Forward moves: Next replaces the entry right after a traversal (from.index is then -1).
    const { from, navigationType } = e as Event & { from?: { index: number }; navigationType?: string };
    if (navigationType === "traverse" && from && from.index >= 0 && nav.currentEntry) lastDir = nav.currentEntry.index > from.index ? "forward" : "back";
  });
}

/** Warn before losing edits: tab close/reload, in-app link clicks (sidebar, breadcrumbs, back links) and the Back button. */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    install();
    if (++dirtyCount === 1) { consumed = false; pushGuard(); }
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    // Capture phase on document runs before Next's <Link> handler, which skips navigation when defaultPrevented.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || asked.has(e) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      asked.add(e);
      if (!window.confirm(MESSAGE)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      if (--dirtyCount === 0) {
        if (currentId && !consumed) stale.add(currentId);
        currentId = null;
      }
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
}
