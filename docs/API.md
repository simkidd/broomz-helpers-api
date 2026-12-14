# API reference

_Generated from the OpenAPI document (`npm run docs:api`). Interactive version: `/docs`._

Base URL: `/api/v1`. 🌐 = public, 🔒 = needs `Authorization: Bearer <accessToken>` (role rules are in the README).

Conventions: amounts are integer **kobo**; errors are `{ statusCode, error, message, details?, path, timestamp, requestId }`; lists are `{ data, meta: { page, limit, total, totalPages, hasNext, hasPrev } }` with `?page=&limit=&search=&sortBy=&sortOrder=`.

## Audit Logs

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/audit-logs` | 🔒 | List audit log entries (Admin+) |

## Auth

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | 🌐 | Sign in (staff, admins and customers). Returns access + refresh tokens. |
| `POST` | `/api/v1/auth/register` | 🌐 | Create an optional customer account (guest bookings need no account) |
| `POST` | `/api/v1/auth/refresh` | 🌐 | Exchange a refresh token for a new pair (rotation; reuse revokes the session) |
| `POST` | `/api/v1/auth/logout` | 🌐 | End the session that owns the supplied refresh token |
| `POST` | `/api/v1/auth/forgot-password` | 🌐 | Email a password reset link (same response whether or not the account exists) |
| `POST` | `/api/v1/auth/reset-password` | 🌐 | Set a new password using a reset token |
| `POST` | `/api/v1/auth/change-password` | 🔒 | Change the current password |
| `GET` | `/api/v1/auth/me` | 🔒 | Current account |

## Availability

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/availability/slots` | 🌐 | Bookable time slots for a service on a date — computed on the server from hours, blocks and existing bookings |
| `GET` | `/api/v1/availability/days` | 🌐 | Which days in a month still have free slots (for the calendar picker) |
| `GET` | `/api/v1/admin/availability/business` | 🔒 | Business-wide weekly operating hours |
| `PUT` | `/api/v1/admin/availability/business` | 🔒 | Replace business-wide weekly operating hours |
| `GET` | `/api/v1/admin/availability/services/{serviceId}` | 🔒 |  |
| `PUT` | `/api/v1/admin/availability/services/{serviceId}` | 🔒 | Service-specific hours (override business hours). Empty list = inherit business hours. |
| `GET` | `/api/v1/admin/availability/blocked-dates` | 🔒 |  |
| `POST` | `/api/v1/admin/availability/blocked-dates` | 🔒 | Block a date/time range (holiday, maintenance, staff leave) |
| `DELETE` | `/api/v1/admin/availability/blocked-dates/{id}` | 🔒 |  |

## Bookings (admin)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/bookings` | 🔒 | List bookings (search, filter by status/service/date/staff, sort, paginate). Field staff see only their own. |
| `GET` | `/api/v1/admin/bookings/{id}` | 🔒 | Booking detail: history, notes, assignments, payments |
| `GET` | `/api/v1/admin/bookings/{id}/history` | 🔒 |  |
| `POST` | `/api/v1/admin/bookings/{id}/status` | 🔒 | Move to UNDER_REVIEW, AWAITING_QUOTE, IN_PROGRESS or COMPLETED |
| `POST` | `/api/v1/admin/bookings/{id}/approve` | 🔒 | Approve; set quotation / deposit; customer is sent a payment request (or confirmed if no payment needed) |
| `POST` | `/api/v1/admin/bookings/{id}/reject` | 🔒 |  |
| `POST` | `/api/v1/admin/bookings/{id}/cancel` | 🔒 |  |
| `POST` | `/api/v1/admin/bookings/{id}/reschedule` | 🔒 |  |
| `POST` | `/api/v1/admin/bookings/{id}/assign` | 🔒 |  |
| `POST` | `/api/v1/admin/bookings/{id}/unassign/{assignmentId}` | 🔒 |  |
| `POST` | `/api/v1/admin/bookings/{id}/notes` | 🔒 | Add an internal note (never shown to customers) |

## Bookings (customer)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/bookings` | 🌐 | Submit a booking request (guest or signed-in customer). Returns the booking reference. |
| `POST` | `/api/v1/bookings/lookup` | 🌐 | Look up a booking with its reference + the phone/email used (guest tracking) |
| `POST` | `/api/v1/bookings/cancel` | 🌐 | Cancel a booking (reference + contact). Refunds are handled by the business. |
| `POST` | `/api/v1/bookings/reschedule` | 🌐 | Move a booking to another available slot (reference + contact) |
| `GET` | `/api/v1/bookings/my` | 🔒 | Booking history of the signed-in customer |
| `GET` | `/api/v1/bookings/my/{reference}` | 🔒 |  |
| `POST` | `/api/v1/bookings/claim` | 🔒 | Add an earlier guest booking to your account (reference + contact used on the booking) |

## Customers

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/customers` | 🔒 | Customers (guests and registered) with booking counts |
| `GET` | `/api/v1/admin/customers/{id}` | 🔒 |  |
| `PATCH` | `/api/v1/admin/customers/{id}` | 🔒 |  |

## Dashboard

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/dashboard/stats` | 🔒 | Booking counts, revenue from verified payments, today/upcoming workload, recent bookings |

## Enquiries

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/enquiries` | 🌐 | Contact form / service enquiry (public) |
| `GET` | `/api/v1/admin/enquiries` | 🔒 |  |
| `GET` | `/api/v1/admin/enquiries/{id}` | 🔒 |  |
| `PATCH` | `/api/v1/admin/enquiries/{id}` | 🔒 |  |

## Health

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/health` | 🌐 | Liveness + database check, and which integrations are configured (no secrets exposed) |

