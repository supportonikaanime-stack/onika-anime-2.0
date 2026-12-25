# Supabase backend

This directory contains the source for the Supabase Edge Function used by the OnikaAnime player.

## onika-player-progress

- Entry point: `functions/onika-player-progress/index.ts`
- JWT verification: enabled (`verify_jwt = true`)
- The function validates the caller's Supabase user token, then performs narrowly scoped server-side progress reads/writes.
- Required server-side environment variables are managed in Supabase and must never be copied into this repository:
  - `SUPABASE_URL`
  - `SUPABASE_ANON_KEY`
  - `SUPABASE_SERVICE_ROLE_KEY`

The service-role key is used only inside the Edge Function after the user's JWT is verified. It must not be added to GitHub Pages code, Cloudflare public Worker bindings, logs, or documentation.

The live database currently has an existing migration history. This repository does not yet contain a complete mirror of those historical SQL files. Do not treat a newly generated schema snapshot as a replacement for that history. Any future schema change must first be reconciled with the live migration list and existing constraints/RLS policies.
