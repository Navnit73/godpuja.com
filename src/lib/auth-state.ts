"use client";

import { useSyncExternalStore } from "react";

/**
 * Lightweight client auth state synced from the server header (`AccountSlot`).
 * Prevents anonymous storefront pages from firing 401 requests to `/api/account/wishlist` or `/api/account/reviews/*`.
 */
export type AuthState = "unknown" | "in" | "out";

let state: AuthState = "unknown";
const listeners = new Set<() => void>();

export function setAuthState(next: AuthState) {
  if (state === next) return;
  state = next;
  listeners.forEach((l) => l());
}

export function getAuthState(): AuthState {
  return state;
}

export function resetAuthState() {
  setAuthState("unknown");
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};

export const useAuthState = () => useSyncExternalStore(subscribe, () => state, () => "unknown" as AuthState);
