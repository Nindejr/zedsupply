# Staging copy (free)

This `staging` branch is a test copy of Zed Supply. It runs on **Cloudflare Pages** (website)
and a **second free Supabase project** (backend), so nothing here touches the live shop or
its database. It differs from `main` only in:

- `_headers` and `robots.txt`: search engines are told not to index it;
- `js/ad-tags.js`: Google Analytics and Clarity are off, so tests don't count as visitors;
- `404.html`: the site sits at the root of its address (`/`), not under `/zedsupply/`;
- `js/catalogue.js`: `settings.api` points at the staging Supabase project (added once it exists);
- this file.

To bring in new work from `main`: `git merge main` on this branch.

## 1. Supabase staging project (owner, in the dashboard)

1. supabase.com → **New project**, on the free plan. Name it e.g. `zedsupply-staging`, region
   closest to Zambia, and a new database password kept in your password manager (not in chat).
2. Note the **Project URL** and the **publishable key** (Project Settings → API Keys). Both
   are public and go into `js/catalogue.js`. Never the secret/service_role key.
3. Free projects pause after a week without activity; restore them from the dashboard.
   The free plan has no backups, so keep only test data here.

## 2. Database and functions (from this folder, `Bine-staging`)

Run these from **this** folder only. Its Supabase link is separate from the main folder's,
which stays linked to the live project.

```
npx supabase link --project-ref <staging-ref>
npx supabase db push --linked
npx supabase functions deploy place-order start-payment payment-webhook send-notifications daily-jobs courier-quote courier-webhook ai-assist
```

Check `npx supabase projects list` shows the staging project as linked before `db push`.

Then load the reference data and the sample listings (both are safe to run again; see
`db/README.md`, "Staging catalogue"). `db/staging-products.sql` is for staging only:

```
npx supabase db query --remote=<staging-ref> -f supabase/seed.sql
npx supabase db query --remote=<staging-ref> -f db/staging-products.sql
```

## 3. Secrets (Edge Functions → Secrets)

| Secret | Staging value |
| --- | --- |
| `ALLOWED_ORIGINS` | the Cloudflare address, e.g. `https://zedsupply-staging.pages.dev` |
| `SITE_URL` | the same address with a trailing `/` |
| `CRON_SECRET` | a new long random string, different from the live one |

Leave payment, WhatsApp, email, courier and `ANTHROPIC_API_KEY` unset. Without them, payments
answer "not available", messages stay queued, courier quotes stay off and the AI helper says it
isn't set up. Add a provider's **sandbox** keys only when testing that provider.

## 4. Sign-in and schedules (dashboard)

- Authentication → Sign In / Providers: email on, with confirmation.
- Authentication → Email Templates: the sign-in (magic link) template must include
  `{{ .Token }}`, the 6-digit code the site asks for.
- Authentication → URL Configuration: Site URL and redirect URL = the Cloudflare address.
- Supabase's built-in email sender is for testing only and is heavily limited; check the
  dashboard's note on who it will send to. For more testers, set a custom SMTP sender.
- Integrations → Cron: `send-notifications` every 5 minutes and `daily-jobs` daily at 02:00,
  each with the header `Authorization: Bearer <CRON_SECRET>`.

## 5. Cloudflare Pages (owner)

1. dash.cloudflare.com → Workers & Pages → Create → Pages → **Connect to Git** → the
   `zedsupply` repository.
2. Production branch: **`staging`**. Framework preset: None. Build command: empty.
   Build output directory: `/`.
3. Every push to `staging` republishes the test site. The live shop is unaffected: GitHub
   Pages still publishes `main`.

## 6. Switch the staging site on

With the Project URL and publishable key, set in `js/catalogue.js` on this branch:

```
api: { enabled: true, url: 'https://<staging-ref>.supabase.co', key: '<publishable key>' },
```

Then run the **Staging rehearsal** in `INTEGRATION-READINESS.md`. Never copy this `api` line
to `main`.
