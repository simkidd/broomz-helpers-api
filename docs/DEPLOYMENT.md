# Deployment

The API is a stateless Node 22 process; PostgreSQL holds all state. Any host that runs Node works (Render, Railway, Fly.io, a VPS with pm2/systemd).

## Build & run
```bash
npm ci
npm run build              # prisma generate + nest build
npm run db:deploy          # apply migrations (run on each release, before starting the new version)
npm run start:prod         # node dist/main.js  (listens on $PORT, 0.0.0.0)
```
Run `npm run db:seed` once to create roles, catalogue and the first Super Admin (set `SEED_SUPER_ADMIN_*` temporarily), then remove those variables and **change the password**.

## Environment (production)
Required: `NODE_ENV=production`, `DATABASE_URL` (Neon pooled), `DIRECT_URL`, `FRONTEND_URL` (exact frontend origin, `https://…`), `JWT_ACCESS_SECRET` (≥32 random chars — the app refuses to start with the example value).
Then, as you enable each feature: `PAYSTACK_SECRET_KEY` (+ webhook URL), `RESEND_API_KEY` + `EMAIL_FROM`, `S3_*`, `WHATSAPP_*`. See `.env.example`.

## Render example
* Build command: `npm ci && npm run build` · Start command: `npm run db:deploy && npm run start:prod`
* Health check path: `/api/v1/health`
* Set the Paystack webhook to `https://<service>.onrender.com/api/v1/paystack/webhook`.

## Notes
* **Proxy / client IPs:** the app trusts one proxy hop (`trust proxy = 1`) so rate limiting sees real client IPs behind a platform load balancer. If you put another proxy/CDN in front, adjust it in `main.ts`.
* **CORS:** only origins in `FRONTEND_URL` (comma-separated for several) may call the API from a browser.
* **Reminders** run in-process every 10 minutes and are claimed with a conditional update, so several instances never send duplicates. If your host sleeps idle instances (free tiers), reminders only fire while awake — use an always-on instance for production.
* **Webhooks** need a publicly reachable HTTPS URL; for local testing use a tunnel (e.g. `ngrok http 3000`).
* **Backups:** enable Neon point-in-time restore. Payments and audit logs are the records you cannot recreate.
* **Secrets:** never commit `.env`; rotate `JWT_ACCESS_SECRET` to sign everyone out.

## Release checklist
- [ ] `FRONTEND_URL` is the real origin; CORS works from the site
- [ ] Super Admin password changed; seed variables removed
- [ ] Settings reviewed: weekly hours, buffers, notice period, contact email/address (only if confirmed)
- [ ] Prices/deposit rules configured per service (none are seeded)
- [ ] Paystack **live** key + live webhook URL; one real low-value payment tested end-to-end
- [ ] Resend domain verified; test booking email received
- [ ] `GET /api/v1/health` shows the integrations you expect
