"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AccountProfile, AuthPending, AuthProvider, Card, Feedback, FeedPage, ProfileLevels, ProfileStats, ReactionKind, ReactionResult, Source, TopicSummary } from "@/lib/types";
import { guestSessionCookie, guestSessionMaxAge } from "@/lib/guest-session";
import { browserSupabase } from "@/lib/supabase-browser";
import { AuthSheet, type AuthPromptKind } from "./auth-sheet";
import { CardView } from "./card-view";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, FeedIcon, ProfileIcon, TopicsIcon } from "./icons";
import { message, request } from "./request";
import { ProfileView } from "./profile-view";
import { TopicSheet } from "./topic-sheet";

type CardSlide = {
  type: "card";
  key: string;
  card: Card;
  source: Source;
  presentation: number;
};

type Slide = CardSlide | { type: "end"; key: "end" };

type FeedSnapshot = {
  slides: Slide[];
  topic: string | null;
  activeIndex: number;
  suggestion: { topic: string } | null;
};

const answerPromptCount = 3;
const endPollMs = 15_000;
let reportedAuthError = false;

function feedPath(topic: string | null, exclude: Iterable<string>, replay = false) {
  const params = new URLSearchParams();
  if (topic) params.set("topic", topic);
  if (replay) params.set("replay", "1");
  for (const id of exclude) params.append("exclude", id);
  const query = params.toString();
  return query ? `/api/feed?${query}` : "/api/feed";
}

function excludeIds(slides: Slide[], seen: Iterable<string>) {
  const exclude = new Set(seen);
  for (const slide of slides) if (slide.type === "card") exclude.add(slide.card.cardId);
  return exclude;
}

