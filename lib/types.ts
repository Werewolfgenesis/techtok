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
