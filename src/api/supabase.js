import { createClient } from "https://esm.sh/@supabase/supabase-js@2.121.0";

export const SUPABASE_URL = "https://wsaykqhojwfhpqzxptke.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_POCZfCJH8M-9Oj3qVKV6pw_GrzJBppw";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    flowType: "pkce"
  }
});
