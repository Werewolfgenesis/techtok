import { establishAccount } from "@/lib/accounts";
import { supabaseServer } from "@/lib/supabase-server";

function failed(status: number) {
  return Response.json({ error: "Входът не успя." }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST() {
  const supabase = await supabaseServer();
  if (!supabase) return failed(503);
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return failed(401);
    await establishAccount(data.user);
  } catch {
    return failed(500);
  }
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
