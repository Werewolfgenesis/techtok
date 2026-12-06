"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { AuthError } from "@supabase/supabase-js";
import { browserSupabase } from "@/lib/supabase-browser";

function storedReturnPath() {
  try {
    const raw = window.sessionStorage.getItem("techtok-return");
    if (!raw) return "/";
    const stored = JSON.parse(raw) as { pathname?: string };
    const pathname = stored.pathname ?? "";
    if (pathname.startsWith("/") && !pathname.startsWith("//") && !pathname.includes("\\") && !pathname.includes("?")) {
      return pathname;
    }
  } catch {
    // A broken marker still returns the user to the feed.
  }
  return "/";
}

function passwordError(error: AuthError) {
  const message = error.message.toLowerCase();
  if (error.code === "weak_password" || message.includes("password should be at least")) return "Паролата трябва да е поне 8 знака.";
  if (error.code === "over_request_rate_limit" || message.includes("security purposes") || message.includes("rate limit")) {
    return "Опитай отново след малко.";
  }
  return "Нещо се обърка. Опитай отново.";
}

export function ResetPassword() {
  const [phase, setPhase] = useState<"loading" | "form" | "invalid">("loading");
  const [invalidMessage, setInvalidMessage] = useState("Линкът не е валиден или е изтекъл.");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const supabase = browserSupabase();
    if (!supabase) {
      setInvalidMessage("Входът още не е настроен.");
      setPhase("invalid");
      return;
    }
    const url = new URL(window.location.href);
    let ignore = false;
    const show = (next: "form" | "invalid") => {
      if (!ignore) setPhase(next);
    };
    const clean = () => {
      url.searchParams.delete("code");
      url.searchParams.delete("token_hash");
      url.searchParams.delete("type");
      const query = url.searchParams.toString();
      window.history.replaceState(null, "", query ? `${url.pathname}?${query}` : url.pathname);
    };

    void (async () => {
      if (url.searchParams.get("error")) {
        show("invalid");
        return;
      }
      const code = url.searchParams.get("code");
      if (code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) {
          show("invalid");
          return;
        }
        clean();
        show("form");
        return;
      }
      const tokenHash = url.searchParams.get("token_hash");
      if (tokenHash && url.searchParams.get("type") === "recovery") {
        const { error: verifyError } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
        if (verifyError) {
          show("invalid");
          return;
        }
        clean();
        show("form");
        return;
      }
      const { data, error: userError } = await supabase.auth.getUser();
      show(!userError && data.user ? "form" : "invalid");
    })();

    return () => {
      ignore = true;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    if (password.length < 8) {
      setError("Паролата трябва да е поне 8 знака.");
      return;
    }
    if (password !== confirm) {
      setError("Паролите не съвпадат.");
      return;
    }
    const supabase = browserSupabase();
    if (!supabase) {
      setError("Входът още не е настроен.");
      return;
    }
    setPending(true);
    try {
      if (!saved) {
        const { error: updateError } = await supabase.auth.updateUser({ password });
        if (updateError) {
          setError(passwordError(updateError));
          return;
        }
        setSaved(true);
      }
      const response = await fetch("/api/auth/finish", { method: "POST", cache: "no-store" });
      if (!response.ok) {
        setError("Входът не успя. Опитай отново.");
        return;
      }
      window.location.assign(storedReturnPath());
    } catch {
      setError("Нещо се обърка. Опитай отново.");
    } finally {
      setPending(false);
    }
  }

  if (phase === "loading") {
    return <main className="empty-page"><h1>Нова парола</h1><p>Зареждане…</p></main>;
  }

  if (phase === "invalid") {
    return (
      <main className="empty-page">
        <h1>Нова парола</h1>
        <p>{invalidMessage}</p>
        <a className="restart" href="/">Към лентата</a>
      </main>
    );
  }

  return (
    <main className="empty-page">
      <h1>Нова парола</h1>
      <p>Избери парола за акаунта си.</p>
      <form className="auth-form" onSubmit={(event) => void submit(event)} noValidate>
        <input
          className="auth-field"
          type="password"
          name="password"
          autoComplete="new-password"
          placeholder="Нова парола"
          aria-label="Нова парола"
          value={password}
          disabled={pending}
          onChange={(event) => setPassword(event.target.value)}
        />
        <input
          className="auth-field"
          type="password"
          name="confirm"
          autoComplete="new-password"
          placeholder="Повтори паролата"
          aria-label="Повтори паролата"
          value={confirm}
          disabled={pending}
          onChange={(event) => setConfirm(event.target.value)}
        />
        <button className="auth-submit" type="submit" disabled={pending}>
          {pending ? "Моля, изчакай…" : "Запази паролата"}
        </button>
        {error && <p className="auth-error" role="alert">{error}</p>}
      </form>
    </main>
  );
}
