"use client";

import { useEffect, useRef } from "react";
import type { TopicSummary } from "@/lib/types";
import { CheckIcon, CloseIcon } from "./icons";

export function TopicSheet({
  open,
  topics,
  active,
  onClose,
  onSelect,
}: {
  open: boolean;
  topics: TopicSummary[];
  active: string | null;
  onClose: () => void;
  onSelect: (topic: string | null) => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const total = topics.reduce((sum, topic) => sum + topic.count, 0);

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
        aria-labelledby="topic-sheet-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-header">
          <h2 id="topic-sheet-title">Теми</h2>
          <button ref={closeButton} className="sheet-close" type="button" onClick={onClose} aria-label="Затвори">
            <CloseIcon />
          </button>
        </div>
        <div className="topic-list">
          <button className={`topic-option${!active ? " active" : ""}`} type="button" onClick={() => onSelect(null)}>
            <span>Всички теми</span>
            <span className="topic-count">{total || ""}{!active && <CheckIcon />}</span>
          </button>
          {topics.map((topic) => {
            const selected = topic.topic === active;
            return (
              <button
                key={topic.topic}
                className={`topic-option${selected ? " active" : ""}`}
                type="button"
                onClick={() => onSelect(topic.topic)}
              >
                <span>#{topic.topic}</span>
                <span className="topic-count">{topic.count}{selected && <CheckIcon />}</span>
              </button>
            );
          })}
          {!topics.length && <p className="sheet-empty">Няма публикувани теми.</p>}
        </div>
      </div>
    </div>
  );
}
