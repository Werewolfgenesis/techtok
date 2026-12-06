"use client";

import { useEffect, useRef } from "react";
import type { Card } from "@/lib/types";
import { BookmarkIcon, CloseIcon } from "./icons";

export function SavedSheet({
  open,
  cards,
  loading,
  error,
  onClose,
  onOpen,
  onUnsave,
}: {
  open: boolean;
  cards: Card[] | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onOpen: (card: Card) => void;
  onUnsave: (card: Card) => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) closeButton.current?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="saved-sheet-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-header">
          <h2 id="saved-sheet-title">Запазени</h2>
          <button ref={closeButton} className="sheet-close" type="button" onClick={onClose} aria-label="Затвори">
            <CloseIcon />
          </button>
        </div>
        {loading && !cards && <p className="sheet-empty">Зареждане…</p>}
        {error && <p className="inline-error" role="alert">{error}</p>}
        {cards && !cards.length && !loading && <p className="sheet-empty">Нямаш запазени карти в тази сесия.</p>}
        {cards && cards.length > 0 && (
          <ul className="saved-list">
            {cards.map((card) => (
              <li key={card.versionId}>
                <button className="saved-open" type="button" onClick={() => onOpen(card)}>
                  <span className="saved-kicker">
                    {card.format === "case" ? "Бизнес казус" : "Технически въпрос"} · {card.topic}
                  </span>
                  <span className="saved-title">{card.title}</span>
                </button>
                <button className="icon-button" type="button" aria-label="Премахни от запазените" onClick={() => onUnsave(card)}>
                  <BookmarkIcon size={22} filled />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
