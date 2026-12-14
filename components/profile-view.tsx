"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import type { AccountProfile, Card, ProfileLevels, ProfileStats, ReactionKind, TopicLevel } from "@/lib/types";
import type { AuthMode } from "./auth-methods";
import { topicHue } from "./card-view";
import { BookmarkIcon, HeartIcon, LogOutIcon, ProfileIcon } from "./icons";

function initialOf(name: string | null) {
  const trimmed = name?.trim();
  return trimmed ? [...trimmed][0]!.toUpperCase() : "?";
}

function looksLikeEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

const DIFFICULTIES = ["light", "moderate", "challenging"] as const;

const DIFFICULTY_LABEL = {
  light: "Леки",
  moderate: "Умерени",
  challenging: "Предизвикателни",
} as const;

function answerWord(count: number) {
  return count === 1 ? "отговор" : "отговора";
}

function percent(correct: number, answered: number) {
  if (answered <= 0) return "—";
  return `${Math.round((correct / answered) * 100)}%`;
}

function topicMeta(topic: TopicLevel) {
  if (topic.level.kind === "calibrating") {
    return `Калибриране · още ${topic.level.remaining} ${answerWord(topic.level.remaining)}`;
  }
  const count = `${topic.answered} ${answerWord(topic.answered)}`;
  if (topic.answered <= 0) return `${topic.level.label} · ${count}`;
  return `${topic.level.label} · ${count} · ${percent(topic.correct, topic.answered)}`;
}

function accountHeading(account: AccountProfile) {
  const storedName = account.displayName?.trim() || null;
  const email = account.email?.trim() || (storedName && looksLikeEmail(storedName) ? storedName : null);
  const hasName = Boolean(storedName && (!email || storedName.toLowerCase() !== email.toLowerCase()));
  if (hasName && storedName) return { title: storedName, email };
  const local = email?.split("@")[0]?.trim();
  return { title: local || "Акаунт", email };
}

