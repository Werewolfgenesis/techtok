"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Card, Feedback, ReactionKind, ReactionResult, Source, TopicSummary } from "@/lib/types";
import { guestSessionCookie, guestSessionMaxAge } from "@/lib/guest-session";
import { CardView } from "./card-view";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, FeedIcon, TopicsIcon, BookmarkIcon } from "./icons";
import { message, request } from "./request";
import { SavedSheet } from "./saved-sheet";
import { TopicSheet } from "./topic-sheet";

type CardSlide = {
  type: "card";
  key: string;
  card: Card;
  source: Source;
  presentation: number;
};

type Slide = CardSlide | { type: "end"; key: "end" };

function feedPath(topic: string | null, exclude: Iterable<string>) {
  const params = new URLSearchParams();
  if (topic) params.set("topic", topic);
  for (const id of exclude) params.append("exclude", id);
  const query = params.toString();
  return query ? `/api/feed?${query}` : "/api/feed";
}

export function Feed({
  firstCard,
  firstSource,
  sessionId,
  initialTopics,
  initialPresentation,
}: {
  firstCard: Card;
  firstSource: Source;
  sessionId: string;
  initialTopics: TopicSummary[];
  initialPresentation: number;
}) {
  const [slides, setSlides] = useState<Slide[]>([{
    type: "card",
    key: `initial-${firstCard.versionId}`,
    card: firstCard,
    source: firstSource,
    presentation: initialPresentation,
  }]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [topic, setTopic] = useState<string | null>(null);
  const [topics, setTopics] = useState(initialTopics);
  const [sheet, setSheet] = useState<"topics" | "saved" | null>(null);
  const [savedCards, setSavedCards] = useState<Card[] | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const [savedLoading, setSavedLoading] = useState(false);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CardSlide | null>(null);
  const [feedbackByVersion, setFeedbackByVersion] = useState<Record<string, Feedback>>({});
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ text: string; url?: string; retry?: boolean } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const previewRoot = useRef<HTMLDivElement>(null);
  const slidesRef = useRef(slides);
  const activeRef = useRef(0);
  const seenRef = useRef(new Set<string>());
  const nextPresentation = useRef(initialPresentation + 1);
  const feedEpoch = useRef(0);
  const fetchedKey = useRef<string | null>(null);
  const locks = useRef(new Set<string>());
  const savedEpoch = useRef(0);
  const pendingScroll = useRef<{ index: number; smooth: boolean } | null>(null);
  const toastTimer = useRef<number | null>(null);
  slidesRef.current = slides;
  activeRef.current = activeIndex;

  const showToast = useCallback((text: string, extra?: { url?: string; retry?: boolean }) => {
    setToast({ text, ...extra });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    if (!extra?.url && !extra?.retry) toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const refreshSaved = useCallback(() => {
    const epoch = ++savedEpoch.current;
    setSavedLoading(true);
    return request<{ cards: Card[] }>(sessionId, "/api/saved")
      .then(({ cards }) => {
        if (epoch !== savedEpoch.current) return;
        setSavedCards(cards);
        setSavedCount(cards.length);
        setSavedError(null);
      })
      .catch((cause) => {
        if (epoch === savedEpoch.current) setSavedError(message(cause));
      })
      .finally(() => {
        if (epoch === savedEpoch.current) setSavedLoading(false);
      });
  }, [sessionId]);

  useEffect(() => {
    document.cookie = `${guestSessionCookie}=${sessionId}; Path=/; Max-Age=${guestSessionMaxAge}; SameSite=Lax`;
    void refreshSaved();
  }, [sessionId, refreshSaved]);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.6) continue;
        const index = Number((entry.target as HTMLElement).dataset.index);
        if (Number.isInteger(index)) setActiveIndex(index);
        const id = (entry.target as HTMLElement).dataset.cardId;
        if (id) seenRef.current.add(id);
      }
    }, { root, threshold: [0.6] });
    for (const child of root.children) observer.observe(child);
    return () => observer.disconnect();
  }, [slides]);

  useEffect(() => {
    const pending = pendingScroll.current;
    if (!pending) return;
    const node = scroller.current?.children[pending.index] as HTMLElement | undefined;
    if (!node) return;
    pendingScroll.current = null;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ behavior: pending.smooth && !reduce ? "smooth" : "auto", block: "start" });
  }, [slides]);

  useEffect(() => {
    if (sheet || preview || activeIndex === 0) return;
    const slide = scroller.current?.children[activeIndex] as HTMLElement | undefined;
    const heading = slide?.querySelector("h1");
    if (heading instanceof HTMLElement) heading.focus({ preventScroll: true });
  }, [activeIndex, sheet, preview]);

  useEffect(() => {
    if (loading || slides.some((slide) => slide.type === "end")) return;
    const cards = slides.filter((slide) => slide.type === "card");
    if (!cards.length || activeIndex < slides.length - 2) return;

    const exclude = new Set(seenRef.current);
    for (const slide of slides) if (slide.type === "card") exclude.add(slide.card.cardId);
    const key = `${feedEpoch.current}|${topic ?? ""}|${[...exclude].sort().join(",")}`;
    if (fetchedKey.current === key) return;
    fetchedKey.current = key;
    const epoch = feedEpoch.current;
    let ignore = false;

    void request<{ cards: Card[] }>(sessionId, feedPath(topic, exclude))
      .then(({ cards: nextCards }) => {
        if (ignore || epoch !== feedEpoch.current) return;
        if (!nextCards.length) {
          setSlides((current) => current.some((slide) => slide.type === "end") ? current : [...current, { type: "end", key: "end" }]);
          return;
        }
        const owned = new Set(slidesRef.current.flatMap((slide) => slide.type === "card" ? [slide.card.cardId] : []));
        const additions = nextCards.filter((card) => !owned.has(card.cardId)).map((card) => toSlide(card, "feed"));
        if (!additions.length) return;
        setSlides((current) => {
          const ids = new Set(current.flatMap((slide) => slide.type === "card" ? [slide.card.cardId] : []));
          const unique = additions.filter((slide) => !ids.has(slide.card.cardId));
          if (!unique.length) return current;
          return [...current.filter((slide) => slide.type !== "end"), ...unique];
        });
      })
      .catch((cause) => {
        if (ignore || epoch !== feedEpoch.current) return;
        showToast(message(cause), { retry: true });
      });

    return () => {
      ignore = true;
      if (fetchedKey.current === key) fetchedKey.current = null;
    };
  }, [activeIndex, loading, sessionId, showToast, slides, topic]);

  function toSlide(card: Card, source: Source): CardSlide {
    const presentation = nextPresentation.current++;
    return { type: "card", key: `${source}-${card.versionId}-${presentation}`, card, source, presentation };
  }

  function scrollTo(index: number, smooth = true) {
    pendingScroll.current = { index, smooth };
    const node = scroller.current?.children[index] as HTMLElement | undefined;
    if (!node) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ behavior: smooth && !reduce ? "smooth" : "auto", block: "start" });
    pendingScroll.current = null;
  }

  function nudge(direction: 1 | -1) {
    const next = Math.min(slidesRef.current.length - 1, Math.max(0, activeRef.current + direction));
    scrollTo(next);
  }

  function selectTopic(nextTopic: string | null, force = false) {
    setSheet(null);
    if (!force && nextTopic === topic) return;
    const epoch = ++feedEpoch.current;
    fetchedKey.current = null;
    setTopic(nextTopic);
    setLoading(true);
    setSlides([]);
    setActiveIndex(0);
    pendingScroll.current = { index: 0, smooth: false };
    void request<{ cards: Card[] }>(sessionId, feedPath(nextTopic, seenRef.current))
      .then(({ cards }) => {
        if (epoch !== feedEpoch.current) return;
        setSlides(cards.length ? cards.map((card) => toSlide(card, "feed")) : [{ type: "end", key: "end" }]);
      })
      .catch((cause) => {
        if (epoch !== feedEpoch.current) return;
        showToast(message(cause), { retry: true });
        setSlides([{ type: "end", key: "end" }]);
      })
      .finally(() => {
        if (epoch === feedEpoch.current) setLoading(false);
      });
  }

  function patchCard(versionId: string, recipe: (card: Card) => Card) {
    setSlides((current) => current.map((slide) => slide.type === "card" && slide.card.versionId === versionId
      ? { ...slide, card: recipe(slide.card) }
      : slide));
    setPreview((current) => current && current.card.versionId === versionId ? { ...current, card: recipe(current.card) } : current);
    setSavedCards((current) => current?.map((card) => card.versionId === versionId ? recipe(card) : card) ?? current);
  }

  async function toggleReaction(card: Card, kind: ReactionKind) {
    const key = `${card.versionId}:${kind}`;
    if (locks.current.has(key)) return;
    locks.current.add(key);
    const next = kind === "like" ? !card.liked : !card.saved;
    patchCard(card.versionId, (current) => kind === "like"
      ? { ...current, liked: next, likeCount: Math.max(0, current.likeCount + (current.liked === next ? 0 : next ? 1 : -1)) }
      : { ...current, saved: next, saveCount: Math.max(0, current.saveCount + (current.saved === next ? 0 : next ? 1 : -1)) });
    if (kind === "save") {
      savedEpoch.current += 1;
      setSavedCount((count) => Math.max(0, count + (card.saved === next ? 0 : next ? 1 : -1)));
      setSavedCards((current) => {
        if (!current) return current;
        if (!next) return current.filter((item) => item.versionId !== card.versionId);
        if (current.some((item) => item.versionId === card.versionId)) return current;
        return [{ ...card, saved: true, saveCount: card.saveCount + (card.saved ? 0 : 1) }, ...current];
      });
      if (next && !card.saved && !window.sessionStorage.getItem("techtok-save-hint")) {
        window.sessionStorage.setItem("techtok-save-hint", "1");
        showToast("Запазено за тази сесия.");
      }
    }
    try {
      const result = await request<ReactionResult>(sessionId, "/api/reactions", {
        method: "POST",
        body: JSON.stringify({ versionId: card.versionId, kind, active: next }),
      });
      patchCard(card.versionId, (current) => kind === "like"
        ? { ...current, liked: result.active, likeCount: result.count }
        : { ...current, saved: result.active, saveCount: result.count });
      if (kind === "save" && !result.active) {
        setSavedCards((current) => current?.filter((item) => item.versionId !== card.versionId) ?? current);
      }
    } catch (cause) {
      patchCard(card.versionId, () => card);
      if (kind === "save") void refreshSaved();
      showToast(message(cause));
    } finally {
      locks.current.delete(key);
    }
  }

  async function followUp(cardId: string, afterIndex: number, intoPreview: boolean) {
    if (openingId) return;
    setOpeningId(cardId);
    try {
      const { card } = await request<{ card: Card }>(sessionId, `/api/cards/${cardId}`);
      if (intoPreview) {
        setPreview(toSlide(card, "follow_up"));
        return;
      }
      const existing = slidesRef.current.findIndex((slide) => slide.type === "card" && slide.card.cardId === card.cardId);
      if (existing >= 0) {
        scrollTo(existing);
        return;
      }
      const slide = toSlide(card, "follow_up");
      const next = [...slidesRef.current];
      const insertAt = Math.min(afterIndex + 1, next.length);
      next.splice(insertAt, 0, slide);
      slidesRef.current = next;
      pendingScroll.current = { index: insertAt, smooth: true };
      setSlides(next);
    } catch (cause) {
      showToast(message(cause));
    } finally {
      setOpeningId(null);
    }
  }

  async function share(card: Card) {
    const url = new URL(`/c/${card.slug}`, window.location.origin).href;
    if (navigator.share) {
      try {
        await navigator.share({ title: `TechTok · ${card.title}`, url });
        return;
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast("Връзката е копирана.");
    } catch {
      showToast("Копирай връзката.", { url });
    }
  }

  function openSavedCard(card: Card) {
    setSheet(null);
    const index = slidesRef.current.findIndex((slide) => slide.type === "card" && slide.card.cardId === card.cardId);
    if (index >= 0) {
      scrollTo(index);
      return;
    }
    setPreview(toSlide(card, "feed"));
  }

  function openTopics() {
    setPreview(null);
    if (sheet === "topics") {
      setSheet(null);
      return;
    }
    setSheet("topics");
    void request<{ topics: TopicSummary[] }>(sessionId, "/api/topics")
      .then(({ topics: nextTopics }) => setTopics(nextTopics))
      .catch(() => {});
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea")) return;
      if (event.key === "Escape") {
        if (preview) setPreview(null);
        else if (sheet) setSheet(null);
        else if (toast) setToast(null);
        return;
      }
      if (sheet || preview) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        nudge(1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        nudge(-1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview, sheet, toast]);

  function retryFeed() {
    fetchedKey.current = null;
    setToast(null);
    if (!slidesRef.current.some((slide) => slide.type === "card")) {
      selectTopic(topic, true);
      return;
    }
    setSlides((current) => current.filter((slide) => slide.type !== "end"));
  }

  const topicLabel = topic ?? "Теми";
  const homeActive = !topic && sheet === null;
  const topicsActive = sheet === "topics" || (topic !== null && sheet !== "saved");

  return (
    <div className="app-frame">
      <div className="phone">
        <div className="scroller" ref={scroller} aria-hidden={sheet !== null || preview !== null}>
          {slides.map((slide, index) => slide.type === "end" ? (
            <section className="snap end-slide" data-index={index} key="end">
              <h1 tabIndex={-1}>{topic ? "Няма повече карти по темата" : "Стигна края на лентата"}</h1>
              <p>{topic ? `Видя наличните карти за „${topic}“.` : "Видя всички карти в тази сесия."}</p>
              {topic && <button className="restart" type="button" onClick={() => selectTopic(null)}>Към всички теми</button>}
              <a className="restart ghost" href="/?new=1">Започни нова сесия</a>
            </section>
          ) : (
            <div className="snap" data-index={index} data-card-id={slide.card.cardId} key={slide.key}>
              <CardView
                card={slide.card}
                presentation={slide.presentation}
                source={slide.source}
                sessionId={sessionId}
                scroller={scroller}
                feedback={feedbackByVersion[slide.card.versionId] ?? null}
                trackImpression
                openingFollowUp={openingId === slide.card.followUpCardId}
                onFeedback={(feedback) => setFeedbackByVersion((current) => ({ ...current, [slide.card.versionId]: feedback }))}
                onLike={() => void toggleReaction(slide.card, "like")}
                onSave={() => void toggleReaction(slide.card, "save")}
                onShare={() => void share(slide.card)}
                onFollowUp={() => void followUp(slide.card.followUpCardId!, index, false)}
                onTopic={(nextTopic) => selectTopic(nextTopic)}
                onNudge={nudge}
              />
            </div>
          ))}
        </div>

        {loading && !slides.length && <p className="loading-overlay">Зареждане…</p>}

        <a className="wordmark" href="/" aria-label="TechTok – начало"><img src="/icon-192.png" width="28" height="28" alt="" /></a>
        <div className="feed-switch">
          <button className={!topic ? "active" : ""} type="button" onClick={() => selectTopic(null)}>За теб</button>
          <button className={topic ? "active" : ""} type="button" onClick={openTopics}>{topicLabel}</button>
        </div>

        <nav className="dock" aria-label="Навигация">
          <button className={`dock-button${homeActive ? " active" : ""}`} type="button" onClick={() => { setPreview(null); if (topic) selectTopic(null); else { setSheet(null); scrollTo(0, false); } }}>
            <FeedIcon />
            <span>Лента</span>
          </button>
          <button className={`dock-button${topicsActive ? " active" : ""}`} type="button" onClick={openTopics}>
            <TopicsIcon />
            <span>Теми</span>
          </button>
          <button className={`dock-button${sheet === "saved" ? " active" : ""}`} type="button" onClick={() => { setPreview(null); if (sheet === "saved") { setSheet(null); return; } setSheet("saved"); void refreshSaved(); }}>
            <BookmarkIcon size={22} filled={sheet === "saved"} />
            <span>Запазени</span>
            {savedCount > 0 && <span className="dock-count">{savedCount}</span>}
          </button>
        </nav>

        {toast && (
          <div className="toast" role="status">
            <span>{toast.text}</span>
            {toast.url && <input type="url" readOnly value={toast.url} onFocus={(event) => event.target.select()} />}
            {toast.retry && <button type="button" onClick={retryFeed}>Опитай отново</button>}
            <button type="button" className="toast-close" onClick={() => setToast(null)} aria-label="Затвори"><CloseIcon size={16} /></button>
          </div>
        )}

        <TopicSheet open={sheet === "topics"} topics={topics} active={topic} onClose={() => setSheet(null)} onSelect={selectTopic} />
        <SavedSheet
          open={sheet === "saved"}
          cards={savedCards}
          loading={savedLoading}
          error={savedError}
          onClose={() => setSheet(null)}
          onOpen={openSavedCard}
          onUnsave={(card) => void toggleReaction(card, "save")}
        />

        {preview && (
          <div className="preview" ref={previewRoot}>
            <button className="preview-close" type="button" onClick={() => setPreview(null)} aria-label="Затвори">
              <CloseIcon />
            </button>
            <CardView
              card={preview.card}
              presentation={preview.presentation}
              source={preview.source}
              sessionId={sessionId}
              scroller={previewRoot}
              feedback={feedbackByVersion[preview.card.versionId] ?? null}
              trackImpression
              openingFollowUp={openingId === preview.card.followUpCardId}
              onFeedback={(feedback) => setFeedbackByVersion((current) => ({ ...current, [preview.card.versionId]: feedback }))}
              onLike={() => void toggleReaction(preview.card, "like")}
              onSave={() => void toggleReaction(preview.card, "save")}
              onShare={() => void share(preview.card)}
              onFollowUp={() => void followUp(preview.card.followUpCardId!, 0, true)}
              onTopic={(nextTopic) => { setPreview(null); selectTopic(nextTopic); }}
              onNudge={() => {}}
            />
          </div>
        )}
      </div>

      <div className="side-nav">
        <button className="side-button" type="button" aria-label="Предишна карта" disabled={activeIndex <= 0} onClick={() => nudge(-1)}>
          <ChevronUpIcon />
        </button>
        <button className="side-button" type="button" aria-label="Следваща карта" disabled={activeIndex >= slides.length - 1} onClick={() => nudge(1)}>
          <ChevronDownIcon />
        </button>
      </div>
    </div>
  );
}
