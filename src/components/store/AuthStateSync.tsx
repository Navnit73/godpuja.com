"use client";

import { useEffect } from "react";
import { setAuthState } from "@/lib/auth-state";

/** Syncs server-verified session presence into client auth state (never mounted inside Suspense fallbacks). */
export default function AuthStateSync({ signedIn }: { signedIn: boolean }) {
  useEffect(() => {
    setAuthState(signedIn ? "in" : "out");
  }, [signedIn]);
  return null;
}
