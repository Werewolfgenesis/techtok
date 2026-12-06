"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { Card, CardAction, Feedback, Source } from "@/lib/types";
import { message, request } from "./request";

export type Presentation = {
  card: Card;
  number: number;
  source: Source;
};

const optionLetters = ["A", "B", "C", "D", "E", "F"];

export function CardView({
  view,
  sessionId,
  viewport,
  onFollowUp,
  openingFollowUp,
}: {
  view: Presentation;
  sessionId: string;
  viewport: RefObject<HTMLDivElement | null>;
  onFollowUp: (cardId: string) => void;
  openingFollowUp: boolean;
}) {
  const { card, number, source } = view;
  const { followUpCardId } = card;
  const heading = useRef<HTMLHeadingElement>(null);
  const feedbackRegion = useRef<HTMLDivElement>(null);
  const impression = useRef<Promise<string> | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const record = useCallback(() => {
    if (!impression.current) {
      const save = () => request<{ impressionId: string }>(sessionId, "/api/impressions", {
        method: "POST",
        body: JSON.stringify({ versionId: card.versionId, presentation: number, source }),
        keepalive: true,
      });
      const attempt = save()
        .catch((cause) => {
          if (cause instanceof TypeError) return save();
          throw cause;
        })
        .then(({ impressionId }) => impressionId);
      impression.current = attempt;
      void attempt.catch(() => { impression.current = null; });
    }
    return impression.current;
  }, [sessionId, card.versionId, number, source]);

  useEffect(() => {
    const region = viewport.current;
    if (!region) return;
    region.scrollTop = 0;
    if (number > 1) heading.current?.focus({ preventScroll: true });

    let onScreen = false;
    const recordWhenVisible = () => {
      if (onScreen && document.visibilityState === "visible") {
        void record().catch(() => {});
      }
    };
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting && entry.intersectionRatio >= 0.5;
      recordWhenVisible();
    }, { threshold: 0.5 });
    observer.observe(region);
    document.addEventListener("visibilitychange", recordWhenVisible);

    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", recordWhenVisible);
    };
  }, [number, record, viewport]);

  useEffect(() => {
    if (feedback) feedbackRegion.current?.scrollIntoView({ block: "nearest" });
  }, [feedback]);

  async function submit(action: CardAction) {
    if (pending || feedback) return;
    setError(null);
    setPending(true);
    try {
      const id = await record();
      const result = await request<Feedback>(sessionId, `/api/impressions/${id}/response`, {
        method: "POST",
        body: JSON.stringify(action),
        keepalive: true,
      });
      setFeedback(result);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <article className="card" aria-labelledby="card-title">
      <div className="card-meta">
        <span className="card-format">
          <span className="format-mark" aria-hidden="true" />
          {source === "follow_up" ? "Продължение" : card.format === "case" ? "Бизнес казус" : "Технически въпрос"}
        </span>
        <span className="topic">{card.topic}</span>
      </div>
      <h1 id="card-title" ref={heading} tabIndex={-1}>{card.title}</h1>
      {card.scenario && <p className="scenario">{card.scenario}</p>}
      <p className="question" id="card-question">{card.question}</p>

      <ol className="options" aria-labelledby="card-question">
        {card.options.map((option, index) => {
          const number = index + 1;
          const correct = number === feedback?.correctOption;
          const incorrect = number === feedback?.selectedOption && !correct;
          return (
            <li key={number}>
              <button
                className={`option${correct ? " correct" : incorrect ? " incorrect" : ""}`}
                onClick={() => void submit({ kind: "answer", option: number })}
                aria-disabled={pending || Boolean(feedback)}
              >
                <span className="option-letter" aria-hidden="true">{optionLetters[index]}</span>
                <span>{option}</span>
                {correct && <span className="option-mark"><span aria-hidden="true">✓</span><span className="sr-only">Верен отговор</span></span>}
                {incorrect && <span className="option-mark"><span aria-hidden="true">×</span><span className="sr-only">Твоят избор</span></span>}
              </button>
            </li>
          );
        })}
      </ol>

      {feedback && (
        <div className="feedback" ref={feedbackRegion} role="status">
          <p className="feedback-title">
            {feedback.kind === "reveal" ? "Обяснение" : feedback.isCorrect ? "Верен отговор" : "Правилният избор е " + optionLetters[feedback.correctOption - 1]}
          </p>
          <p>{feedback.explanation}</p>
        </div>
      )}

      <div className="card-actions">
        {!feedback && (
          <button type="button" className="text-button" onClick={() => void submit({ kind: "reveal" })} disabled={pending}>
            Виж обяснението
          </button>
        )}
        {followUpCardId && (
          <button type="button" className="text-button follow-up" disabled={openingFollowUp} onClick={() => onFollowUp(followUpCardId)}>
            {openingFollowUp ? "Зареждане…" : "А ако…?"} <span className="follow-icon" aria-hidden="true" />
          </button>
        )}
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
    </article>
  );
}
