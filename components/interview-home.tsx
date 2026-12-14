"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthPending, AuthProvider } from "@/lib/types";
import { browserSupabase } from "@/lib/supabase-browser";
import { AuthSheet } from "./auth-sheet";
import { PlanOffers } from "./plan-offers";
import { api, type Entitlement, type HistoryItem, type SkillHint } from "./interview-types";

export function InterviewHome({
  signedIn,
  appleEnabled,
  authConfigured,
  checkout,
  authError,
}: {
  signedIn: boolean;
  appleEnabled: boolean;
  authConfigured: boolean;
  checkout: "success" | "cancel" | null;
  authError: boolean;
}) {
  const router = useRouter();
  const [authPrompt, setAuthPrompt] = useState<"interview" | null>(null);
  const [authPending, setAuthPending] = useState<AuthPending | null>(null);
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [role, setRole] = useState<string | null>(null);
  const [level, setLevel] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [hints, setHints] = useState<SkillHint[]>([]);
  const [error, setError] = useState<string | null>(authError ? "Входът не успя. Опитай отново." : null);
  const [waiting, setWaiting] = useState(checkout === "success");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    let stop = false;
    const load = () => api<Entitlement>("/api/interview/entitlement")
      .then((next) => {
        if (stop) return;
        setEntitlement(next);
        if (checkout === "success" && next.plan === "junior") setWaiting(true);
        else setWaiting(false);
      })
      .catch((loadError: unknown) => {
        if (!stop) setError(loadError instanceof Error ? loadError.message : "Не успях да заредя плана.");
      });
    void load();
    void api<{ sessions: HistoryItem[] }>("/api/interview/sessions").then((payload) => {
      if (!stop) setHistory(payload.sessions);
    }).catch(() => {});
    if (checkout !== "success") return () => { stop = true; };
    const timer = window.setInterval(() => void load(), 2000);
    const giveUp = window.setTimeout(() => {
      window.clearInterval(timer);
      setWaiting(false);
    }, 30_000);
    return () => {
      stop = true;
      window.clearInterval(timer);
      window.clearTimeout(giveUp);
    };
  }, [signedIn, checkout]);

  useEffect(() => {
    if (!role || !level) return;
    void api<{ hints: SkillHint[] }>(`/api/interview/hints?role=${role}&level=${level}`)
      .then((payload) => setHints(payload.hints))
      .catch(() => setHints([]));
  }, [role, level]);

  const roles = [...new Map((entitlement?.combinations ?? []).map((item) => [item.role, item.roleLabel])).entries()];
  const levels = (entitlement?.combinations ?? []).filter((item) => item.role === role);
  const durations = entitlement?.durations ?? [];

  async function start() {
    if (!role || !level || !duration) return;
    setPending(true);
    setError(null);
    try {
      const session = await api<{ id: string }>("/api/interview/sessions", {
        body: { role, level, durationMinutes: duration },
      });
      router.push(`/interview/${session.id}`);
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : "Интервюто не тръгна.");
      setPending(false);
    }
  }

  async function continueWith(provider: AuthProvider) {
    if (!authConfigured) {
      setError("Входът още не е настроен.");
      return;
    }
    const supabase = browserSupabase();
    if (!supabase) {
      setError("Входът още не е настроен.");
      return;
    }
    window.sessionStorage.setItem("techtok-return", JSON.stringify({ pathname: "/interview" }));
    setAuthPending(provider);
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent("/interview")}`;
    const { error: authFailure } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo } });
    if (authFailure) {
      setAuthPending(null);
      setError("Входът не успя. Опитай отново.");
    }
  }

  return (
    <main className="interview-shell">
      <a className="interview-back" href="/">Към лентата</a>
      <h1>Interview Mode</h1>
      {!signedIn ? (
        <section className="interview-offer">
          <p>Едно безплатно интервю показва същия тип обратна връзка като платените: силни страни, конкретни пропуски и следваща стъпка.</p>
          <button className="restart" type="button" onClick={() => setAuthPrompt("interview")}>Започни безплатното интервю</button>
        </section>
      ) : !entitlement ? (
        <p>Зареждане…</p>
      ) : (
        <>
          {waiting && <p role="status">Плащането се потвърждава. Планът ще се появи тук.</p>}
          {checkout === "cancel" && <p>Плащането е прекъснато. Планът не е сменен.</p>}
          <p className="interview-quota">
            {entitlement.planLabel}: {entitlement.remaining} от {entitlement.limit} интервюта
            {entitlement.periodEnd ? ` до ${new Date(entitlement.periodEnd).toLocaleDateString("bg-BG")}` : ""}.
          </p>
          {entitlement.openSession && (
            <a className="restart" href={`/interview/${entitlement.openSession.id}`}>Продължи интервюто</a>
          )}
          <fieldset className="interview-choice">
            <legend>Роля</legend>
            {roles.map(([value, label]) => (
              <button key={value} type="button" className={role === value ? "choice active" : "choice"} onClick={() => { setRole(value); setLevel(null); }}>{label}</button>
            ))}
          </fieldset>
          {role && (
            <fieldset className="interview-choice">
              <legend>Целево ниво</legend>
              {levels.map((item) => (
                <button key={item.level} type="button" className={level === item.level ? "choice active" : "choice"} onClick={() => setLevel(item.level)}>{item.levelLabel}</button>
              ))}
            </fieldset>
          )}
          <fieldset className="interview-choice">
            <legend>Продължителност</legend>
            {durations.map((minutes) => (
              <button key={minutes} type="button" className={duration === minutes ? "choice active" : "choice"} onClick={() => setDuration(minutes)}>{minutes} мин</button>
            ))}
          </fieldset>
          {hints.map((hint) => <p key={hint.topic} className="interview-hint">{hint.message}</p>)}
          <button className="restart" type="button" disabled={!role || !level || !duration || pending || entitlement.remaining <= 0} onClick={() => void start()}>
            {entitlement.plan === "junior" && !entitlement.trialUsed ? "Започни безплатните 5 минути" : "Започни интервю"}
          </button>
          {entitlement.remaining <= 0 && <p>Квотата за този период е изчерпана.</p>}
          <PlanOffers
            entitlement={entitlement}
            onChanged={() => { void api<Entitlement>("/api/interview/entitlement").then(setEntitlement); }}
          />
          {history.length > 0 && (
            <section>
              <h2>История</h2>
              <ul className="interview-history">
                {history.map((item) => (
                  <li key={item.id}>
                    <a href={`/interview/${item.id}`}>
                      <strong>{item.title}</strong>
                      <span>{item.roleLabel} · {item.levelLabel}</span>
                      <span>{item.overallLabel ?? "Без обща оценка"}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <AuthSheet
        prompt={authPrompt}
        appleEnabled={appleEnabled}
        pending={authPending}
        onClose={() => setAuthPrompt(null)}
        onContinue={(provider) => void continueWith(provider)}
        onPending={setAuthPending}
        onRememberReturn={() => window.sessionStorage.setItem("techtok-return", JSON.stringify({ pathname: "/interview" }))}
      />
    </main>
  );
}
