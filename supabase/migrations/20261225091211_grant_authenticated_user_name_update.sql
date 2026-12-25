-- Permit a signed-in user to update only their own display name.
-- The existing users UPDATE RLS policy still enforces id = auth.uid().
grant update (name) on table public.users to authenticated;