export function ProfileView({
  open,
  account,
  saved,
  liked,
  levels,
  stats,
  tab,
  loading,
  error,
  onTab,
  onOpen,
  onRemove,
  onAuth,
  onBrowseFeed,
}: {
  open: boolean;
  account: AccountProfile | null;
  saved: Card[] | null;
  liked: Card[] | null;
  levels: ProfileLevels | null;
  stats: ProfileStats | null;
  tab: "save" | "like";
  loading: boolean;
  error: string | null;
  onTab: (tab: "save" | "like") => void;
  onOpen: (card: Card) => void;
  onRemove: (card: Card, kind: ReactionKind) => void;
  onAuth: (mode: AuthMode) => void;
  onBrowseFeed: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const heading = account ? accountHeading(account) : null;
  const cards = tab === "save" ? saved : liked;
  const savedCount = saved?.length ?? 0;
  const likedCount = liked?.length ?? 0;
  const hasActivity = savedCount > 0 || likedCount > 0;

  useEffect(() => {
    if (open) title.current?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <section className="profile" aria-labelledby="profile-name">
      <div className="profile-glow" aria-hidden="true" />

      <div className="profile-content">
        {account && (
          <div className="profile-topbar">
            <form method="post" action="/api/auth/sign-out">
              <button className="profile-logout" type="submit">
                <LogOutIcon size={16} />
                <span>Изход</span>
              </button>
            </form>
          </div>
        )}

        <header className="profile-hero">
          {account?.avatarUrl ? (
            <img
              className="profile-avatar"
              src={account.avatarUrl}
              alt=""
              width={64}
              height={64}
              referrerPolicy="no-referrer"
            />
          ) : account ? (
            <span className="profile-avatar profile-avatar-account" aria-hidden="true">
              {initialOf(heading?.title ?? null)}
            </span>
          ) : (
            <span className="profile-avatar profile-avatar-guest" aria-hidden="true">
              <ProfileIcon size={28} />
            </span>
          )}

          <h1 id="profile-name" className="profile-name" tabIndex={-1} ref={title}>
            {heading?.title ?? "Гост"}
          </h1>

          {heading ? (
            heading.email && <p className="profile-sub">{heading.email}</p>
          ) : (
            <span className="profile-badge">Временна сесия</span>
          )}

          {levels && (
            <p className="profile-level">
              <strong className={levels.overall.kind === "level" ? "is-level" : undefined}>
                {levels.overall.kind === "level"
                  ? levels.overall.label
                  : `Калибриране · още ${levels.overall.remaining} ${answerWord(levels.overall.remaining)}`}
              </strong>
              {levels.overall.kind === "level" && <span>общо ниво</span>}
            </p>
          )}

          <div className="profile-stats">
            <button
              type="button"
              className={`profile-stat${tab === "save" ? " active" : ""}`}
              onClick={() => onTab("save")}
            >
              <strong>{savedCount}</strong>
              <span>запазени</span>
            </button>
            <span className="profile-stat-divider" aria-hidden="true" />
            <button
              type="button"
              className={`profile-stat${tab === "like" ? " active" : ""}`}
              onClick={() => onTab("like")}
            >
              <strong>{likedCount}</strong>
              <span>харесвания</span>
            </button>
          </div>

          {stats && stats.answered === 0 && (
            <p className="profile-progress-empty">
              Отговори на няколко въпроса от лентата, за да видим нивото ти.
            </p>
          )}

          {stats && stats.answered > 0 && (
            <>
              <div className="profile-meters">
                <div className="profile-meter">
                  <strong>{percent(stats.correct, stats.answered)}</strong>
                  <span>точност</span>
                </div>
                <span className="profile-stat-divider" aria-hidden="true" />
                <div className="profile-meter">
                  <strong>{stats.streak}</strong>
                  <span>{stats.bestStreak > stats.streak ? `серия · рекорд ${stats.bestStreak}` : "серия"}</span>
                </div>
              </div>
              <div className="profile-difficulty">
                {DIFFICULTIES.map((difficulty) => (
                  <div key={difficulty}>
                    <strong>
                      {stats.byDifficulty[difficulty].correct}/{stats.byDifficulty[difficulty].answered}
                    </strong>
                    <span>{DIFFICULTY_LABEL[difficulty]}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </header>

        {!account && (
          <div className="profile-cta">
            <div className="profile-cta-copy">
              <p className="profile-cta-title">
                {hasActivity ? "Запази колекцията си" : "Запази напредъка си"}
              </p>
              <p className="profile-cta-desc">
                {hasActivity
                  ? "Пренеси запазените и харесаните карти в постоянен акаунт."
                  : "Влез, за да пазиш запазените карти и лентата си при всяко посещение."}
              </p>
            </div>
            <div className="profile-cta-actions">
              <button
                className="profile-cta-primary"
                type="button"
                onClick={() => onAuth("sign-up")}
              >
                Създай акаунт
              </button>
              <button
                className="profile-cta-secondary"
                type="button"
                onClick={() => onAuth("sign-in")}
              >
                Вход
              </button>
            </div>
          </div>
        )}

        {levels && stats && stats.answered > 0 && levels.topics.length > 0 && (
          <section className="profile-topics" aria-labelledby="profile-topics-title">
            <h2 id="profile-topics-title">Ниво по теми</h2>
            <ul className="profile-topic-list">
              {levels.topics.map((topic) => (
                <li
                  key={topic.topic}
                  className="profile-topic"
                  style={{ "--hue": topicHue(topic.topic) } as CSSProperties}
                >
                  <span className="profile-topic-name">
                    <span className="saved-dot" aria-hidden="true" />
                    {topic.topic}
                  </span>
                  <span className="profile-topic-meta">{topicMeta(topic)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="profile-tabs" role="tablist" aria-label="Колекция">
          <button
            className={`profile-tab save${tab === "save" ? " active" : ""}`}
            type="button"
            role="tab"
            aria-selected={tab === "save"}
            onClick={() => onTab("save")}
          >
            <BookmarkIcon size={18} filled={tab === "save"} />
            <span>Запазени</span>
          </button>
          <button
            className={`profile-tab like${tab === "like" ? " active" : ""}`}
            type="button"
            role="tab"
            aria-selected={tab === "like"}
            onClick={() => onTab("like")}
          >
            <HeartIcon size={18} filled={tab === "like"} />
            <span>Харесани</span>
          </button>
        </div>

        {loading && !cards && <p className="profile-loading">Зареждане…</p>}
        {error && <p className="inline-error" role="alert">{error}</p>}

        {cards && !cards.length && !loading && (
          <div className="profile-empty">
            <span className="profile-empty-icon" aria-hidden="true">
              {tab === "save" ? <BookmarkIcon size={24} /> : <HeartIcon size={24} />}
            </span>
            <p className="profile-empty-title">
              {tab === "save" ? "Още нямаш запазени карти" : "Още нямаш харесани карти"}
            </p>
            <p className="profile-empty-desc">
              {tab === "save"
                ? "Запазвай интересните казуси от лентата, за да се връщаш към тях."
                : "Харесай карта или докосни два пъти, за да я добавиш тук."}
            </p>
            <button className="profile-empty-cta" type="button" onClick={onBrowseFeed}>
              Към лентата
            </button>
          </div>
        )}

        {cards && cards.length > 0 && (
          <ul className="saved-list">
            {cards.map((card) => (
              <li
                key={card.versionId}
                className="saved-card"
                style={{ "--hue": topicHue(card.topic) } as CSSProperties}
              >
                <button className="saved-open" type="button" onClick={() => onOpen(card)}>
                  <span className="saved-kicker">
                    <span className="saved-dot" aria-hidden="true" />
                    {card.format === "case" ? "Бизнес казус" : "Технически въпрос"} · #{card.topic}
                  </span>
                  <span className="saved-title">{card.title}</span>
                </button>
                <button
                  className={`icon-button ${tab}`}
                  type="button"
                  aria-label={tab === "save" ? "Премахни от запазените" : "Премахни харесването"}
                  onClick={() => onRemove(card, tab)}
                >
                  {tab === "save" ? <BookmarkIcon size={20} filled /> : <HeartIcon size={20} filled />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
