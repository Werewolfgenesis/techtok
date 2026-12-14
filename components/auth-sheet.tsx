"use client";

import { useEffect, useRef, useState } from "react";
import type { AuthPending, AuthProvider } from "@/lib/types";
import { AuthMethods, type AuthMode } from "./auth-methods";
import { CloseIcon } from "./icons";

export type AuthPromptKind = "save" | "feed" | "sign-up" | "sign-in" | "interview";

const promptCopy: Record<AuthPromptKind, { title: string; lead: string; mode: AuthMode }> = {
  save: {
    title: "Запазено за тази сесия",
    lead: "Запази тази карта и за следващия път.",
    mode: "sign-up",
  },
  feed: {
    title: "Запази персонализираната си лента",
    lead: "Историята и лентата остават и при следващото отваряне.",
    mode: "sign-up",
  },
  "sign-up": {
    title: "Създай акаунт",
    lead: "Запази колекцията и персонализираната си лента на всички устройства.",
    mode: "sign-up",
  },
  "sign-in": {
    title: "Вход в TechTok",
    lead: "Влез, за да заредиш запазените си карти и историята.",
    mode: "sign-in",
  },
  interview: {
    title: "Влез за безплатното интервю",
    lead: "Едно 5-минутно интервю с обратна връзка. След това избираш дали да продължиш.",
    mode: "sign-up",
  },
};

export function AuthSheet({
  prompt,
  appleEnabled,
  pending,
  onClose,
  onContinue,
  onPending,
  onRememberReturn,
}: {
  prompt: AuthPromptKind | null;
  appleEnabled: boolean;
  pending: AuthPending | null;
  onClose: () => void;
  onContinue: (provider: AuthProvider) => void;
  onPending: (pending: AuthPending | null) => void;
  onRememberReturn: () => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const [override, setOverride] = useState<{ prompt: AuthPromptKind; mode: AuthMode } | null>(null);

  useEffect(() => {
    if (prompt) closeButton.current?.focus();
  }, [prompt]);

  if (!prompt) return null;

  const initialMode = promptCopy[prompt].mode;
  const activeMode = override?.prompt === prompt ? override.mode : initialMode;
  const effectiveKey: AuthPromptKind = prompt === "sign-up" || prompt === "sign-in" ? activeMode : prompt;
  const { title, lead } = promptCopy[effectiveKey];

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet auth-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-sheet-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-header">
          <h2 id="auth-sheet-title">{title}</h2>
          <button ref={closeButton} className="sheet-close" type="button" onClick={onClose} aria-label="Затвори">
            <CloseIcon />
          </button>
        </div>
        <p className="auth-lead">{lead}</p>
        <AuthMethods
          appleEnabled={appleEnabled}
          pending={pending}
          initialMode={initialMode}
          onModeChange={(mode) => setOverride({ prompt, mode })}
          onContinue={onContinue}
          onPending={onPending}
          onRememberReturn={onRememberReturn}
        />
      </div>
    </div>
  );
}
