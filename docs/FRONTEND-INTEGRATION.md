# Notes for the Next.js frontend

* Base URL → `NEXT_PUBLIC_API_URL` = `https://<api-host>/api/v1`. CORS allows only `FRONTEND_URL`.
* **Auth:** `POST /auth/login` → `{ accessToken (15 min), refreshToken (30 d, rotating), expiresIn, user: { role } }`. Refresh with `POST /auth/refresh`; a refresh token works once — always store the new one. Prefer keeping the refresh token in an httpOnly cookie set by a Next route handler.
* **Admin vs customer:** `user.role` is `SUPER_ADMIN | ADMIN | OPERATIONS_MANAGER | STAFF | CUSTOMER`. Customers cannot call `/admin/*`.
* **Booking form:** `GET /services/:slug` → `bookingFields` (type, label, required, options) to render step 2; `GET /availability/days?serviceSlug=&month=YYYY-MM` for the date picker; `GET /availability/slots?serviceSlug=&date=` for slots (send the chosen slot's `start` as `scheduledStart`); `POST /bookings`. Validation errors arrive as `details.fields.<key>`.
* **Paying:** after approval the booking's `paymentOptions` list what can be paid. `POST /payments/initialize` → redirect to `authorizationUrl`. On return (`/booking/confirmation?booking=…&reference=…`) call `GET /payments/verify/:reference` and show **its** result.
* **Guest tracking:** `POST /bookings/lookup { reference, contact }`; cancel/reschedule via `POST /bookings/cancel|reschedule` with the same pair.
* **Password reset links** point to `${FRONTEND_URL}/account/reset-password?token=…` (customers) and `/admin/reset-password?token=…` (staff) — the frontend needs those two pages, calling `POST /auth/reset-password`.
* **Calendar:** `GET /admin/scheduling/calendar?view=day|week|month&date=YYYY-MM-DD` returns `events` ready for FullCalendar plus per-day `isOpen`/`windows`/`blocked` indicators.
* **Money** is kobo everywhere: divide by 100 to display.
* **WhatsApp button:** use `settings.whatsappNumber` from `GET /settings/public`; hide the button while it is `null`. `phones` are call numbers.
