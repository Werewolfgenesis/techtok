"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject, TouchEvent } from "react";
import type { Card, CardAction, Feedback, Source } from "@/lib/types";
import { BookmarkIcon, BranchIcon, HeartIcon, ShareIcon } from "./icons";
import { message, request } from "./request";

const optionLetters = ["A", "B", "C", "D", "E", "F"];

export function topicHue(topic: string) {
  let hue = 0;
  for (const char of topic) hue = (hue * 33 + char.charCodeAt(0)) % 360;
  return hue;
}

function formatCount(count: number) {
  if (count < 1000) return String(count);
  const compact = count / 1000;
  const digits = compact < 10 ? 1 : 0;
  return `${compact.toFixed(digits)}k`.replace(".0k", "k");
}

export function CardView({
  card,
  presentation,
  source,
  sessionId,
  scroller,
  feedback,
  trackImpression,
  openingFollowUp,
  onFeedback,
  onLike,
  onSave,
  onShare,
  onFollowUp,
  onTopic,
  onNudge,
}: {
  card: Card;
  presentation: number;
  source: Source;
  sessionId: string;
  scroller: RefObject<HTMLElement | null>;
  feedback: Feedback | null;
  trackImpression: boolean;
  openingFollowUp: boolean;
  onFeedback: (feedback: Feedback) => void;
  onLike: () => void;
  onSave: () => void;
  onShare: () => void;
  onFollowUp: () => void;
  onTopic: (topic: string) => void;
  onNudge: (direction: 1 | -1) => void;
}) {
  const titleId = `card-title-${presentation}`;
  const questionId = `card-question-${presentation}`;
  const article = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const feedbackRegion = useRef<HTMLDivElement>(null);
  const impression = useRef<Promise<string> | null>(null);
  const lastTap = useRef(0);
  const gesture = useRef({ x: 0, y: 0, atTop: false, atBottom: false, overflowing: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [pulse, setPulse] = useState(false);
  const [burst, setBurst] = useState<{ x: number; y: number; id: number } | null>(null);
  const wasLiked = useRef(card.liked);

  const record = useCallback(() => {
    if (!impression.current) {
      const save = () => request<{ impressionId: string }>(sessionId, "/api/impressions", {
        method: "POST",
        body: JSON.stringify({ versionId: card.versionId, presentation, source }),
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
  }, [sessionId, card.versionId, presentation, source]);

  useEffect(() => {
    if (!trackImpression) return;
    const root = scroller.current;
    const target = article.current;
    if (!root || !target) return;

    let onScreen = false;
    const recordWhenVisible = () => {
      if (onScreen && document.visibilityState === "visible") void record().catch(() => {});
    };
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting && entry.intersectionRatio >= 0.6;
      recordWhenVisible();
    }, { root, threshold: [0.6] });
    observer.observe(target);
    document.addEventListener("visibilitychange", recordWhenVisible);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", recordWhenVisible);
    };
  }, [record, scroller, trackImpression]);

  useEffect(() => {
    if (!feedback || !feedbackRegion.current || !body.current) return;
    const region = feedbackRegion.current;
    const scrollerBody = body.current;
    const top = region.offsetTop - 12;
    if (top > scrollerBody.scrollTop) scrollerBody.scrollTo({ top, behavior: "smooth" });
  }, [feedback]);

  useEffect(() => {
    if (card.liked && !wasLiked.current) {
      setPulse(true);
      const timer = window.setTimeout(() => setPulse(false), 320);
      wasLiked.current = true;
      return () => window.clearTimeout(timer);
    }
    wasLiked.current = card.liked;
  }, [card.liked]);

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
      onFeedback(result);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setPending(false);
    }
  }

  function showBurst(clientX: number, clientY: number) {
    const rect = article.current?.getBoundingClientRect();
    if (!rect) return;
    setBurst({ x: clientX - rect.left, y: clientY - rect.top, id: Date.now() });
    if (!card.liked) onLike();
  }

  function startTouch(event: TouchEvent) {
    const point = event.touches[0];
    const region = body.current;
    if (!point || !region) return;
    gesture.current = {
      x: point.clientX,
      y: point.clientY,
      atTop: region.scrollTop <= 1,
      atBottom: region.scrollTop + region.clientHeight >= region.scrollHeight - 4,
      overflowing: region.scrollHeight > region.clientHeight + 4,
    };
  }

  function endTouch(event: TouchEvent) {
    const point = event.changedTouches[0];
    if (!point) return;
    const start = gesture.current;
    const dy = start.y - point.clientY;
    const dx = start.x - point.clientX;
    const vertical = Math.abs(dy) > 56 && Math.abs(dy) > Math.abs(dx) * 1.2;
    if (start.overflowing && vertical) {
      if (dy > 0 && start.atBottom) onNudge(1);
      if (dy < 0 && start.atTop) onNudge(-1);
      return;
    }
    if (Math.abs(dx) > 14 || Math.abs(dy) > 14) return;
    const target = event.target;
    if (target instanceof Element && target.closest("button, a, input, textarea, label")) return;
    const now = Date.now();
    if (now - lastTap.current > 280) {
      lastTap.current = now;
      return;
    }
    lastTap.current = 0;
    showBurst(point.clientX, point.clientY);
  }

  const settled = Boolean(feedback);

  return (
    <article
      ref={article}
      className="slide"
      aria-labelledby={titleId}
      style={{ "--hue": topicHue(card.topic) } as CSSProperties}
      onTouchStart={startTouch}
      onTouchEnd={endTouch}
      onDoubleClick={(event) => {
        if (event.target instanceof Element && event.target.closest("button, a, input, textarea, label")) return;
        showBurst(event.clientX, event.clientY);
      }}
    >
      <div className="slide-glow" />
      <div className="slide-body" ref={body}>
        <div className="card-meta">
          <span className="card-format">
            <span className="format-mark" aria-hidden="true" />
            {source === "follow_up" ? "Продължение" : card.format === "case" ? "Бизнес казус" : "Технически въпрос"}
          </span>
          <button className="topic-chip" type="button" onClick={() => onTopic(card.topic)}>#{card.topic}</button>
        </div>
        <h1 id={titleId} ref={heading} tabIndex={-1}>{card.title}</h1>
        {card.scenario && <p className="scenario">{card.scenario}</p>}
        <p className="question" id={questionId}>{card.question}</p>
        <ol className="options" aria-labelledby={questionId}>
          {card.options.map((option, index) => {
            const number = index + 1;
            const correct = number === feedback?.correctOption;
            const incorrect = number === feedback?.selectedOption && !correct;
            return (
              <li key={number}>
                <button
                  className={`option${correct ? " correct" : ""}${incorrect ? " incorrect" : ""}${settled && !correct && !incorrect ? " dimmed" : ""}`}
                  type="button"
                  onClick={() => void submit({ kind: "answer", option: number })}
                  aria-disabled={pending || settled}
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
              {feedback.kind === "reveal" ? "Обяснение" : feedback.isCorrect ? "Верен отговор" : `Правилният избор е ${optionLetters[feedback.correctOption - 1]}`}
            </p>
            <p>{feedback.explanation}</p>
          </div>
        )}
        {!feedback && (
          <button className="reveal-button" type="button" onClick={() => void submit({ kind: "reveal" })} disabled={pending}>
            Виж обяснението
          </button>
        )}
        {error && <p className="inline-error" role="alert">{error}</p>}
      </div>
      <aside className="rail">
        <button
          className={`rail-button like${card.liked ? " active" : ""}${pulse ? " pop" : ""}`}
          type="button"
          aria-pressed={card.liked}
          aria-label={card.liked ? "Премахни харесването" : "Харесай"}
          onClick={onLike}
        >
          <HeartIcon filled={card.liked} />
          {card.likeCount > 0 && <span className="rail-count">{formatCount(card.likeCount)}</span>}
        </button>
        <button
          className={`rail-button save${card.saved ? " active" : ""}`}
          type="button"
          aria-pressed={card.saved}
          aria-label={card.saved ? "Премахни от запазените" : "Запази"}
          onClick={onSave}
        >
          <BookmarkIcon filled={card.saved} />
          {card.saveCount > 0 && <span className="rail-count">{formatCount(card.saveCount)}</span>}
        </button>
        <button className="rail-button" type="button" aria-label="Сподели" onClick={onShare}>
          <ShareIcon />
          <span className="rail-count">Сподели</span>
        </button>
        {card.followUpCardId && (
          <button className="rail-button branch" type="button" aria-label="А ако…?" disabled={openingFollowUp} onClick={onFollowUp}>
            <BranchIcon />
            <span className="rail-count">{openingFollowUp ? "…" : "А ако"}</span>
          </button>
        )}
      </aside>
      {burst && (
        <span key={burst.id} className="like-burst" style={{ left: burst.x, top: burst.y }}>
          <HeartIcon size={88} filled />
        </span>
      )}
    </article>
  );
}
