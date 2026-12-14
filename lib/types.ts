export type Card = {
  cardId: string;
  versionId: string;
  slug: string;
  format: "case" | "question";
  topic: string;
  title: string;
  scenario: string | null;
  question: string;
  options: string[];
  followUpCardId: string | null;
  likeCount: number;
  saveCount: number;
  liked: boolean;
  saved: boolean;
};

export type Source = "feed" | "share" | "follow_up";

export type CardAction = { kind: "answer"; option: number } | { kind: "reveal" };

export type Feedback = {
  kind: CardAction["kind"];
  selectedOption: number | null;
  isCorrect: boolean | null;
  correctOption: number;
  explanation: string;
};

export type ReactionKind = "like" | "save";

export type ReactionResult = {
  kind: ReactionKind;
  active: boolean;
  count: number;
};

export type TopicSummary = {
  topic: string;
  count: number;
};

export type FeedPage = {
  cards: Card[];
  suggestion: { topic: string } | null;
};

export type AccountProfile = {
  displayName: string | null;
  avatarUrl: string | null;
  email: string | null;
};

export type AuthProvider = "google" | "apple";
export type AuthPending = AuthProvider | "email";

export type LevelName = "Начинаещ" | "Junior" | "Mid" | "Senior";

export type ShownLevel =
  | { kind: "level"; label: LevelName }
  | { kind: "calibrating"; remaining: number };

export type TopicLevel = {
  topic: string;
  level: ShownLevel;
  answered: number;
  correct: number;
};

export type ProfileLevels = {
  overall: ShownLevel;
  topics: TopicLevel[];
};

export type DifficultyTotals = {
  answered: number;
  correct: number;
};

export type ProfileStats = {
  answered: number;
  correct: number;
  streak: number;
  bestStreak: number;
  byDifficulty: Record<"light" | "moderate" | "challenging", DifficultyTotals>;
};
