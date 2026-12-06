"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TouchEvent } from "react";
import type { Card, Source } from "@/lib/types";
import { CardView } from "./card-view";
import type { Presentation } from "./card-view";
import { message, request } from "./request";

export function Feed({
  firstCard,
  firstSource,
  sessionId,
}: {
  firstCard: Card;
  firstSource: Source;
  sessionId: string;
}) {
  const [view, setView] = useState<Presentation | null>({ card: firstCard, number: 1, source: firstSource });
  const [queue, setQueue] = useState<Card[] | null>(null);
  const [navigation, setNavigation] = useState<"next" | "follow_up" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState<"copied" | string | null>(null);
  const shownCards = useRef(new Set([firstCard.cardId]));
  const nextRequest = useRef<Promise<Card[]> | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const endHeading = useRef<HTMLHeadingElement>(null);
  const touch = useRef<{ x: number; y: number; canAdvance: boolean } | null>(null);

  const loadNext = useCallback((signal?: AbortSignal) => {
    const params = new URLSearchParams();
    for (const id of shownCards.current) params.append("exclude", id);
    return request<{ cards: Card[] }>(sessionId, `/api/feed?${params}`, { signal })
      .then(({ cards }) => cards);
  }, [sessionId]);

  useEffect(() => {
    if (!view) {
      endHeading.current?.focus();
      return;
    }

    const controller = new AbortController();
    const prefetch = loadNext(controller.signal);
    nextRequest.current = prefetch;

    void prefetch.then((cards) => {
      if (nextRequest.current === prefetch) setQueue(cards);
    }, () => {
      if (nextRequest.current === prefetch) nextRequest.current = null;
    });
    return () => {
      controller.abort();
      if (nextRequest.current === prefetch) nextRequest.current = null;
    };
  }, [view, loadNext]);

  function show(card: Card | undefined, source: Source) {
    if (!view) return;
    nextRequest.current = null;
    setShareNotice(null);
    if (card) {
      shownCards.current.add(card.cardId);
      setQueue((cards) => cards?.filter((item) => item.cardId !== card.cardId) ?? null);
    }
    setView(card ? { card, source, number: view.number + 1 } : null);
  }

  async function advance() {
    if (navigation || !view) return;
    setError(null);

    if (queue !== null) {
      const [next, ...remaining] = queue;
      setQueue(remaining.length ? remaining : null);
      show(next, "feed");
      return;
    }

    setNavigation("next");
    try {
      const cards = await (nextRequest.current ?? loadNext());
      const [next, ...remaining] = cards;
      setQueue(remaining.length ? remaining : null);
      show(next, "feed");
    } catch (cause) {
      setError(message(cause));
    } finally {
      setNavigation(null);
    }
  }

  async function followUp(cardId: string) {
    if (navigation) return;
    setError(null);
    setNavigation("follow_up");
    try {
      const { card } = await request<{ card: Card }>(sessionId, `/api/cards/${cardId}`);
      show(card, "follow_up");
    } catch (cause) {
      setError(message(cause));
    } finally {
      setNavigation(null);
    }
  }

  function startSwipe(event: TouchEvent) {
    const point = event.touches[0];
    const region = viewport.current;
    if (event.touches.length !== 1 || !region) {
      touch.current = null;
      return;
    }
    const target = event.target as Node;
    touch.current = {
      x: point.clientX,
      y: point.clientY,
      canAdvance: !region.contains(target) || region.scrollTop + region.clientHeight >= region.scrollHeight - 4,
    };
  }

  function endSwipe(event: TouchEvent) {
    const start = touch.current;
    touch.current = null;
    const end = event.changedTouches[0];
    if (!start?.canAdvance || !end || event.touches.length) return;
    const up = start.y - end.clientY;
    if (up >= 55 && up > 1.3 * Math.abs(start.x - end.clientX)) void advance();
  }

  async function share() {
    if (!view) return;
    const url = new URL(`/c/${view.card.slug}`, window.location.origin).href;
    const presentation = view.number;
    setShareNotice(null);
    const showNotice = (notice: string) => {
      // A share sheet may close after the user has moved to another card.
      if (viewport.current?.dataset.presentation === String(presentation)) setShareNotice(notice);
    };
    if (navigator.share) {
      try {
        await navigator.share({ title: `TechTok · ${view.card.title}`, url });
        return;
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showNotice("copied");
    } catch {
      showNotice(url);
    }
  }

  return (
    <main className="app-shell" onTouchStart={startSwipe} onTouchEnd={endSwipe} onTouchCancel={() => { touch.current = null; }}>
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="TechTok – начало"><img src="/icon-192.png" width="32" height="32" alt="" />TechTok</a>
        {view && (
          <button className="share-button" onClick={() => void share()} type="button">
            <span className="share-icon" aria-hidden="true" /> Сподели
          </button>
        )}
      </header>

      {shareNotice && (
        <div className="share-notice" role="status">
          {shareNotice === "copied" ? "Връзката е копирана." : (
            <label>Връзка към картата<input type="url" readOnly value={shareNotice} onFocus={(event) => event.target.select()} /></label>
          )}
          <button className="text-button" onClick={() => setShareNotice(null)} aria-label="Затвори">×</button>
        </div>
      )}

      {view ? (
        <div className="card-scroll" ref={viewport} data-presentation={view.number}>
          <CardView
            key={view.number}
            view={view}
            sessionId={sessionId}
            viewport={viewport}
            onFollowUp={(id) => void followUp(id)}
            openingFollowUp={navigation === "follow_up"}
          />
        </div>
      ) : (
        <section className="end">
          <h1 ref={endHeading} tabIndex={-1}>Стигна края на лентата</h1>
          <p>Видя всички карти в тази сесия.</p>
          <a className="restart" href="/">Започни нова сесия</a>
        </section>
      )}

      {view && (
        <footer className="bottom-bar">
          {error && <p className="inline-error" role="alert">{error}</p>}
          <button className="next-button" onClick={() => void advance()} disabled={navigation !== null}>
            <span className="swipe-icon" aria-hidden="true" />
            <span>{navigation === "next" ? "Зареждане…" : "Следваща карта"}</span>
          </button>
          <p className="swipe-hint" aria-hidden="true">Плъзни нагоре</p>
        </footer>
      )}
    </main>
  );
}
