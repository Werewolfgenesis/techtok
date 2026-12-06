export function authFlags() {
  return {
    authConfigured: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    appleEnabled: process.env.NEXT_PUBLIC_AUTH_APPLE === "1",
  };
}
