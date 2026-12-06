"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { AuthError } from "@supabase/supabase-js";
import type { AuthPending, AuthProvider } from "@/lib/types";
import { browserSupabase } from "@/lib/supabase-browser";
import { AppleIcon, GoogleIcon } from "./icons";

export type AuthMode = "sign-up" | "sign-in";

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function authErrorMessage(error: AuthError) {
  const message = error.message.toLowerCase();
  if (error.code === "invalid_credentials" || message.includes("invalid login")) return "Грешен имейл или парола.";
  if (error.code === "email_not_confirmed" || message.includes("email not confirmed")) return "Потвърди имейла, преди да влезеш.";
  if (
    error.code === "user_already_exists"
    || message.includes("already registered")
    || message.includes("already been registered")
  ) return "Този имейл вече има акаунт. Влез.";
  if (error.code === "weak_password" || message.includes("password should be at least")) return "Паролата трябва да е поне 8 знака.";
  if (error.code === "over_request_rate_limit" || message.includes("security purposes") || message.includes("rate limit")) {
    return "Опитай отново след малко.";
  }
  if (message.includes("valid email") || message.includes("invalid format")) return "Въведи валиден имейл.";
  return "Нещо се обърка. Опитай отново.";
}

export function AuthMethods({
  appleEnabled,
  pending,
  initialMode = "sign-up",
  onModeChange,
  onContinue,
  onPending,
  onRememberReturn,
}: {
  appleEnabled: boolean;
  pending: AuthPending | null;
  initialMode?: AuthMode;
  onModeChange?: (mode: AuthMode) => void;
  onContinue: (provider: AuthProvider) => void;
  onPending: (pending: AuthPending | null) => void;
  onRememberReturn: () => void;
}) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const busy = pending !== null;
  const emailBusy = pending === "email";

  useEffect(() => {
    setMode(initialMode);
    setError(null);
    setNotice(null);
  }, [initialMode]);

  function switchMode(next: AuthMode) {
    setMode(next);
    setError(null);
    setNotice(null);
    onModeChange?.(next);
  }

  async function finishSession(path: string) {
    const response = await fetch("/api/auth/finish", { method: "POST", cache: "no-store" });
    if (!response.ok) throw new Error("finish");
    window.location.assign(path);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    const address = email.trim();
    if (!validEmail(address)) {
      setError(address ? "Въведи валиден имейл." : "Въведи имейл.");
      return;
    }
    if (mode === "sign-up" && password.length < 8) {
      setError("Паролата трябва да е поне 8 знака.");
      return;
    }
    if (!password) {
      setError("Въведи парола.");
      return;
    }

    const supabase = browserSupabase();
    if (!supabase) {
      setError("Входът още не е настроен.");
      return;
    }

    onRememberReturn();
    onPending("email");
    let signedIn = false;
    try {
      if (mode === "sign-up") {
        const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(window.location.pathname)}`;
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: address,
          password,
          options: { emailRedirectTo: redirectTo },
        });
        if (signUpError) {
          setError(authErrorMessage(signUpError));
          return;
        }
        if (!data.session) {
          if (data.user && data.user.identities?.length === 0) {
            setMode("sign-in");
            setError("Този имейл вече има акаунт. Влез.");
            return;
          }
          setNotice("Изпратихме линк за потвърждение. Отвори го, за да влезеш.");
          return;
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: address, password });
        if (signInError) {
          setError(authErrorMessage(signInError));
          return;
        }
      }
      await finishSession(window.location.pathname);
      signedIn = true;
    } catch {
      setError("Входът не успя. Опитай отново.");
    } finally {
      if (!signedIn) onPending(null);
    }
  }

  async function forgotPassword() {
    if (busy) return;
    setError(null);
    setNotice(null);
    const address = email.trim();
    if (!validEmail(address)) {
      setError(address ? "Въведи валиден имейл." : "Въведи имейл.");
      return;
    }
    const supabase = browserSupabase();
    if (!supabase) {
      setError("Входът още не е настроен.");
      return;
    }
    onRememberReturn();
    onPending("email");
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(address, {
        redirectTo: `${window.location.origin}/auth/reset`,
      });
      if (resetError) {
        setError(authErrorMessage(resetError));
        return;
      }
      setNotice("Изпратихме линк за нова парола.");
    } catch {
      setError("Нещо се обърка. Опитай отново.");
    } finally {
      onPending(null);
    }
  }

  return (
    <div className="auth-actions">
      <button className="auth-provider google" type="button" disabled={busy} onClick={() => onContinue("google")}>
        <GoogleIcon />
        <span>Продължи с Google</span>
      </button>
      {appleEnabled && (
        <button className="auth-provider" type="button" disabled={busy} onClick={() => onContinue("apple")}>
          <AppleIcon />
          <span>Продължи с Apple</span>
        </button>
      )}
      <p className="auth-divider">или</p>
      <form className="auth-form" onSubmit={(event) => void submit(event)} noValidate>
        <input
          className="auth-field"
          type="email"
          name="email"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          inputMode="email"
          placeholder="Имейл"
          aria-label="Имейл"
          value={email}
          disabled={busy}
          onChange={(event) => setEmail(event.target.value)}
        />
        <input
          className="auth-field"
          type="password"
          name="password"
          autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
          placeholder="Парола"
          aria-label="Парола"
          value={password}
          disabled={busy}
          onChange={(event) => setPassword(event.target.value)}
        />
        <button className="auth-submit" type="submit" disabled={busy}>
          {emailBusy ? "Моля, изчакай…" : mode === "sign-up" ? "Създай акаунт" : "Влез"}
        </button>
        {error && <p className="auth-error" role="alert">{error}</p>}
        {notice && <p className="auth-note" role="status">{notice}</p>}
        <div className="auth-links">
          <button
            type="button"
            disabled={busy}
            onClick={() => switchMode(mode === "sign-up" ? "sign-in" : "sign-up")}
          >
            {mode === "sign-up" ? "Вече имаш акаунт? Влез" : "Нямаш акаунт? Създай акаунт"}
          </button>
          {mode === "sign-in" && (
            <button type="button" disabled={busy} onClick={() => void forgotPassword()}>
              Забравена парола
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
