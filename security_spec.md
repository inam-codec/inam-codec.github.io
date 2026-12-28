# Security Specification — Xotific Billing

## 1. Data Invariants
1. Every document lives strictly under `/users/{userId}` where `userId == request.auth.uid` and `request.auth.token.email_verified == true`.
2. Every subcollection document (`profile`, `settings`, `pnlPeriods`, `customers`, `suppliers`, `items`, `sales`, `purchases`) carries an immutable `ownerId` strictly equal to `userId` and `request.auth.uid`.
3. Parent account `/users/{userId}` must exist before creating/updating subcollection records (Master Gate).
4. All document IDs match `^[a-zA-Z0-9_\-]+$` and are `<= 128` characters.
5. All string fields enforce explicit `.size()` upper bounds, and GSTIN/PIN/date fields enforce exact regex patterns synchronized with `firebase-blueprint.json`.
6. Array fields (`items` on bills bounded to `<= 100`, `list` on payments bounded to `<= 50`) enforce length bounds and element type checks on index `0`.
7. Timestamps (`createdAt`, `updatedAt`) strictly enforce `== request.time` on write, and `createdAt` is immutable on update.
8. Every `allow list` rule enforces `resource.data.ownerId == request.auth.uid` so un-scoped queries are rejected server-side.
9. Unauthenticated users, unverified emails, and other signed-in Google users have zero read/write access to any user's billing data or PII.

## 2. The "Dirty Dozen" Attack Payloads (All Expected: `PERMISSION_DENIED`)
1. **Cross-tenant read**: User B attempts `get /users/userA/sales/s123`.
2. **Cross-tenant list**: User B attempts `list /users/userA/customers` without owning `userA`.
3. **Identity spoofing on create**: User A creates `/users/userA/sales/s1` with `ownerId: "userB"`.
4. **Unverified email write**: User A with `email_verified: false` creates `/users/userA/profile/business`.
5. **Shadow/ghost field injection**: User A creates `/users/userA/customers/c1` with extra field `isAdmin: true`.
6. **Immutable `ownerId` hijack on update**: User A updates `/users/userA/sales/s1` changing `ownerId` to `"userB"`.
7. **Immutable `createdAt` tampering**: User A updates `/users/userA/sales/s1` changing `createdAt`.
8. **Fake client timestamp**: User A creates `/users/userA/settings/bank` with `updatedAt` set to a client-forged past date.
9. **ID poisoning attack**: User A attempts to create `/users/userA/customers/` with a 200-char ID or invalid characters `c1$bad`.
10. **Value poisoning / invalid GSTIN**: User A writes `/users/userA/profile/business` with `gstin: "INVALID123"`.
11. **Array overflow attack**: User A writes `/users/userA/settings/payments` with 51 payment methods.
12. **Oversized string / Denial of Wallet**: User A creates `/users/userA/customers/c2` with `name` of 500 characters or `note` of 5000 characters.
