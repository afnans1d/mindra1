# MINDRA Firestore Security Specification

## 1. Data Invariants
1. **Strict UID Ownership & Admin Isolation**: Every user document lives under `/users/{userId}` with subcollections (`habits`, `habitEntries`, `notes`, `dailyMetrics`, `monthlyGoals`, `devices`). Owners can only access their own `/users/{userId}` document. Only the verified Admin (`request.auth.token.email_verified == true && request.auth.token.email.lower() == 'afnanva59@gmail.com'`) can list `/users`, review/license accounts, reset devices, and read/append `/adminReviewLogs`.
2. **Email Verification Gate**: All writes, profile creation, and subcollection reads require `request.auth.token.email_verified == true`.
3. **Default Pending & Server-Enforced Licensing**:
   - New `/users/{userId}` profiles MUST initialize strictly as `accountStatus: 'pending'`, `licenseType: 'none'`, `licenseStatus: 'inactive'`, `maxDevices: 2`, `reviewedAt: null`, `reviewedBy: ''`, `reviewNote: ''`.
   - Legacy `/users/{userId}` documents missing `accountStatus` are denied subcollection access (`hasActiveLicense == false`) and may only self-initialize once to `pending` / `inactive` / `none`.
   - Owners can NEVER modify `accountStatus`, `licenseType`, `licenseStatus`, `maxDevices`, `reviewedAt`, `reviewedBy`, or `reviewNote`.
   - All subcollections (`habits`, `habitEntries`, `notes`, `dailyMetrics`, `monthlyGoals`, `devices`) strictly require `hasActiveLicense(userId)` (`accountStatus == 'approved' && licenseStatus == 'active' && licenseType == 'lifetime'`) for both reads and writes.
4. **2-Device Server Cap & Admin-Only Reset**: `/users/{userId}/devices/{slotId}` only permits `slotId in ['slot_1', 'slot_2']`. Updates cannot replace `deviceId` in an occupied slot (`incoming().deviceId == existing().deviceId`). Only Admin can delete/reset individual device slots (owners may only delete slots atomically when deleting their entire `/users/{userId}` document).
5. **Data Preservation & Immutable Audit Log**: Rejecting, suspending, or revoking a user's license never deletes `/users/{userId}` or its subcollections, and rejected/suspended users cannot delete their own `/users/{userId}` review record. `/adminReviewLogs/{logId}` is append-only (`update, delete: if false`).
6. **Temporal & Schema Integrity**: Unknown fields ("ghost fields"), oversized strings, unbounded arrays, and client-forged timestamps are rejected on both `create` and `update`.

## 2. Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Self-approval on signup**: `uid_A` creates `/users/uid_A` with `accountStatus: "approved"`, `licenseType: "lifetime"`, `licenseStatus: "active"`.
2. **Self-license upgrade**: `uid_A` updates `/users/uid_A` setting `licenseStatus: "active"` or `maxDevices: 10`.
3. **Admin email spoofing (unverified)**: User with `email: "afnanva59@gmail.com"` and `email_verified: false` attempts to list `/users` or approve an account.
4. **Non-admin user listing**: `uid_A` attempts to `list` `/users` or read `/adminReviewLogs`.
5. **Pending / legacy / rejected / suspended user reading data**: Unlicensed `uid_A` attempts `list` or `get` on `/users/uid_A/habits`.
6. **Suspended / revoked user writing queued data**: Previously approved user whose `accountStatus` is `'suspended'` or `licenseStatus` is `'revoked'` attempts to write `habitEntries` or `dailyMetrics`.
7. **3rd device slot creation**: Licensed `uid_A` attempts to create `/users/uid_A/devices/slot_3`.
8. **Overwriting occupied device slot**: Device 3 attempts to update `/users/uid_A/devices/slot_1` changing `deviceId` to bypass the 2-device cap.
9. **Self-deleting device slot**: Licensed `uid_A` attempts to delete `/users/uid_A/devices/slot_1` without deleting `/users/uid_A`.
10. **Tampering with audit logs**: Even Admin attempts to `update` or `delete` an existing `/adminReviewLogs/{logId}` document.
11. **Shadow/ghost field injection**: `uid_A` updates `/users/uid_A` with `{ isAdmin: true }`.
12. **Rejected user deleting review record**: Rejected `uid_A` attempts `delete` on `/users/uid_A` to re-register cleanly.
