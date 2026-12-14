import { isUuid, json } from "@/lib/api";
import { modelNames, ModelRequestError, transcribeAudio } from "@/lib/models";
import { TURN_AUDIO_MAX_BYTES, TURN_AUDIO_MAX_MS } from "@/lib/plans";
import { recordAiUsage, recordFailedTurn, takeCandidateTurn } from "@/lib/interview-store";
import { caught, signedIn } from "@/lib/interview-http";

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/interview/sessions/[id]/turns">,
) {
  try {
    const { account, error } = await signedIn();
    if (!account) return error;
    const { id } = await params;
    const key = request.headers.get("idempotency-key")?.trim() ?? "";
    if (!isUuid(id)) return json({ error: "Интервюто не е намерено." }, 404);
    if (!key || key.length > 80) return json({ error: "Липсва ключ за заявката." }, 400);

    const type = request.headers.get("content-type") ?? "";
    const text = type.includes("multipart/form-data")
      ? await transcript(account.id, id, key, request)
      : await readText(request);
    if (text instanceof Response) return text;

    await takeCandidateTurn(account.id, id, { text, idempotencyKey: key, source: type.includes("multipart/form-data") ? "voice" : "text" });
    return json({ ok: true });
  } catch (error) {
    return caught(error);
  }
}

async function readText(request: Request) {
  const body: { text?: unknown } | null = await request.json().catch(() => null);
  if (typeof body?.text !== "string") return json({ error: "Напиши отговор." }, 400);
  return body.text;
}

async function transcript(accountId: string, sessionId: string, key: string, request: Request) {
  const form = await request.formData();
  const audio = form.get("audio");
  const durationMs = Number(form.get("durationMs"));
  if (!(audio instanceof File) || audio.size <= 0 || audio.size > TURN_AUDIO_MAX_BYTES) {
    return json({ error: "Записът е празен или е твърде дълъг." }, 400);
  }
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > TURN_AUDIO_MAX_MS) {
    return json({ error: "Записът трябва да е до 2 минути." }, 400);
  }
  const mime = audio.type || "audio/webm";
  if (!mime.startsWith("audio/")) return json({ error: "Форматът на записа не се приема." }, 400);

  try {
    const model = modelNames().transcribe;
    const result = await transcribeAudio(model, {
      mimeType: mime,
      data: Buffer.from(await audio.arrayBuffer()).toString("base64"),
    });
    await recordAiUsage(sessionId, "transcribe", model, result.usage, Math.round(durationMs));
    if (!result.text.trim()) {
      await recordFailedTurn(accountId, sessionId, key);
      return json({ error: "Не чух отговор. Опитай отново." }, 422);
    }
    return result.text;
  } catch (error) {
    await recordFailedTurn(accountId, sessionId, key);
    if (error instanceof ModelRequestError) {
      return json({ error: "Не успях да разчета гласа. Квотата е свободна. Опитай с текст или запиши отново." }, 422);
    }
    throw error;
  }
}
