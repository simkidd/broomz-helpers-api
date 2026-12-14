# WhatsApp setup

WhatsApp is **optional**. It sits behind a `WhatsAppProvider` interface (`src/whatsapp/whatsapp.provider.ts`): `send(message) → SENT | FAILED | SKIPPED`.

* `WHATSAPP_PROVIDER=none` (default) → every WhatsApp notification is stored with status **`SKIPPED`** and the reason. Nothing is ever recorded as sent unless the provider accepted it.
* `WHATSAPP_PROVIDER=meta` → WhatsApp Business **Cloud API** (Meta).

Messages sent: booking received, booking confirmed, payment request, payment confirmation, service reminder. (Email also covers approval, rejection, rescheduling and completion.) See `GET /admin/notifications` for the delivery log and `POST /admin/notifications/:id/retry` to re-send failed/skipped ones after fixing configuration.

## Enabling the Meta Cloud API
1. Create a Meta Business account and a WhatsApp Business app; add a phone number **that is not already registered on a personal WhatsApp** — the business must confirm which of its numbers are WhatsApp-enabled.
2. Create a permanent **System User** access token with `whatsapp_business_messaging`.
3. Set `WHATSAPP_PROVIDER=meta`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` (and optionally `WHATSAPP_API_VERSION`).
4. **Business-initiated messages need approved templates.** Create templates named after the notification type — `booking_received`, `booking_confirmed`, `payment_request`, `payment_confirmation`, `booking_reminder` — each with body variables `{{1}}…{{5}}` = customer name, booking reference, service, scheduled time, amount. Set `WHATSAPP_USE_TEMPLATES=true` and `WHATSAPP_TEMPLATE_LANGUAGE`.
   Without templates the API only delivers free-text inside the 24-hour customer-service window, so most outbound messages will be `FAILED` (visible in the log).
5. Once the number is confirmed WhatsApp-enabled, record it with `PATCH /admin/settings { "whatsappNumber": "+234…" }` so the website's click-to-chat button can use it. The frontend must not show a WhatsApp number until this is set.

## Adding another provider (Twilio, a BSP, …)
Implement `WhatsAppProvider`, add a branch in `whatsapp.module.ts`'s factory, and a value for `WHATSAPP_PROVIDER` in `env.validation.ts`.