export function Feed({
  firstCard,
  firstSource,
  sessionId,
  account,
  initialTopics,
  initialPresentation,
  authConfigured,
  appleEnabled,
  authError = false,
}: {
  firstCard: Card | null;
  firstSource: Source;
  sessionId: string;
  account: AccountProfile | null;
  initialTopics: TopicSummary[];
  initialPresentation: number;
  authConfigured: boolean;
  appleEnabled: boolean;
  authError?: boolean;
}) {
  const [slides, setSlides] = useState<Slide[]>(firstCard ? [{
    type: "card",
    key: `initial-${firstCard.versionId}`,
    card: firstCard,
    source: firstSource,
    presentation: initialPresentation,
  }] : [{ type: "end", key: "end" }]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [topic, setTopic] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<{ topic: string } | null>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [topics, setTopics] = useState(initialTopics);
  const [sheet, setSheet] = useState<"topics" | "profile" | null>(null);
  const [profileTab, setProfileTab] = useState<"save" | "like">("save");
  const [savedCards, setSavedCards] = useState<Card[] | null>(null);
  const [likedCards, setLikedCards] = useState<Card[] | null>(null);
  const [levels, setLevels] = useState<ProfileLevels | null>(null);
  const [stats, setStats] = useState<ProfileStats | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CardSlide | null>(null);
  const [feedbackByVersion, setFeedbackByVersion] = useState<Record<string, Feedback>>({});
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ text: string; url?: string; retry?: boolean } | null>(null);
  const [authPrompt, setAuthPrompt] = useState<AuthPromptKind | null>(null);
  const [authPending, setAuthPending] = useState<AuthPending | null>(null);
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
  const answers = useRef(new Set<string>());
  const authPromptRef = useRef(authPrompt);
  const pendingFeedCard = useRef<Card | null>(null);
  const returnCard = useRef<Card | null>(null);
  const snapshotRef = useRef<FeedSnapshot | null>(null);
  const replayingRef = useRef(false);
  replayingRef.current = replaying;
  slidesRef.current = slides;
  activeRef.current = activeIndex;
  authPromptRef.current = authPrompt;

  const showToast = useCallback((text: string, extra?: { url?: string; retry?: boolean }) => {
    setToast({ text, ...extra });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    if (!extra?.url && !extra?.retry) toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const refreshProfile = useCallback(() => {
    const epoch = ++savedEpoch.current;
    setProfileLoading(true);
    return request<{ saved: Card[]; liked: Card[]; levels: ProfileLevels; stats: ProfileStats }>(sessionId, "/api/profile")
      .then(({ saved, liked, levels: nextLevels, stats: nextStats }) => {
        if (epoch !== savedEpoch.current) return;
        setSavedCards(saved);
        setLikedCards(liked);
        setLevels(nextLevels);
        setStats(nextStats);
        setProfileError(null);
      })
      .catch((cause) => {
        if (epoch === savedEpoch.current) setProfileError(message(cause));
      })
      .finally(() => {
        if (epoch === savedEpoch.current) setProfileLoading(false);
      });
  }, [sessionId]);

  useEffect(() => {
    document.cookie = `${guestSessionCookie}=${sessionId}; Path=/; Max-Age=${guestSessionMaxAge}; SameSite=Lax`;
    void refreshProfile();
  }, [sessionId, refreshProfile]);

  useEffect(() => {
    if (!authError || reportedAuthError) return;
    reportedAuthError = true;
    showToast("Входът не успя. Опитай отново.");
    const url = new URL(window.location.href);
    if (!url.searchParams.has("auth")) return;
    url.searchParams.delete("auth");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [authError, showToast]);

  useEffect(() => {
    const raw = window.sessionStorage.getItem("techtok-return");
    if (!raw) return;
    let stored: { pathname?: string; cardId?: string };
    try {
      stored = JSON.parse(raw) as { pathname?: string; cardId?: string };
    } catch {
      window.sessionStorage.removeItem("techtok-return");
      return;
    }
    if (stored.pathname !== window.location.pathname || !stored.cardId || stored.cardId === firstCard?.cardId) {
      window.sessionStorage.removeItem("techtok-return");
      return;
    }
    const cardId = stored.cardId;
    let ignore = false;
    void request<{ card: Card }>(sessionId, `/api/cards/${cardId}`)
      .then(({ card }) => {
        if (ignore) return;
        window.sessionStorage.removeItem("techtok-return");
        setSlides((current) => {
          if (current.some((slide) => slide.type === "card" && slide.card.cardId === card.cardId)) return current;
          const presentation = nextPresentation.current++;
          const slide: CardSlide = {
            type: "card",
            key: `return-${card.versionId}-${presentation}`,
            card,
            source: "feed",
            presentation,
          };
          return [slide, ...current];
        });
        pendingScroll.current = { index: 0, smooth: false };
        setActiveIndex(0);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [firstCard?.cardId, sessionId]);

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

    const exclude = excludeIds(slides, seenRef.current);
    const key = `${feedEpoch.current}|${topic ?? ""}|${replaying ? "replay" : ""}|${[...exclude].sort().join(",")}`;
    if (fetchedKey.current === key) return;
    fetchedKey.current = key;
    const epoch = feedEpoch.current;
    let ignore = false;

    void request<FeedPage>(sessionId, feedPath(topic, exclude, replaying))
      .then(({ cards: nextCards, suggestion: nextSuggestion }) => {
        if (ignore || epoch !== feedEpoch.current) return;
        if (!nextCards.length) {
          setSuggestion(nextSuggestion);
          setSlides((current) => current.some((slide) => slide.type === "end") ? current : [...current, { type: "end", key: "end" }]);
          return;
        }
        setSuggestion(null);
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
  }, [activeIndex, loading, replaying, sessionId, showToast, slides, topic]);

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

  function rememberSnapshot() {
    if (!slidesRef.current.some((slide) => slide.type === "card")) return;
    snapshotRef.current = {
      slides: slidesRef.current,
      topic,
      activeIndex: activeRef.current,
      suggestion,
    };
    setCanGoBack(true);
  }

  function restoreSnapshot() {
    const snapshot = snapshotRef.current;
    if (!snapshot) return;
    snapshotRef.current = null;
    setCanGoBack(false);
    setReplaying(false);
    feedEpoch.current += 1;
    fetchedKey.current = null;
    setTopic(snapshot.topic);
    setSuggestion(snapshot.suggestion);
    setSlides(snapshot.slides);
    setActiveIndex(snapshot.activeIndex);
    pendingScroll.current = { index: snapshot.activeIndex, smooth: false };
    setLoading(false);
  }

  function selectTopic(nextTopic: string | null, force = false) {
    setSheet(null);
    if (!force && nextTopic === topic) return;
    if (nextTopic && nextTopic !== topic) {
      void request(sessionId, "/api/topics/choice", {
        method: "POST",
        body: JSON.stringify({ topic: nextTopic }),
      }).catch(() => {});
    }
    rememberSnapshot();
    const epoch = ++feedEpoch.current;
    fetchedKey.current = null;
    setReplaying(false);
    setTopic(nextTopic);
    setLoading(true);
    setSlides([]);
    setActiveIndex(0);
    pendingScroll.current = { index: 0, smooth: false };
    void request<FeedPage>(sessionId, feedPath(nextTopic, seenRef.current))
      .then(({ cards, suggestion: nextSuggestion }) => {
        if (epoch !== feedEpoch.current) return;
        setSuggestion(cards.length ? null : nextSuggestion);
        if (cards.length) {
          snapshotRef.current = null;
          setCanGoBack(false);
          setSlides(cards.map((card) => toSlide(card, "feed")));
          return;
        }
        setSlides([{ type: "end", key: "end" }]);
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

  function startReplay() {
    const epoch = ++feedEpoch.current;
    fetchedKey.current = null;
    seenRef.current = new Set();
    setReplaying(true);
    setLoading(true);
    setSlides([]);
    setActiveIndex(0);
    pendingScroll.current = { index: 0, smooth: false };
    void request<FeedPage>(sessionId, feedPath(topic, [], true))
      .then(({ cards, suggestion: nextSuggestion }) => {
        if (epoch !== feedEpoch.current) return;
        setSuggestion(cards.length ? null : nextSuggestion);
        if (cards.length) {
          snapshotRef.current = null;
          setCanGoBack(false);
          setSlides(cards.map((card) => toSlide(card, "feed")));
          return;
        }
        setSlides([{ type: "end", key: "end" }]);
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

  function openAuthPrompt(kind: "save" | "feed", card: Card) {
    if (account) return;
    const key = kind === "save" ? "techtok-save-hint" : "techtok-feed-hint";
    if (window.sessionStorage.getItem(key)) return;
    if (authPromptRef.current) {
      if (kind === "feed") pendingFeedCard.current = card;
      return;
    }
    window.sessionStorage.setItem(key, "1");
    returnCard.current = card;
    setSheet(null);
    setAuthPrompt(kind);
  }

  function closeAuthPrompt() {
    const pending = pendingFeedCard.current;
    pendingFeedCard.current = null;
    setAuthPrompt(null);
    if (pending && !account && !window.sessionStorage.getItem("techtok-feed-hint")) {
      window.sessionStorage.setItem("techtok-feed-hint", "1");
      returnCard.current = pending;
      setAuthPrompt("feed");
    }
  }

  function noteAnswer(card: Card) {
    if (account || answers.current.has(card.versionId)) return;
    answers.current.add(card.versionId);
    if (answers.current.size >= answerPromptCount) openAuthPrompt("feed", card);
  }

  function rememberReturn() {
    const slide = slidesRef.current[activeRef.current];
    const card = returnCard.current ?? (slide?.type === "card" ? slide.card : null);
    if (!card) return;
    window.sessionStorage.setItem("techtok-return", JSON.stringify({
      pathname: window.location.pathname,
      versionId: card.versionId,
      cardId: card.cardId,
    }));
  }

  async function continueWith(provider: AuthProvider) {
    if (provider === "apple" && !appleEnabled) return;
    if (!authConfigured) {
      showToast("Входът още не е настроен.");
      return;
    }
    const supabase = browserSupabase();
    if (!supabase) {
      showToast("Входът още не е настроен.");
      return;
    }
    rememberReturn();
    setAuthPending(provider);
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(window.location.pathname)}`;
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo } });
    if (error) {
      setAuthPending(null);
      showToast("Входът не успя. Опитай отново.");
    }
  }

  function patchCard(versionId: string, recipe: (card: Card) => Card) {
    setSlides((current) => current.map((slide) => slide.type === "card" && slide.card.versionId === versionId
      ? { ...slide, card: recipe(slide.card) }
      : slide));
    setPreview((current) => current && current.card.versionId === versionId ? { ...current, card: recipe(current.card) } : current);
    setSavedCards((current) => current?.map((card) => card.versionId === versionId ? recipe(card) : card) ?? current);
    setLikedCards((current) => current?.map((card) => card.versionId === versionId ? recipe(card) : card) ?? current);
  }

  function rememberCollection(kind: ReactionKind, card: Card, active: boolean, count: number) {
    savedEpoch.current += 1;
    const update = (current: Card[] | null) => {
      const list = current ?? [];
      if (!active) return list.filter((item) => item.versionId !== card.versionId);
      const nextCard = kind === "like"
        ? { ...card, liked: true, likeCount: count }
        : { ...card, saved: true, saveCount: count };
      if (list.some((item) => item.versionId === card.versionId)) {
        return list.map((item) => item.versionId === card.versionId ? nextCard : item);
      }
      return [nextCard, ...list];
    };
    if (kind === "save") setSavedCards(update);
    else setLikedCards(update);
  }

  async function toggleReaction(card: Card, kind: ReactionKind) {
    const key = `${card.versionId}:${kind}`;
    if (locks.current.has(key)) return;
    locks.current.add(key);
    const next = kind === "like" ? !card.liked : !card.saved;
    patchCard(card.versionId, (current) => kind === "like"
      ? { ...current, liked: next, likeCount: Math.max(0, current.likeCount + (current.liked === next ? 0 : next ? 1 : -1)) }
      : { ...current, saved: next, saveCount: Math.max(0, current.saveCount + (current.saved === next ? 0 : next ? 1 : -1)) });
    rememberCollection(
      kind,
      card,
      next,
      kind === "like"
        ? Math.max(0, card.likeCount + (card.liked === next ? 0 : next ? 1 : -1))
        : Math.max(0, card.saveCount + (card.saved === next ? 0 : next ? 1 : -1)),
    );
    const promptSave = kind === "save" && next && !card.saved;
    try {
      const result = await request<ReactionResult>(sessionId, "/api/reactions", {
        method: "POST",
        body: JSON.stringify({ versionId: card.versionId, kind, active: next }),
      });
      patchCard(card.versionId, (current) => kind === "like"
        ? { ...current, liked: result.active, likeCount: result.count }
        : { ...current, saved: result.active, saveCount: result.count });
      if (promptSave && result.active) openAuthPrompt("save", card);
      void refreshProfile();
    } catch (cause) {
      patchCard(card.versionId, () => card);
      void refreshProfile();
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

  function recordShare(card: Card) {
    void request(sessionId, "/api/shares", {
      method: "POST",
      body: JSON.stringify({ versionId: card.versionId }),
    }).catch(() => {});
  }

  async function share(card: Card) {
    const url = new URL(`/c/${card.slug}`, window.location.origin).href;
    if (navigator.share) {
      try {
        await navigator.share({ title: `TechTok · ${card.title}`, url });
        recordShare(card);
        return;
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast("Връзката е копирана.");
      recordShare(card);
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
        if (authPrompt) closeAuthPrompt();
        else if (preview) setPreview(null);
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
  }, [authPrompt, preview, sheet, toast]);

  function retryFeed() {
    fetchedKey.current = null;
    setToast(null);
    if (!slidesRef.current.some((slide) => slide.type === "card")) {
      if (replayingRef.current) startReplay();
      else selectTopic(topic, true);
      return;
    }
    setSlides((current) => current.filter((slide) => slide.type !== "end"));
  }

  useEffect(() => {
    const onEnd = slides[activeIndex]?.type === "end";
    if (!onEnd || loading) return;

    let cancelled = false;
    const poll = () => {
      if (cancelled || document.hidden) return;
      const exclude = excludeIds(slidesRef.current, seenRef.current);
      const epoch = feedEpoch.current;
      void request<FeedPage>(sessionId, feedPath(topic, exclude, replayingRef.current))
        .then(({ cards: nextCards }) => {
          if (cancelled || epoch !== feedEpoch.current || !nextCards.length) return;
          const kept = slidesRef.current.filter((slide) => slide.type !== "end");
          const owned = new Set(kept.flatMap((slide) => slide.type === "card" ? [slide.card.cardId] : []));
          const additions = nextCards.filter((card) => !owned.has(card.cardId)).map((card) => toSlide(card, "feed"));
          if (!additions.length) return;
          setSuggestion(null);
          snapshotRef.current = null;
          setCanGoBack(false);
          setSlides((current) => {
            const live = current.filter((slide) => slide.type !== "end");
            const ids = new Set(live.flatMap((slide) => slide.type === "card" ? [slide.card.cardId] : []));
            const unique = additions.filter((slide) => !ids.has(slide.card.cardId));
            if (!unique.length) return current;
            return [...live, ...unique];
          });
          showToast("Има нови карти");
        })
        .catch(() => {});
    };

    const timer = window.setInterval(poll, endPollMs);
    const onVisible = () => {
      if (!document.hidden) poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [activeIndex, loading, sessionId, showToast, slides, topic]);

  const topicLabel = topic ?? "Теми";
  const homeActive = !topic && sheet === null;
  const topicsActive = sheet === "topics" || (topic !== null && sheet !== "profile");

  return (
    <div className="app-frame">
      <div className="phone">
        <div className="scroller" ref={scroller} aria-hidden={sheet !== null || preview !== null || authPrompt !== null}>
          {slides.map((slide, index) => slide.type === "end" ? (
            <section className="snap end-slide" data-index={index} key="end">
              <h1 tabIndex={-1}>{topic ? "Няма повече карти по темата" : "Стигна края на лентата"}</h1>
              <p>{topic ? `Видя наличните карти за „${topic}“.` : "Видя всички карти в тази сесия."}</p>
              <p>Подготвяме нови карти…</p>
              {canGoBack && (
                <button className="restart" type="button" onClick={restoreSnapshot}>
                  Назад
                </button>
              )}
              <button className={canGoBack ? "restart ghost" : "restart"} type="button" onClick={startReplay}>
                Повтори видените
              </button>
              {topic && suggestion && (
                <button className="restart" type="button" onClick={() => selectTopic(suggestion.topic)}>
                  Продължи с {suggestion.topic}
                </button>
              )}
              {topic && (
                <button className="restart ghost" type="button" onClick={() => {
                  if (canGoBack && snapshotRef.current?.topic === null) restoreSnapshot();
                  else selectTopic(null);
                }}>
                  Към всички теми
                </button>
              )}
              {!account && <a className="restart ghost" href="/?new=1">Започни нова сесия</a>}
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
                onFeedback={(feedback) => {
                  setFeedbackByVersion((current) => ({ ...current, [slide.card.versionId]: feedback }));
                  if (feedback.kind === "answer") noteAnswer(slide.card);
                }}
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
        <a className="interview-entry" href="/interview">Интервю</a>
        <div className="feed-switch">
          <button className={!topic ? "active" : ""} type="button" onClick={() => selectTopic(null)}>За теб</button>
          <button className={topic ? "active" : ""} type="button" onClick={openTopics}>{topicLabel}</button>
        </div>

        <nav className="dock" aria-label="Навигация">
          <button className={`dock-button${homeActive ? " active" : ""}`} type="button" onClick={() => {
            setPreview(null);
            if (canGoBack && snapshotRef.current?.topic === null) restoreSnapshot();
            else if (topic) selectTopic(null);
            else { setSheet(null); scrollTo(0, false); }
          }}>
            <FeedIcon />
            <span>Лента</span>
          </button>
          <button className={`dock-button${topicsActive ? " active" : ""}`} type="button" onClick={openTopics}>
            <TopicsIcon />
            <span>Теми</span>
          </button>
          <button className={`dock-button${sheet === "profile" ? " active" : ""}`} type="button" onClick={() => { setPreview(null); setSheet("profile"); void refreshProfile(); }}>
            <ProfileIcon />
            <span>Профил</span>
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
        <ProfileView
          open={sheet === "profile"}
          account={account}
          saved={savedCards}
          liked={likedCards}
          levels={levels}
          stats={stats}
          tab={profileTab}
          loading={profileLoading}
          error={profileError}
          onTab={setProfileTab}
          onOpen={openSavedCard}
          onRemove={(card, kind) => void toggleReaction(card, kind)}
          onAuth={(mode) => setAuthPrompt(mode)}
          onBrowseFeed={() => setSheet(null)}
        />

        <AuthSheet
          prompt={authPrompt}
          appleEnabled={appleEnabled}
          pending={authPending}
          onClose={closeAuthPrompt}
          onContinue={(provider) => void continueWith(provider)}
          onPending={setAuthPending}
          onRememberReturn={rememberReturn}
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
              onFeedback={(feedback) => {
                setFeedbackByVersion((current) => ({ ...current, [preview.card.versionId]: feedback }));
                if (feedback.kind === "answer") noteAnswer(preview.card);
              }}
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
