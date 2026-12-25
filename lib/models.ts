import { EMBEDDING_DIM, normalize } from "./fill.ts";

const api = "https://generativelanguage.googleapis.com/v1beta";

export class ModelRequestError extends Error {
  retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "ModelRequestError";
    this.retryable = retryable;
  }
}

export function hasModelKey() {
  return Boolean(process.env.GEMINI_API_KEY);
}

export type ModelUsage = {
  inputTokens: number;
  outputTokens: number;
};

export type ModelPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

export function modelNames() {
  const flash = process.env.GEMINI_GENERATOR_MODEL || "gemini-3.5-flash-lite";
  return {
    generator: flash,
    reviewer: process.env.GEMINI_REVIEWER_MODEL || flash,
    embedding: process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001",
    interviewer: process.env.GEMINI_INTERVIEW_MODEL || flash,
    feedback: process.env.GEMINI_FEEDBACK_MODEL || flash,
    transcribe: process.env.GEMINI_TRANSCRIBE_MODEL || flash,
  };
}

export async function completeJson(model: string, prompt: string, temperature: number) {
  const { json } = await completeChat(model, [{ role: "user", parts: [{ text: prompt }] }], temperature);
  return json;
}

export async function completeChat(
  model: string,
  contents: { role: "user" | "model"; parts: ModelPart[] }[],
  temperature: number,
) {
  const body = await post(`models/${model}:generateContent`, {
    contents: contents.map(toGemini),
    generationConfig: { temperature, responseMimeType: "application/json" },
  });
  return { json: readJson(candidateText(body)), usage: usageFrom(body) };
}

export async function transcribeAudio(model: string, audio: { mimeType: string; data: string }) {
  const body = await post(`models/${model}:generateContent`, {
    contents: [{
      role: "user",
      parts: [
        { text: "Транскрибирай речта. Запази езика на говорещия. Върни само казаното, без коментар." },
        { inline_data: { mime_type: audio.mimeType, data: audio.data } },
      ],
    }],
    generationConfig: { temperature: 0 },
  });
  return { text: candidateText(body).trim(), usage: usageFrom(body) };
}

export async function embedText(text: string) {
  const model = modelNames().embedding;
  const body = await post(`models/${model}:embedContent`, {
    content: { parts: [{ text }] },
    outputDimensionality: EMBEDDING_DIM,
  });
  const values = body.embedding?.values;
  if (!values || values.length !== EMBEDDING_DIM) {
    throw new ModelRequestError("Embedding размерът не е 768.", false);
  }
  return normalize(values);
}

async function post(path: string, payload: object): Promise<GeminiBody> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ModelRequestError("GEMINI_API_KEY is unset.", false);
  let response: Response;
  try {
    response = await fetch(`${api}/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Мрежова грешка.";
    throw new ModelRequestError(message, true);
  }
  const retryable = response.status === 429 || response.status === 500 || response.status === 503;
  const body = await response.json().catch(() => ({})) as GeminiBody;
  if (!response.ok) {
    throw new ModelRequestError(body.error?.message || `Gemini отговори с ${response.status}.`, retryable);
  }
  return body;
}

function readJson(text: string) {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) throw new ModelRequestError("Моделът не върна JSON.", false);
    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    } catch {
      throw new ModelRequestError("Моделът върна невалиден JSON.", false);
    }
  }
}

type GeminiBody = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  promptFeedback?: { blockReason?: string };
  embedding?: { values?: number[] };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  error?: { message?: string };
};

function toGemini(content: { role: "user" | "model"; parts: ModelPart[] }) {
  return {
    role: content.role,
    parts: content.parts.map((part) => (
      "text" in part
        ? { text: part.text }
        : { inline_data: { mime_type: part.inlineData.mimeType, data: part.inlineData.data } }
    )),
  };
}

function candidateText(body: GeminiBody) {
  const blocked = body.promptFeedback?.blockReason;
  if (blocked) throw new ModelRequestError(`Моделът отказа заявката (${blocked}).`, false);
  const parts = body.candidates?.[0]?.content?.parts ?? [];
  const text = parts.filter((part) => !part.thought && part.text).map((part) => part.text).join("");
  if (!text.trim()) throw new ModelRequestError("Моделът върна празен отговор.", false);
  return text;
}

function usageFrom(body: GeminiBody): ModelUsage {
  return {
    inputTokens: body.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: body.usageMetadata?.candidatesTokenCount ?? 0,
  };
}
