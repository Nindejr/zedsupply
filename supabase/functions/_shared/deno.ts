// Deno-only wiring for the handlers: the database connection, sign-in lookup and fetch.
// Supabase provides SUPABASE_DB_URL, SUPABASE_URL and SUPABASE_ANON_KEY to every function.
import postgres from 'npm:postgres@3.4.11';
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import type { Deps, Json } from './handlers.ts';

const db = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false });
const auth = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });

export const deps: Deps = {
  env: name => Deno.env.get(name),
  async userIdForToken(token) {
    const { data, error } = await auth.auth.getUser(token);
    if (error || !data.user) return null;
    const rows = await db`SELECT id FROM users WHERE auth_id = ${data.user.id}`;
    return rows.length ? Number(rows[0].id) : null;
  },
  sql: (text, params) => db.unsafe(text, params as never[]) as unknown as Promise<Record<string, unknown>[]>,
  fetch: (input, init) => fetch(input, init),
  // Claude, only when ANTHROPIC_API_KEY is set (a Supabase secret; never in the site or repo).
  // Typed SDK errors are turned into a plain status for the handler.
  claude: Deno.env.get('ANTHROPIC_API_KEY') ? async params => {
    const client = claudeClient ??= new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), timeout: 60_000, maxRetries: 1 });
    try {
      return await client.beta.messages.create(params as never) as unknown as Json;
    } catch (e) {
      if (e instanceof Anthropic.APIError) throw Object.assign(new Error(e.message), { status: e.status ?? 502 });
      throw e;
    }
  } : undefined
};
let claudeClient: Anthropic | undefined;
