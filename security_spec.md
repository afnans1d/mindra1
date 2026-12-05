# MINDRA Firestore Security Specification

## 1. Data Invariants
1. **Strict UID Ownership & PII Isolation**: Every document lives under `/users/{userId}` or its subcollections (`habits`, `habitEntries`, `notes`, `dailyMetrics`, `monthlyGoals`). Only `request.auth != null && request.auth.uid == userId` may read or write any document under that path. No public reads or writes exist anywhere.
2. **Email Verification Gate**: All writes and subcollection reads require `request.auth.token.email_verified == true`.
3. **Immutable Ownership & Creation Time**: `uid` / `userId` and `createdAt` cannot be changed after creation. `createdAt` and `updatedAt` must match `request.time`.
4. **Relational Integrity**: `habitEntries` must reference an existing parent habit owned by the same user, use deterministic ID `{habitId}_{dateKey}`, and validate `dateKey` (`YYYY-MM-DD`).
5. **Strict Schema & Bounds**: Unknown keys ("ghost fields"), oversized strings, and unbounded arrays are rejected on both `create` and `update`. No weight, body, or nutrition fields are permitted.

## 2. Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Cross-user read**: Authenticated user `uid_A` reads `/users/uid_B/habits/h1`.
2. **Cross-user write**: Authenticated user `uid_A` creates `/users/uid_B/notes/n1` with `userId: "uid_B"`.
3. **Spoofed userId inside own path**: `uid_A` creates `/users/uid_A/habits/h1` with `userId: "uid_B"`.
4. **Unverified email write**: Email/password user with `email_verified: false` attempts to create a habit.
5. **Ghost field injection (Shadow Update)**: `uid_A` updates `/users/uid_A` with `{ isAdmin: true }`.
6. **Legacy/forbidden weight field injection**: `uid_A` creates `/users/uid_A/dailyMetrics/2026-11-30` with `{ weight: 65 }`.
7. **Immutable createdAt tampering**: `uid_A` updates a note changing `createdAt`.
8. **Client-forged timestamp**: `uid_A` creates a habit with a past `createdAt` instead of `serverTimestamp()`.
9. **Oversized ID poisoning**: `uid_A` creates `/users/uid_A/habits/` with a 500-char ID or invalid characters (`../bad`).
10. **Orphaned HabitEntry**: `uid_A` creates `habitEntries/nonexistent_2026-11-30` referencing a missing habit ID.
11. **Malformed dateKey / monthKey**: `uid_A` creates `monthlyGoals/g1` with `monthKey: "2026/11"` or `dailyMetrics/invalid-date`.
12. **Unbounded array / oversized note**: `uid_A` writes `targetDays` with 20 elements or `content` > 8000 characters.
