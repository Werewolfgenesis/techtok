import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { guestSessionCookie } from "@/lib/guest-session";
import { supabaseServer } from "@/lib/supabase-server";

export async function POST() {
  const supabase = await supabaseServer();
  if (supabase) {
    try {
      await supabase.auth.signOut();
    } catch {
      // Clearing the local session still logs the browser out of TechTok.
    }
  }
  (await cookies()).set(guestSessionCookie, "", {
    path: "/",
    maxAge: 0,
    sameSite: "lax",
    httpOnly: false,
  });
  redirect("/");
}
