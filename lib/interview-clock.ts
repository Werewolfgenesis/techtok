export type ClockState = "active" | "paused" | "finalizing" | "finished";

export type ClockSnap = {
  state: ClockState;
  durationMs: number;
  activeMs: number;
  activeSince: number | null;
  lastActivityAt: number;
};

export type ClockView = {
  state: ClockState;
  activeMs: number;
  activeSince: number | null;
  remainingMs: number;
  timedOut: boolean;
  /** Persist when idle time should freeze the clock or the limit is reached. */
  changed: boolean;
};

export function projectClock(snap: ClockSnap, now: number, idleMs: number): ClockView {
  const durationMs = Math.max(0, snap.durationMs);
  if (snap.state === "finalizing" || snap.state === "finished" || snap.activeSince == null || snap.state === "paused") {
    const activeMs = Math.min(durationMs, Math.max(0, snap.activeMs));
    const remainingMs = durationMs - activeMs;
    const timedOut = remainingMs <= 0 && (snap.state === "active" || snap.state === "paused");
    return {
      state: snap.state,
      activeMs,
      activeSince: snap.state === "active" ? snap.activeSince : null,
      remainingMs,
      timedOut,
      changed: false,
    };
  }

  const cap = snap.lastActivityAt + idleMs;
  const end = Math.min(now, cap);
  const extra = Math.max(0, end - snap.activeSince);
  let activeMs = Math.min(durationMs, snap.activeMs + extra);
  const timedOut = activeMs >= durationMs;
  const idlePaused = !timedOut && now >= cap;
  return {
    state: idlePaused ? "paused" : snap.state,
    activeMs,
    activeSince: idlePaused || timedOut ? null : snap.activeSince,
    remainingMs: durationMs - activeMs,
    timedOut,
    changed: idlePaused || timedOut,
  };
}

export function foldUntil(snap: ClockSnap, now: number) {
  if (snap.activeSince == null || snap.state !== "active") {
    return Math.min(snap.durationMs, Math.max(0, snap.activeMs));
  }
  const extra = Math.max(0, now - snap.activeSince);
  return Math.min(snap.durationMs, snap.activeMs + extra);
}
