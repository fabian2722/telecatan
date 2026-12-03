# Telecatan Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **PII Isolation**: Email addresses and storage quotas live strictly inside `/users/{userId}` and are readable/writable only by `request.auth.uid == userId`.
2. **Unique Usernames**: `/usernames/{username}` enforces `uid == request.auth.uid` on create/delete and forbids listing.
3. **Chat Membership**: A chat cannot be read, listed, or updated unless `request.auth.uid` is present in `participantIds` (bounded 1..2 items).
4. **Message Master Gate**: Messages under `/chats/{chatId}/messages/{messageId}` require `senderId == request.auth.uid` on create, valid parent chat existence + membership via `get()`, and strict `participantIds` equality with parent chat.
5. **Tiered Message Updates**: Only the recipient (`senderId != request.auth.uid`) may mark `isRead`/`readAt`; only the sender may edit `text`/`editedAt`.
6. **File Ownership**: CloudFile records under `/files/{fileId}` require `ownerId == request.auth.uid` and valid membership in the target `chatId`.
7. **Temporal & Volumetric Integrity**: All `createdAt`/`updatedAt` fields must equal `request.time`; all IDs match `^[a-zA-Z0-9_\-]+$`; all strings and arrays enforce strict `.size()` bounds.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read on `/users/u1` -> `PERMISSION_DENIED`
2. Cross-user PII read on `/users/u2` as `u1` -> `PERMISSION_DENIED`
3. Self-escalation shadow field `isAdmin: true` on `/users_public/u1` -> `PERMISSION_DENIED`
4. Spoofed `senderId: "u2"` when creating message as `u1` -> `PERMISSION_DENIED`
5. Orphaned message creation on nonexistent chat `/chats/fake_chat/messages/m1` -> `PERMISSION_DENIED`
6. Forged server timestamp (`createdAt: "2020-01-01"`) on message create -> `PERMISSION_DENIED`
7. Oversized ID injection (200-char `messageId`) -> `PERMISSION_DENIED`
8. Sender modifying `isRead` on own message or changing `fileUrl` on update -> `PERMISSION_DENIED`
9. Non-participant reading `/chats/dm_u2_u3` -> `PERMISSION_DENIED`
10. Blanket list query on `/files` without `participantIds` filter -> `PERMISSION_DENIED`
11. Unbounded `participantIds` array (3+ elements) on `/chats/{chatId}` -> `PERMISSION_DENIED`
12. Hijacking existing `@username` in `/usernames/{username}` owned by another UID -> `PERMISSION_DENIED`
