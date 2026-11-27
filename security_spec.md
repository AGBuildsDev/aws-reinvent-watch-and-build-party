# Firestore Security Specification — AWS re:Invent 2026 Kwara Badge Studio

## 1. Data Invariants
1. **Strict Admin Read/List/Delete Isolation**: Only the verified event organizer (`request.auth.token.email == 'abdussomadgbadamosi@gmail.com' && request.auth.token.email_verified == true`) may `get`, `list`, or `delete` documents in `/badges/{badgeId}`. Attendees and unauthenticated visitors have zero read access to protect attendee names and portraits from scraping.
2. **Consent-Gated Write-Once Submissions**: Public attendees may `create` a document at `/badges/{badgeId}` only when `consentGiven == true`, `id == badgeId`, `attendeeName` is 1–34 chars, `photoDataUrl` is bounded (`<= 350000` bytes) and matches `data:image/` when `hasPhoto == true` (or `""` when `false`), `sourceAction` is in the fixed allowlist, and `createdAt == request.time`.
3. **Immutable Records**: Public `update` and `delete` are unconditionally denied (`allow update: if false;`), preventing tampering after submission.
4. **Zero Cost-Amplifying List Lookups**: `allow list` evaluates only token identity (`isAdmin()`) with zero `get()` or `exists()` document lookups.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. **Unauthenticated List Scrape**: Unauthenticated `list` on `/badges`.
2. **Non-Admin Signed-In Read**: Signed-in user with a different email calling `get` or `list` on `/badges`.
3. **Unverified Admin Email Spoof**: Token with `email == 'abdussomadgbadamosi@gmail.com'` and `email_verified: false`.
4. **Missing Consent**: `create` on `/badges/badge_001` with `consentGiven: false`.
5. **Shadow / Ghost Field Injection**: `create` with extra field `isAdmin: true` or `featured: true`.
6. **ID Poisoning**: `create` where `badgeId` contains invalid characters (`../hack`) or >128 chars, or `data.id != badgeId`.
7. **Oversized Name DoS**: `create` with `attendeeName` length 35 (>34 max).
8. **Empty Name**: `create` with `attendeeName: ""`.
9. **Oversized Photo / Denial of Wallet**: `create` with `photoDataUrl` > 350,000 chars.
10. **Non-Image Data URI Injection**: `create` with `hasPhoto: true` and `photoDataUrl: "javascript:alert(1)..."` or `"https://evil.com/x.png"`.
11. **Client Timestamp Forgery**: `create` with backdated/client timestamp instead of `request.time`.
12. **Unauthorized Public Update / Delete**: Attempting `update` or `delete` on an existing `/badges/{badgeId}` as a non-admin user.
