# Flavor of Waffle — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Default Deny**: Any unmatched path in Firestore is strictly denied (`allow read, write: if false`).
2. **PII Isolation**: `/orders/{orderId}`, `/customers/{customerId}`, and `/payment_records/{paymentId}` contain customer PII or financial audit details and are NEVER readable or listable by unauthenticated or non-admin users.
3. **Non-PII Live Tracking Projection**: `/queue/{trackingId}` contains ONLY non-PII queue state (`orderId`, `queueNumber`, `queuePosition`, `ordersAhead`, `orderStatus`, `paymentStatus`, `estimatedWaitMinutes`, `grandTotal`, `itemCount`, `updatedAt`). `list` is strictly `isAdmin()`; `get` is permitted only with a valid high-entropy `trackingId` (`isValidId(trackingId)`).
4. **Admin Verification**: `isAdmin()` requires `request.auth != null && request.auth.token.email_verified == true` AND either the bootstrapped owner email (`yashshinge907@gmail.com`) or an existing `/admins/{uid}` document. Unverified emails are always denied.
5. **Anti-Update-Gap & Strict Schemas**: Every create/update validates via `isValid[Entity](incoming())`, enforcing required keys (`hasAll`), allowed keys (`hasOnly`), string `.size()` limits, numeric bounds, and bounded array sizes.
6. **Immutability & Terminal States**: `createdAt` and `id` cannot be altered on update; `payment_records` and `orders` enforce valid status enums.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Shadow Field Injection on Product**: Create/update `/products/pop-milk` with extra field `isAdmin: true`.
2. **Unverified Admin Email Spoof**: Request `/orders/FOW-1001` with `email: "yashshinge907@gmail.com"` and `email_verified: false`.
3. **PII Blanket Read on Orders**: Non-admin authenticated user attempts `get` on `/orders/FOW-1001`.
4. **PII List Scraping on Customers**: Non-admin user attempts `list` on `/customers`.
5. **Queue Scraping**: Unauthenticated user attempts `list` on `/queue`.
6. **Self-Assigned Admin Escalation**: Non-admin user attempts `create` on `/admins/{uid}` with `role: "owner"`.
7. **ID Poisoning**: Attempt to `create` `/products/` with a 500-character junk document ID containing spaces/slashes.
8. **Negative Price Tampering**: Admin/non-admin attempts to write `price: -500` on `/products/pop-milk`.
9. **Payment Record Forgery**: Customer attempts to create `/payment_records/pay-1` with `status: "Payment Verified"`.
10. **Oversized String DoW Attack**: Attempt to write a 20KB string into `description` on `/products/pop-milk`.
11. **Unbounded Array Attack on AddOn**: Attempt to write 20 elements into `appliesToCategories` on `/addons/addon-1`.
12. **Secret Settings Tampering**: Non-admin user attempts to update `/shop_settings/public` with a fake `upiId`.
