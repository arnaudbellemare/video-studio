# Deploying Video Studio

The studio runs as one container behind Caddy, which provides automatic HTTPS. People sign up themselves and get a free trial. The trial allows `STUDIO_TRIAL_RENDERS` renders (default 2), all watermarked; previews are free. After that they subscribe through Stripe Checkout.

> Status: the Dockerfile follows remotion.dev/docs/docker, but it has **not been built or run yet**. Build it once in Stripe test mode before going live.

## 1. Server and domain

1. Rent a Linux VPS with Docker and the Docker Compose plugin. Renders are CPU-heavy: more cores render faster, and each render uses one Chrome instance.
2. Point a DNS `A` record for your domain (for example `studio.yourcompany.com`) at the server's IP.
3. Open ports 80 and 443. Caddy needs both to get and renew certificates.

## 2. Stripe

Set this up in the Stripe Dashboard. Use test mode first, then repeat it in live mode.

1. **Product and price.** Create a product (for example "Video Studio Pro") with a recurring price. Its price id (`price_…`) becomes `STRIPE_PRICE_ID`.
2. **API key.** Copy the secret key (`sk_test_…` or `sk_live_…`). It becomes `STRIPE_SECRET_KEY`.
3. **Webhook.**
   - Add an endpoint `https://<your domain>/v1/billing/webhook`.
   - Subscribe it to these events:
     - `checkout.session.completed`
     - `customer.subscription.created`
     - `customer.subscription.updated`
     - `customer.subscription.deleted`
   - Its signing secret (`whsec_…`) becomes `STRIPE_WEBHOOK_SECRET`.
4. **Customer portal.** Turn it on (Settings → Billing → Customer portal), so subscribers can change cards or cancel through `POST /v1/billing/portal`.

## 3. Run it

Next to `docker-compose.yml`, create a `.env` file. Never commit it.

```
STUDIO_DOMAIN=studio.yourcompany.com
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PRICE_ID=price_...
STRIPE_WEBHOOK_SECRET=whsec_...
STUDIO_TRIAL_RENDERS=2
STUDIO_PRO_MONTHLY_RENDERS=50
```

Then start it and check it:

```
docker compose up -d --build
curl https://studio.yourcompany.com/health
```

The first build downloads the Kokoro voice models (about 450 MB), checks them by SHA-256, and fetches Chrome Headless Shell.

## 4. Check the paid flow in test mode

1. Open `https://<domain>/` and sign up with an email. You get an API key.
2. Render twice (for example through the MCP tool `render_video`). Both videos should carry the "free trial" watermark.
3. The third render is refused with `trial_used`. Call `upgrade`, or `POST /v1/billing/checkout`. Open the link and pay with Stripe's test card `4242 4242 4242 4242`.
4. The webhook activates the account. The next render has no watermark.
5. Cancel from the customer portal. Renders are refused again.

## 5. Publish the one-command client

The `client/` folder is the `video-studio` npm package (`npx -y video-studio setup you@company.com`).

1. In `client/cli.mjs`, set `DEFAULT_URL` to `https://<your domain>`.
2. From `client/`, run `npm publish`. It needs your npm account.

After that, users need only:

```
npx -y video-studio setup you@company.com
claude mcp add video-studio -- npx -y video-studio mcp
```

## 6. Local installs (`npx -y video-studio init`)

Local installs download the app from this server, render on the customer's machine, and buy through this server.

1. **Licence key.** The first licence request creates the signing key in the data volume (`/data/licence-ed25519.pem`), unless `STUDIO_LICENCE_PRIVATE_KEY` provides one. **Back it up.** Every build pins its public key, so losing it means every local install must reinstall before paid renders work again.
2. **Build the download.** Once the server is up, run this from the repository:

   ```
   node scripts/pack-app.mjs dist --url https://<your domain>
   ```

   It writes `dist/video-studio-app-<version>.tgz` (about the size of `public/`, some 200 MB) and `dist/app.json` (the SHA-256). The build pins the licence public key it fetched from `--url`.
3. **Publish it.** `docker-compose.yml` mounts `./dist` at `/dist` (`STUDIO_APP_DIST`). `curl https://<domain>/download/app.json` should show the manifest.
4. **Takeframe (optional).** If you host Takeframe, customers run `npx -y video-studio takeframe https://<takeframe domain>`. After that, the `open_recorder` tool opens it.

> Status: the download route, the checksum refusal, init, connect and the licence flow were tested against a local server. `pack-app` has **not** built a full archive yet, and a fresh `init` with `npm ci` has not been run on a clean machine.

## Operating

- **Data.** Everything lives in the `studio-data` volume: the SQLite database, the renders and the render bundle. Back it up.
- **Operator keys** have no trial and no billing:

  ```
  docker compose exec studio node bin/studio.ts keys create <name> [--limit N]
  ```

- **Recorded voiceovers** (`voice.recording`) need the macOS speech recogniser (`native/studio-asr`). On this Linux container the API refuses them with `recording_unavailable`. Synthetic voices work.
- **Sign-up limit.** Each IP address gets at most `STUDIO_SIGNUPS_PER_IP_PER_HOUR` sign-ups per hour (default 5), with one account per email. There is no email verification yet, so an API key cannot be recovered by email. A user who loses their key needs you to issue a new one.
