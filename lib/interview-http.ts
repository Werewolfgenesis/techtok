import "server-only";
import { json, requireAccount } from "./api";
import { InterviewError, interviewStatus } from "./interview-store";

export async function signedIn() {
  const account = await requireAccount();
  if (!account) {
    return { account: null, error: json({ error: "Влез, за да ползваш Interview Mode." }, 401) };
  }
  return { account, error: null };
}

export function caught(error: unknown) {
  if (error instanceof InterviewError) return json({ error: error.message, code: error.code }, interviewStatus(error));
  console.error(error);
  return json({ error: "Възникна проблем. Опитай отново." }, 500);
}
