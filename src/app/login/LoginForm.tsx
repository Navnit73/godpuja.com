"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiClientError } from "@/lib/api";
import { setAuthState } from "@/lib/auth-state";
import { safeNext } from "@/lib/safe-next";
import { resetWishlist } from "@/lib/wishlist-store";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginForm() {
  const router = useRouter();
  const raw = useSearchParams().get("next");
  const next = safeNext(raw);
  // Customers return to the page that sent them here (checkout, account), never to /admin.
  const customerNext = raw && !raw.startsWith("/admin") ? safeNext(raw, "/account") : "/account";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const fieldErrors: { email?: string; password?: string } = {};
    if (!EMAIL_RE.test(cleanEmail)) fieldErrors.email = "Enter a valid email";
    if (!password) fieldErrors.password = "Password is required";
    else if (password.length > 200) fieldErrors.password = "Password is too long";
    if (fieldErrors.email || fieldErrors.password) {
      setErrors(fieldErrors);
      return;
    }
    setErrors({});
    setError(null);
    setIsSubmitting(true);
    try {
      const me = await api.post<{ role: string }>("/auth/login", { email: cleanEmail, password });
      setAuthState("in");
      resetWishlist(); // the hearts must ask again as this person
      // Customers have no admin access; send them to the storefront instead of bouncing back to /login.
      router.replace(me.role === "customer" ? customerNext : next);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.fields) setErrors({ email: err.fields.email, password: err.fields.password });
        setError(err.message);
      } else {
        setError("Could not sign in. Try again.");
      }
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {error && <p role="alert" className="alert-error">{error}</p>}
      <div>
        <label htmlFor="email" className="label">Email</label>
        <input id="email" name="email" type="email" autoComplete="email" className="input"
          value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!errors.email} />
        {errors.email && <p className="field-error">{errors.email}</p>}
      </div>
      <div>
        <label htmlFor="password" className="label">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" className="input"
          value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!errors.password} />
        {errors.password && <p className="field-error">{errors.password}</p>}
      </div>
      <button type="submit" disabled={isSubmitting} className="btn-primary w-full disabled:opacity-60">
        {isSubmitting ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
