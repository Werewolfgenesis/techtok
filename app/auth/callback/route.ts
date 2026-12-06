import { redirect } from "next/navigation";
import { establishAccount } from "@/lib/accounts";
import { supabaseServer } from "@/lib/supabase-server";

function safeNext(value: string | null) {
  if (!value || value.includes("\\")) return "/";
  try {
    const url = new URL(value, "http://techtok.local");
    if (url.origin !== "http://techtok.local" || url.username || url.password) return "/";
    return `${url.pathname}${url.search}`;
  } catch {
    return "/";
  }
}

function withAuthError(path: string) {
  const url = new URL(path, "http://techtok.local");
  url.searchParams.set("auth", "error");
  return `${url.pathname}${url.search}`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  const code = url.searchParams.get("code");
  const supabase = await supabaseServer();
  if (!supabase || !code || url.searchParams.get("error")) redirect(withAuthError(next));

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) redirect(withAuthError(next));

  const { data, error: userError } = await supabase.auth.getUser();
  if (userError || !data.user) redirect(withAuthError(next));

  await establishAccount(data.user);
  redirect(next);
}
