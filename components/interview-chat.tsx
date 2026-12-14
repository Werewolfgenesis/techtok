"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PlanOffers } from "./plan-offers";
import { api, type Entitlement } from "./interview-types";

type Turn = {
  id: string;
  seq: number;
  author: "interviewer" | "candidate";
  input: "text" | "voice";
  content: string;
  status: "accepted" | "failed";
};

type SessionView = {
  id: string;
  roleLabel: string;
  levelLabel: string;
  kind: "trial" | "paid";
  state: "active" | "paused" | "finalizing" | "finished";
  title: string;
  remainingMs: number;
  serverNow: string;
  turns: Turn[];
  acceptedAnswers: number;
  canAnswer: boolean;
  canFinish: boolean;
  feedback: {
    status: string;
    overallLabel: string | null;
    coverage: { key: string; covered: boolean }[] | null;
    criteria: { key: string; title: string; assessment: string; examples: string[] }[] | null;
    strengths: string | null;
    gaps: string | null;
    nextSteps: string | null;
  } | null;
  comparison: {
    sessionId: string;
    overallLabel: string;
    criteria: { key: string; title: string; previous: string; current: string }[];
  } | null;
};

function clock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function InterviewChat({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<SessionView | null>(null);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null);
  const seenFeedback = useRef(false);
  const finishing = useRef(false);
  const lastBeat = useRef(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const noteActivity = useCallback(() => {
    const at = Date.now();
    if (at - lastBeat.current < 5_000) return;
    lastBeat.current = at;
    void api(`/api/interview/sessions/${sessionId}/heartbeat`, { method: "POST" }).catch(() => {});
  }, [sessionId]);

  const load = useCallback(async () => {
    const next = await api<SessionView>(`/api/interview/sessions/${sessionId}`);
    setSession(next);
    if (next.state === "active") setEndsAt(Date.now() + next.remainingMs);
    else setEndsAt(null);
    return next;
  }, [sessionId]);

  useEffect(() => {
    void load().catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Не успях да отворя интервюто."));
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!session || (session.state !== "active" && session.state !== "finalizing" && session.state !== "paused")) return;
    const timer = window.setInterval(() => {
      void load().catch(() => {});
    }, session.state === "finalizing" ? 2000 : 15000);
    return () => window.clearInterval(timer);
  }, [session, load]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => noteActivity(), 5_000);
    return () => window.clearInterval(timer);
  }, [recording, noteActivity]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        navigator.sendBeacon(`/api/interview/sessions/${sessionId}/pause`);
        return;
      }
      window.setTimeout(() => {
        void api(`/api/interview/sessions/${sessionId}/resume`, { method: "POST" })
          .then(() => load())
          .catch(() => load());
      }, 400);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [sessionId, load]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [session?.turns.length, session?.feedback?.status]);

  useEffect(() => {
    if (session?.feedback?.status !== "done" || seenFeedback.current) return;
    seenFeedback.current = true;
    void api("/api/interview/events", { body: { kind: "feedback_seen", sessionId } }).catch(() => {});
    if (session.kind === "trial") {
      void api<Entitlement>("/api/interview/entitlement").then(setEntitlement).catch(() => {});
    }
  }, [session, sessionId]);

  useEffect(() => {
    if (!session || session.state !== "active" || endsAt === null || endsAt > Date.now() || finishing.current) return;
    finishing.current = true;
    void api(`/api/interview/sessions/${sessionId}/finish`, { method: "POST" }).then(() => load()).catch(() => {
      finishing.current = false;
    });
  }, [now, endsAt, session, sessionId, load]);

  async function send(body: { text: string } | FormData, key: string) {
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/interview/sessions/${sessionId}/turns`, {
        method: "POST",
        headers: body instanceof FormData ? { "Idempotency-Key": key } : { "content-type": "application/json", "Idempotency-Key": key },
        body: body instanceof FormData ? body : JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Отговорът не мина.");
      setText("");
      await load();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Отговорът не мина.");
    } finally {
      setPending(false);
    }
  }

  function toggleRecord() {
    if (recorder.current && recorder.current.state === "recording") {
      recorder.current.stop();
      return;
    }
    void navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
      const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      const media = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      const started = Date.now();
      const key = crypto.randomUUID();
      media.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      media.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        const blob = new Blob(chunks, { type: media.mimeType || "audio/webm" });
        const form = new FormData();
        form.set("audio", blob, "answer.webm");
        form.set("durationMs", String(Date.now() - started));
        void send(form, key);
      };
      media.start();
      recorder.current = media;
      setRecording(true);
      noteActivity();
    }).catch(() => setError("Няма достъп до микрофона."));
  }

  async function finish() {
    setPending(true);
    try {
      await api(`/api/interview/sessions/${sessionId}/finish`, { method: "POST" });
      await load();
    } catch (finishError) {
      setError(finishError instanceof Error ? finishError.message : "Приключването не мина.");
    } finally {
      setPending(false);
    }
  }

  if (!session) return <main className="interview-shell"><p>{error ?? "Зареждане…"}</p></main>;
  const remaining = session.state === "active" && endsAt !== null ? endsAt - now : session.remainingMs;
  const uncovered = session.feedback?.coverage?.filter((item) => !item.covered) ?? [];

  return (
    <main className="interview-shell">
      <a className="interview-back" href="/interview">Към Interview Mode</a>
      <header className="interview-bar">
        <div>
          <h1>{session.title}</h1>
          <p>{session.roleLabel} · {session.levelLabel}</p>
        </div>
        <p className="interview-clock" aria-live="polite">{session.state === "paused" ? "Пауза" : clock(remaining)}</p>
      </header>
      <ol className="interview-log">
        {session.turns.filter((turn) => turn.status === "accepted").map((turn) => (
          <li key={turn.id} className={turn.author === "interviewer" ? "from-interviewer" : "from-candidate"}>
            <span>{turn.author === "interviewer" ? "Интервюиращ" : turn.input === "voice" ? "Ти · глас" : "Ти"}</span>
            <p>{turn.content}</p>
          </li>
        ))}
      </ol>
      <div ref={bottom} />
      {session.state === "paused" && (
        <button className="restart" type="button" onClick={() => void api(`/api/interview/sessions/${sessionId}/resume`, { method: "POST" }).then(() => load())}>
          Продължи
        </button>
      )}
      {session.canAnswer && (
        <form className="interview-composer" onSubmit={(event) => { event.preventDefault(); if (text.trim()) void send({ text }, crypto.randomUUID()); }}>
          <textarea value={text} onChange={(event) => { setText(event.target.value); noteActivity(); }} rows={3} maxLength={4000} placeholder="Обясни решението си" disabled={pending || recording} />
          <div>
            <button className="restart ghost" type="button" onClick={toggleRecord} disabled={pending}>
              {recording ? "Спри записа" : "Запиши глас"}
            </button>
            <button className="restart" type="submit" disabled={pending || recording || !text.trim()}>Изпрати</button>
          </div>
        </form>
      )}
      {session.canFinish && (
        <button className="restart ghost" type="button" disabled={pending} onClick={() => void finish()}>Приключи и виж обратна връзка</button>
      )}
      {session.state === "finalizing" && <p role="status">Оценяваме разговора…</p>}
      {session.feedback?.status === "failed" && (
        <button className="restart" type="button" onClick={() => void finish()}>Пусни оценката отново</button>
      )}
      {session.feedback?.status === "done" && (
        <section className="interview-result">
          <h2>{session.feedback.overallLabel}</h2>
          {session.feedback.strengths && <p><strong>Силни страни. </strong>{session.feedback.strengths}</p>}
          {session.feedback.gaps && <p><strong>Пропуски. </strong>{session.feedback.gaps}</p>}
          {session.feedback.nextSteps && <p><strong>Следваща стъпка. </strong>{session.feedback.nextSteps}</p>}
          <ul>
            {session.feedback.criteria?.map((item) => (
              <li key={item.key}>
                <strong>{item.title}</strong>
                <p>{item.assessment}</p>
                {item.examples.map((example) => <q key={example}>{example}</q>)}
              </li>
            ))}
          </ul>
          {uncovered.length > 0 && (
            <p>Остана неизследвано: {uncovered.map((item) => session.feedback?.criteria?.find((criterion) => criterion.key === item.key)?.title ?? item.key).join(", ")}.</p>
          )}
          {session.comparison && (
            <div>
              <h3>Спрямо предишно интервю</h3>
              {session.comparison.criteria.map((item) => (
                <p key={item.key}><strong>{item.title}. </strong>Преди: {item.previous} Сега: {item.current}</p>
              ))}
            </div>
          )}
        </section>
      )}
      {session.feedback?.status === "done" && session.kind === "trial" && entitlement && (
        <PlanOffers entitlement={entitlement} sessionId={sessionId} onChanged={() => void api<Entitlement>("/api/interview/entitlement").then(setEntitlement)} />
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