## Notifications

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/notifications` | 🔒 | Notification log (SENT / FAILED / SKIPPED when a provider is not configured) |
| `POST` | `/api/v1/admin/notifications/{id}/retry` | 🔒 | Retry a failed or skipped notification |

## Payments

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/payments/initialize` | 🌐 | Start a Paystack checkout for a booking. Amount is computed server-side from the approved quotation. |
| `GET` | `/api/v1/payments/verify/{reference}` | 🌐 | Verify a payment with Paystack (server-to-server) and return the verified result. Call this after the Paystack redirect. |

## Payments (admin)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/payments` | 🔒 | Transactions with status, booking and balances |
| `GET` | `/api/v1/admin/payments/provider-status` | 🔒 | Is Paystack configured, and in test or live mode? |
| `GET` | `/api/v1/admin/payments/{id}` | 🔒 |  |
| `POST` | `/api/v1/admin/payments/{id}/refunds` | 🔒 | Initiate a (partial) refund through Paystack and track it |

## Paystack

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/paystack/webhook` | 🌐 | Paystack webhook (signature-verified, idempotent). Configure this URL in the Paystack dashboard. |

## Products

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/products` | 🌐 | Active cleaning products (public) |
| `GET` | `/api/v1/products/{slug}` | 🌐 | One active product by slug (public) |
| `GET` | `/api/v1/admin/products` | 🔒 |  |
| `POST` | `/api/v1/admin/products` | 🔒 |  |
| `GET` | `/api/v1/admin/products/{id}` | 🔒 |  |
| `PATCH` | `/api/v1/admin/products/{id}` | 🔒 |  |
| `DELETE` | `/api/v1/admin/products/{id}` | 🔒 |  |
| `POST` | `/api/v1/admin/products/{id}/images` | 🔒 | Attach an uploaded image URL (see POST /admin/uploads/images) |
| `DELETE` | `/api/v1/admin/products/{id}/images/{imageId}` | 🔒 |  |

## Roles

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/roles` | 🔒 | List back-office roles |

## Scheduling

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/scheduling/calendar` | 🔒 | Bookings by day / week / month plus working hours and blocked dates (staff see only their own) |
| `GET` | `/api/v1/admin/scheduling/bookings/{bookingId}/available-staff` | 🔒 | Which staff can take this booking (working hours + no conflicting assignment) |

## Service Categories

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/service-categories` | 🌐 | Active service categories (public) |
| `GET` | `/api/v1/service-categories/{slug}` | 🌐 | One active category by slug (public) |
| `GET` | `/api/v1/admin/service-categories` | 🔒 |  |
| `POST` | `/api/v1/admin/service-categories` | 🔒 |  |
| `PATCH` | `/api/v1/admin/service-categories/{id}` | 🔒 |  |
| `DELETE` | `/api/v1/admin/service-categories/{id}` | 🔒 |  |

## Services

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/services` | 🌐 | Active services (public). Filter by ?category=<slug>. Includes bookingFields for rendering the booking form. |
| `GET` | `/api/v1/services/{slug}` | 🌐 | One active service by slug (public) |
| `GET` | `/api/v1/admin/services` | 🔒 | All services including inactive |
| `POST` | `/api/v1/admin/services` | 🔒 | Create a service (Admin+). Prices are never preset — configure them here. |
| `GET` | `/api/v1/admin/services/{id}` | 🔒 |  |
| `PATCH` | `/api/v1/admin/services/{id}` | 🔒 | Update description, pricing, deposit, scheduling or booking requirements; set isActive to activate/deactivate |
| `DELETE` | `/api/v1/admin/services/{id}` | 🔒 |  |

## Settings

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/settings/public` | 🌐 | Public business information (contact details, timezone, booking limits) |
| `GET` | `/api/v1/admin/settings` | 🔒 | Full business settings |
| `PATCH` | `/api/v1/admin/settings` | 🔒 | Update business settings (Admin+) |

## Staff

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/staff` | 🔒 |  |
| `POST` | `/api/v1/admin/staff` | 🔒 | Create a staff account + profile (Admin+) |
| `GET` | `/api/v1/admin/staff/{id}` | 🔒 |  |
| `PATCH` | `/api/v1/admin/staff/{id}` | 🔒 |  |
| `GET` | `/api/v1/admin/staff/{id}/schedule` | 🔒 | Active assignments for a staff member (optional ?from=&to= YYYY-MM-DD) |
| `GET` | `/api/v1/admin/staff/{id}/availability` | 🔒 | Working days/hours and blocked dates |
| `PUT` | `/api/v1/admin/staff/{id}/availability` | 🔒 | Replace weekly working days/hours. Empty list = follows business hours. |
| `POST` | `/api/v1/admin/staff/{id}/blocked-dates` | 🔒 | Block a day/time (leave, training) |

## Uploads

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/admin/uploads/images` | 🔒 | Upload an image (JPEG/PNG/WebP/AVIF, ≤ 5 MB) to S3-compatible storage; returns its public URL |

## Users

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/users` | 🔒 | List back-office users |
| `POST` | `/api/v1/admin/users` | 🔒 | Create a back-office user |
| `GET` | `/api/v1/admin/users/{id}` | 🔒 | Get a user |
| `PATCH` | `/api/v1/admin/users/{id}` | 🔒 | Update a user; set isActive to activate/deactivate |
| `POST` | `/api/v1/admin/users/{id}/reset-password` | 🔒 | Set a new password for a user and revoke their sessions |

