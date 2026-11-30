# Member B — Individual Engineering Documentation & Sprint Portfolio
**Student Name:** Member B  
**Student Roll:** [Insert Student Roll]  
**Role:** Real-Time Systems Architect, Communication & Notification Center Lead  
**Primary Ownership:**
- Campus Commons (Communities, Channels, Role-Based Access Policies)
- Core Messaging Engine (Shared Conversation Model, DMs, Group DMs, Message Persistence & Cursor Pagination)
- Real-Time Resilience Infrastructure (STOMP Heartbeats, Dead Socket Eviction, Reconnect Backoff State Machine, Gap Catch-up Sync, Message Idempotency Deduplication, Presence & Typing)
- Notification Center & Preferences (Persistent Inbox, Strategy-based Notify/Mute Policy, Transactional Outbox Worker with `SKIP LOCKED`)
- Frontend Real-Time Chat & Notification Center UI (Adhering to `DESIGN_GUIDELINES.md`)

---

## 1. Executive Summary of Owned Modules

I designed and implemented the **real-time communication backbone** of KUETcord. I built the unified conversation architecture serving channels, DMs, group DMs, and collaboration chats, alongside distributed system resilience techniques (heartbeats, reconnect sync, idempotency, presence, and transactional outbox).

```mermaid
flowchart LR
    B_CODE[Member B Scope] --> CHAT[Unified Conversation Engine]
    B_CODE --> RESIL[STOMP Resilience: Heartbeats & Sync]
    B_CODE --> NOTIF[Notification Center & Outbox Worker]
    B_CODE --> UI[Virtualized Chat & Notification UI]
```

---

## 2. Deep-Dive Feature Documentation

### 2.0 Campus Commons & Unified Conversation Engine (Phase 1 — implemented)

**Packages:** `com.kuetcord.commons` (communities, roles, moderation) and `com.kuetcord.messaging` (conversations, members, messages, access policy).

**Community RBAC (`MemberAuthority`, `CommunityAuthorityService`):**
- Permission bitmask in `community_roles.permissions`: `SEND_MESSAGES=1`, `MANAGE_CHANNELS=2`, `KICK_MEMBERS=4`, `MANAGE_MESSAGES=8`, `BAN_MEMBERS=16`, `MUTE_MEMBERS=32`, `MANAGE_ROLES=64`, `MANAGE_SERVER=128`.
- Effective authority = OR of the implicit default role and every assigned role; rank = highest `position`. The owner (`communities.owner_id`) holds every bit and can never be kicked or banned.
- Hierarchy: you can only edit/assign roles and kick/ban members ranked **strictly** below you, and you can only grant bits you already hold (no privilege escalation).
- Resolved authority is cached in Caffeine (`community_permissions`, 2 min TTL) and evicted on every role/membership mutation, keeping chat authorization off the database hot path.
- Endpoint gates use `@PreAuthorize("@communitySecurity.hasPermission(#id, 'KICK_MEMBERS')")`; unknown community IDs resolve to "no access" (403) so IDs cannot be probed.

**Unified conversations (ADR-004):** one `conversations` table for `CHANNEL`, `DIRECT`, `GROUP_DM`, `PLAYGROUND`, `STUDY_CIRCLE`. The message engine is shared; **access rules are not**:

| Type | Resolver | Rule |
|---|---|---|
| `DIRECT`, `GROUP_DM` | `ParticipantAccessResolver` | `conversation_members.active_status = 'ACTIVE'` (LEFT/REMOVED lose access instantly) |
| `CHANNEL` | `ChannelAccessResolver` | Non-banned community member; private channels also need channel membership or `MANAGE_CHANNELS` |
| `PLAYGROUND`, `STUDY_CIRCLE` | *(Member C plugs in a resolver bean)* | Denied until registered — `ConversationAccessPolicy` is fail-closed |

**Group DM RBAC (`@conversationSecurity`):**

| Action | `GROUP_OWNER` | `GROUP_ADMIN` | `GROUP_MEMBER` |
|---|---|---|---|
| Rename / `ADD_TO_GROUP` | ✅ | ✅ | ❌ |
| `REMOVE_FROM_GROUP` a member | ✅ | ✅ | ❌ |
| `REMOVE_FROM_GROUP` an admin | ✅ | ❌ | ❌ |
| Promote / demote admin | ✅ | ❌ | ❌ |
| Leave | ✅ (ownership passes to senior admin, else senior member) | ✅ | ✅ |

Group size is enforced at 3–25 participants; every participant must be an `ACTIVE`, email-verified student.

**Race-safe DM opening:** `V5` adds `conversations.direct_key = '<minUserId>:<maxUserId>'` with a partial unique index. `openDirect` runs `INSERT ... ON CONFLICT (direct_key) DO NOTHING`, so concurrent "open DM" clicks from both students wait on the index and converge on one conversation instead of failing or duplicating (verified by `DirectConversationConcurrencyIntegrationTest`, 8 threads).

**Migration `V5__align_messaging_notifications_and_outbox.sql`:**
- `conversations`: `direct_key` (+ partial unique index), `is_private`, community index; `conversation_members(user_id, active_status)` index.
- `notifications` rebuilt to the plan contract: `preview`, `target_type`, `target_id`, `source_event_id`, `read_at`, dedup `UNIQUE (recipient_id, source_event_id, type)`, inbox index `(recipient_id, read_at, id DESC)`.
- `outbox_events`: adds `next_attempt_at`, `last_error_code`, poll index `(status, next_attempt_at, id)` for the Phase 4 `SKIP LOCKED` worker (existing V1 columns untouched).
- Flyway `out-of-order: true` enabled because members own interleaved versions (A: V4, B: V5, C: V6 may merge in any order).

### 2.0b STOMP Engine, Security Interceptors & Idempotent Send (Phase 2 — implemented)

**Package:** `com.kuetcord.messaging.websocket` (+ `MessageService`, `MessageBroadcaster`, `MessageController`).

**Connection & heartbeats (`WebSocketConfig`, ADR-005):**
- `/ws` with SockJS fallback (native clients use `/ws/websocket`), origins from `ALLOWED_ORIGINS`.
- Simple broker on `/topic`, `/queue` advertising `heart-beat:10000,10000` from a private 2-thread `ws-heartbeat-` scheduler. A client that goes silent is closed by the broker after 3 missed intervals (≤ 30 s, Spring's multiplier).
- Slow-consumer eviction: 512 KB send buffer, 10 s send time limit, 64 KB max frame.
- Bulkheads: `ws-inbound-` 8/32/1000, `ws-outbound-` 8/32/2000, `fanout-worker-` 8/32/5000, `ws-heartbeat-` 2. The heartbeat scheduler is intentionally not a Spring bean, so future `@Scheduled` jobs cannot run on it.

**Interceptor chain (inbound channel, in order):**
1. `StompAuthChannelInterceptor`: `CONNECT` must carry `Authorization: Bearer <jwt>`, validated with Member A's `JwtTokenService`. The session principal is a `StompPrincipal` whose name is the **user ID**, so `/user/...` destinations and `SimpUserRegistry` are keyed by ID.
2. `StompDestinationGuard`: a fail-closed allowlist for `SUBSCRIBE` and `SEND` (conversation topics require `ConversationAccessPolicy`; direct `SEND` to `/topic/**` and raw `/queue/**` subscriptions are denied), plus a 5 frames/s token bucket per session (reusing Member A's lock-free `TokenBucket`).
3. `StompSecurityErrorHandler`: unwraps security failures into readable `ERROR` frames (`UNAUTHORIZED: ...` / `FORBIDDEN: ...`) and keeps every other error generic so nothing internal leaks.

**Send pipeline (Web-Queue-Worker):** `SEND /app/conversations/{id}/messages` → `MessageService.send`:
- Validates (non-blank, ≤ 2000 chars, key ≤ 64) and authorizes with `requireSend`. Channels also need `SEND_MESSAGES`.
- Persists with `INSERT ... ON CONFLICT (conversation_id, sender_id, idempotency_key) DO NOTHING`, then commits.
- Sends a `RECEIPT` to the sender only, then the `fanout-worker` pool broadcasts to `/topic/conversations/{id}`.
- A retry of a known key gets its RECEIPT again but is **not** re-broadcast.
- Rejections go privately to `/user/queue/errors` with the frame's `receipt` id, so the UI can flip exactly that bubble to FAILED.
- *Why not `try save / catch DataIntegrityViolationException` as first sketched?* On PostgreSQL a failed INSERT aborts the whole transaction, so the follow-up "find existing" query would fail. `ON CONFLICT DO NOTHING` never aborts.

**History & read state:**
- Keyset pagination: `WHERE conversation_id = ? AND id < :cursor ORDER BY id DESC LIMIT n+1` on `idx_messages_cursor`, returned oldest-first with `nextCursor` and `hasMore`.
- The read marker is a monotonic upsert (`GREATEST(old, new)`), so a stale tab can never resurrect unread badges.
- Unread counts for the whole conversation list come from a single `GROUP BY` query.

**Mentions:** `MentionParser` extracts `@username` tokens (identity alphabet `[A-Za-z0-9._-]`; emails are ignored; at most 20 per message). Only users who can read the conversation are stored in `message_mentions`. The sender is never stored as mentioning themselves.

### 2.1 Real-Time Resilience: Sync, Presence, Typing & Chat UI (Phase 3 — implemented)

**Dead-socket eviction (verified with a real silent socket):** `DeadSocketEvictionIntegrationTest` opens a raw WebSocket, negotiates heartbeats, then never sends another byte.
- The broker closes it after 3 missed intervals, and `WebSocketSessionListener` turns the user OFFLINE.
- The interval is configurable (`kuetcord.websocket.heartbeat-ms`). The test uses 1 s to observe eviction in about 3 s; production stays at 10 s, so eviction happens within ≤ 30 s.

**Gap catch-up `GET /api/v1/conversations/{id}/sync?afterMessageId=&limit=`:**
- Returns messages strictly newer than the client's last confirmed ID, oldest first (`idx_messages_sync`), 50 by default and 200 at most, with `hasMore`.
- The client loops until the gap is closed, without reloading history or losing its scroll position.

**Multi-tab presence (`PresenceService`, zero DB I/O):**
- State is `userId -> (sessionId -> idle?)`, kept in a `ConcurrentHashMap`. Every change runs inside `compute()`, which is atomic per user.
- It is a **set of sessions, not a counter**, so the duplicate `SessionDisconnectEvent` Spring can emit cannot push a user with another tab open to OFFLINE.
- Status: no sessions → OFFLINE; any active session → ONLINE; all sessions idle (hidden tabs report `SEND /app/presence {"status":"IDLE"}`) → IDLE.
- Only transitions are broadcast on `/topic/presence`, each with a timestamp. `GET /api/v1/users/presence?ids=` (max 200) serves the initial snapshot.

**Typing indicators (`TypingRegistry`, zero DB I/O):**
- Client side: keystroke pings are debounced to one per 3 s.
- Server side: a 2 s per-user throttle backstops modified clients, and entries are pruned after 10 s.
- Sending a message resets that user's throttle. Receivers clear a typist 4 s after their last ping, or immediately when their message lands.

**Frontend (`/messaging`, React 18 + TypeScript):**
- `lib/realtime/backoff.ts`: `min(30 s, 1 s·2^attempt) × (0.8 + 0.4·random)`.
- `lib/realtime/connectionMachine.ts`: a pure DISCONNECTED → CONNECTING → CONNECTED ⇄ RECONNECTING machine. `isResync()` marks re-connections.
- `lib/realtime/RealtimeClient.ts`: `@stomp/stompjs` with built-in reconnect **disabled** in favour of our backoff policy.
  - Subscriptions survive reconnects (re-attached automatically).
  - `publish(..., receipt)` resolves only on the server RECEIPT and times out after 10 s.
  - `UNAUTHORIZED` errors stop retrying (fatal).
- `lib/chat/messageStore.ts`: a pure reducer for SENDING → SENT → FAILED. Each message has a stable `clientKey` (its idempotency key), so live broadcasts, history pages and `/sync` can overlap without ever duplicating a bubble.
- `useConversationMessages`:
  - Loads history, the live topic and the private `/user/queue/errors`.
  - On reconnect it runs `/sync` and resends any still-SENDING messages with the **same** key (the server dedupes them).
  - Retry reuses the key too.
- `VirtualizedChatFeed` uses `react-virtuoso` with 200 px overscan. `firstItemIndex` keeps the scroll position when older pages are prepended, and the feed only auto-follows new messages when the reader is already at the bottom.
- Demo mode (no token) runs fully on fixtures: `?data=demo|worst|empty|one|huge`.

### 2.1b Resilience Summary
- **Client Idempotency Deduplication:** a PostgreSQL unique index on `(conversation_id, sender_id, idempotency_key)` plus `ON CONFLICT DO NOTHING` guarantees zero duplicates on retry, and the client always retries with the same key.

### 2.2 Notification Center, Notify/Mute Preferences & Outbox Worker (Phase 4 — implemented)

**No new migration:** `notification_preferences` (V2) and the `notifications` / outbox columns from V5 already had the shape this phase needs. The only shared-code touch is a new `PROCESSING` value in Member A's `OutboxStatus` enum (V5 had already documented that status).

**Pipeline (package `com.kuetcord.notifications`):**
```
MessageService.send ─┐ same TX as the message (only when the row is new, never on a retry)
C's emitters ────────┴─> outbox_events (PENDING)
                              │ OutboxWorker: private "outbox-worker-" scheduler, every 1 s
                              ▼
   claim: WITH picked AS (SELECT id ... FOR UPDATE SKIP LOCKED LIMIT 50)
          UPDATE ... SET status='PROCESSING', next_attempt_at = now()+30 s   (lease)
                              │ one REQUIRES_NEW transaction per event
                              ▼
   handler -> NotificationPolicy (Strategy) -> INSERT ... SELECT FROM unnest(...)
              ON CONFLICT (recipient, source_event_id, type) DO NOTHING RETURNING
                              │ afterCommit
                              ▼
                /user/queue/notifications (every open tab of each recipient)
```
- **Claim with a lease, not a long lock.** Rows stay locked only for the claim statement, so a slow event never blocks other workers. A worker that crashes leaves rows `PROCESSING`; when the lease expires they can be claimed again, and the dedup key absorbs any duplicate insert.
- **Per-event transactions:** one bad event can't roll back its batch. On failure: `retry_count + 1`, `last_error_code` (exception class), backoff `2^n` s (capped at 5 min), and `DEAD_LETTER` after 5 attempts.
- **Only claims what it can handle.** The claim filters `event_type = ANY(handled types)`, so CT Hub's e-mail events (`CT_APPROVAL_REQUESTED`, ...) are never taken from Member A's consumer.
- **One round trip per event:** all recipients go in a single `unnest` insert. `RETURNING` yields only new rows, so a replay never pushes twice. Recipients whose account was deleted are skipped instead of failing the foreign key.
- **Bulkhead:** the scheduler is not a Spring bean. A second `TaskScheduler` bean would change what `@Scheduled` resolves to (the broker already registers `messageBrokerTaskScheduler`), and sharing one would let a drain delay heartbeats. Tests disable the loop (`kuetcord.outbox.worker.enabled=false`) and call `OutboxProcessor` directly.

**Strategy pattern (`NotificationPolicy` + `NotificationPolicyStrategy`):**

| Mode | Strategy | Notifies on |
|---|---|---|
| `ALL_MESSAGES` | `AllMessagesStrategy` | every message from someone else |
| `MENTIONS_ONLY` | `MentionsOnlyStrategy` | `@mentions` of the recipient |
| `MUTED` (+ optional `muteUntil`) | `MutedStrategy` | nothing, mentions included |

- No saved preference: `DIRECT`, `GROUP_DM`, `PLAYGROUND` → all messages; `CHANNEL`, `STUDY_CIRCLE` → mentions only.
- A timed mute is judged at the **message's send time**, not at processing time. Messages sent while muted stay silent even if the worker only reaches them after the mute ended, and nothing suppressed is ever replayed on unmute. An expired mute falls back to the type default.
- The registry refuses to boot with a missing or duplicate strategy.

**Who is a candidate (`MessageCreatedHandler`):**
- DMs and group DMs: active participants.
- Channels: mentioned users, plus users who explicitly chose `ALL_MESSAGES`. A 2,000-member channel is never scanned per message.
- The sender is always excluded. Preferences for all candidates load in one query. Non-participant candidates are re-checked with `ConversationAccessPolicy`, because access may have been lost since sending. Soft-deleted messages notify nobody.

**Collaboration events (Member C):** `TASK_ASSIGNED` (self-assignment skipped), `MILESTONE_REACHED` and `STUDY_SESSION_SCHEDULED` use the `recipientIds` the emitters compute inside their own transactions. Targets are `PLAYGROUND` / `STUDY_CIRCLE`.

**REST:** inbox (keyset, newest first, `unreadOnly`), unread count, mark one read (idempotent; another user's ID → 404), mark all read, and per-conversation preference GET/PUT. See the central [README](./README.md#notification-center-member-b) for the contract.

---

### 2.3 Notification Center UI, Notify/Mute Menu, Group DMs & Load Test (Phase 5 — implemented)

**Notification bell (`components/notifications/NotificationBell.tsx`, in the AppShell header):**
- Radix Popover. Badge caps at `99+` and uses `tabular-nums`. Each entry shows an icon by type, a 2-line title (`[overflow-wrap:anywhere]`), a one-line preview and a relative time.
- Clicking an entry marks it read and opens its target: a conversation (`/messaging?c=<id>`), playground, study circle or CT Hub. "Mark all read" sits in the header; older pages load by keyset cursor.
- `lib/notifications/notificationStore.ts` is a pure reducer. Items are keyed by id, so a page, a live push and a reconnect reload can overlap without duplicates. A stale page never turns a read item back to unread. A push that lands while the first page is loading is kept and counted.
- `useNotifications`:
  - Loads the first page, then subscribes to `/user/queue/notifications`.
  - Shows a Sonner toast for each new push, except when that conversation is already open.
  - Reloads the first page after every reconnect, so pushes missed while offline still appear.
  - Read marks are optimistic and roll back with a toast if the server refuses them.

**Notify/Mute menu (`NotificationModeMenu`, chat header):**
- Options: All messages, Mentions only, Mute 1 h, Mute 8 h, Mute until changed.
- The trigger shows the live state ("Muted until 3:40 PM", amber bell-off). Muted conversations get a bell-off icon in the list. All saved choices load in one call (`GET /notifications/preferences`), not one per row.
- Changes are optimistic: the server answer replaces the guess, and a failure rolls back with a toast.
- `lib/notifications/preferences.ts` mirrors the server's defaults and expiry rule, so the UI never disagrees with what the worker will do.

**Group DMs:**
- `CreateGroupDialog`:
  - Name field (1–150 chars, live counter) and a debounced (250 ms) people search, backed by the new `GET /users/search`.
  - Multi-select with removable chips and a 24-person cap.
  - The submit button says exactly what is missing ("Pick 1 more person"). Server errors show inline.
- `GroupInfoDialog`: members sorted owner → admin → member, with role badges; owners and admins can rename. Both work in demo mode.

**Load test (`tests/load/k6_chat_pagination.js` + `.github/workflows/load-chat.yml`):**
- 50 VUs over 5,000 seeded messages and 300 notifications. The traffic mix:
  - 55%: three keyset history pages.
  - 15%: `/sync` from a random point.
  - 25%: inbox plus unread count.
  - 5%: the conversation list.
- Thresholds: p95 < 120 ms per operation (unread count < 60 ms), < 1% failures, 0 server errors, and keyset pages always contiguous.
- The workflow seeds data with SQL (sending is STOMP-only and rate-limited) and publishes the p95 table to the job summary.

**Network partition (Day 5):**
- `useConversationMessages.partition.test.ts`:
  1. Cuts the connection mid-conversation; the message typed offline stays `SENDING`.
  2. On reconnect, the client pages `/sync` twice to recover 3 missed messages.
  3. The pending message is resent once with its **original** idempotency key.
  4. Late duplicate broadcasts are absorbed.
- Server-side eviction stays covered by `DeadSocketEvictionIntegrationTest` (≤ 30 s).

### 2.4 Cross-Module Wiring, Demo Rehearsal & Smoke Test (Phase 6 — implemented)

**Cross-module wiring:**
- **Chats:** Member C put playground and study-circle chats on this engine in #21. `TeamChatAccessResolver` plugs into `ConversationAccessPolicy`, and team membership is mirrored into `conversation_members`. Messaging needed no change.
- **Events:** Member A's CT Hub events (`CtHubEventHandler`, #16) and Member C's task, milestone and study-session events all flow through the same `SKIP LOCKED` worker. Each is a handler bean (Open/Closed).
- **Notifications in team chats:** `MessageCreatedHandler` treats team-chat members as participants. Playground chats therefore notify on every message by default; study circles notify on mentions only.

**Demo rehearsal as a test (`JourneyDEAcceptanceIT`):** real HTTP and real STOMP sockets with real commits, covering presentation Journeys D and E:
1. Three students; Alice creates the group over REST; a message goes live to Bob and Carol, with RECEIPT after commit.
2. The worker notifies Carol live.
3. Carol mutes, and Bob's socket drops.
4. Alice sends two more messages, then retries one frame with the same key: 1 row, no second broadcast.
5. Bob reconnects and `/sync` returns exactly the two he missed, in order.
6. After the worker runs, Bob's new socket gets those two pushes and his inbox holds all three.
7. Carol gets no push and no new inbox row, but her unread count is 3: muting never hides unread messages.

**Smoke test (`tests/smoke/messaging_smoke.sh`):**
- Walks the messaging demo path over HTTP: health, sign in, `/ws` SockJS info, people search (no e-mails leaked), create group, history, `/sync`, list, presence, Notify/Mute (default, mute 1 h, list, invalid 400), inbox, unread count, mark all read.
- Runs in `load-chat.yml` right after k6 and is printed in the job summary.
- `deploy.yml` (from #13) already checks `/actuator/health` and Prometheus after every deploy to `main`.

**Design patterns & reliability report:** [DESIGN_PATTERNS_MEMBER_B.md](./DESIGN_PATTERNS_MEMBER_B.md) covers the Strategy pattern, the supporting patterns and the reliability table (heartbeats, idempotency, catch-up, crash recovery) with evidence for every row, plus the known limits.

### 2.5 Assignment Hub & Presentation Hub (Phase 7 — implemented)

**One model, two hubs (V17):**
- `coursework_items` holds both, with `work_type IN ('ASSIGNMENT','PRESENTATION')`; `coursework_history` is the audit trail.
- Columns follow the plan: `location_or_room`, optional `submission_link` / `submitted_list_link` (DB `CHECK ~* '^https?://'`), `target_department NOT NULL` (upper-case CHECK) + `target_year_term` (whitelist CHECK), `target_batch`, `status`, `submitted_by` / `verified_by` / `assigned_teacher_id`, `version`.
- Indexes:
  - `idx_coursework_type_target_due (work_type, target_department, target_year_term, due_at)`: the hub and calendar query, with the type prefix because every query filters by type.
  - `idx_coursework_type_course_due` (per-course lists).
  - Partial `idx_coursework_teacher (assigned_teacher_id, status)`.

**Backend (`com.kuetcord.coursework`):**
- **Same lifecycle and rules as CT Hub and Member C's Project Hub,** so the three hubs behave identically:
  - `CourseworkLifecycle` is the transition table (approve from UNVERIFIED/RESCHEDULED; reschedule, cancel and links from any live state; CANCELLED is final). An illegal move is a 409 whose message names the hub.
  - Every write carries `expectedVersion` (409 when stale). `AcademicActor` enforces the CR own-department rule: a CR may choose any department's course (e.g. EEE 1107) but only target their own department (403).
- **Filtering is always by the target batch,** with the course's Year-Term as a fallback only when the item has none, never by the course's department. A CSE 1-1 EEE 1107 assignment appears for CSE and not for EEE, and the card shows a `Cross-Dept` badge.
- **Notifications:**
  - Each change writes a `COURSEWORK_*` outbox event in the same transaction. The audience is course followers, the proposer and the assigned teacher, minus the actor; a CR rescheduling therefore notifies the teacher, as the plan requires.
  - `CourseworkEventHandler` registers with the existing `SKIP LOCKED` worker: one new handler bean, with no change to the worker (Open/Closed, as with #16 and #23).
  - Bell entries target `ASSIGNMENT` / `PRESENTATION` and open the right hub with `?focus=<id>`.
- **Calendar:** `CourseworkCalendarEventProvider` implements Member A's `CalendarEventProvider` SPI for `ASSIGNMENT` and `PRESENTATION`, in one query when both are requested, carrying `room`, both links and `hubPath`.

**Frontend:**
- `/assignments` and `/presentations` both render the shared `<CourseworkHubView workType=…/>`, with wording from `COURSEWORK_COPY` ("Submit Work" vs "Submit Slides", "Submission place" vs "Room").
- **My Batch** (e.g. `3-2 · CSE`) is on by default when the user has a Year-Term; **All Terms** opens department and Year-Term filters, with the department defaulting to the user's own. `?focus=` (calendar and bell links) opens and highlights the item.
- **Cards:** due time (`tabular-nums`) with "in 3 days", room, a `Cross-Dept` badge, and CTA pills with `target="_blank" rel="noopener noreferrer"`. Pills render only for `http(s)` links (`isSafeHttpUrl`), so a `javascript:` value can never become clickable even if one reached the data.
- **Actions** per role: Approve (assigned teacher or staff); Reschedule, Cancel and an **Edit Links modal** (Radix Dialog) for CRs of the target department, the teacher and staff.
- **Edit Links modal:** sends only the fields that changed, and blocks unsafe schemes before the round trip.
- **409 handling:** a stale version reloads the list with a Sonner toast.
- **Demo mode:** `createDemoCourseworkSource` enforces the same rules (403, 409, 400) on seed data, including a cross-department EEE 3110 lab report.

**Top-bar bell (§11.1.3):** already mounted in `<AppShell />` in Phase 5 (#20). Phase 7 only adds the two new targets to `notificationHref`.

## 3. Sprint-by-Sprint Development Log

| Sprint / Week | Dates | Key Completed Tasks | Commits / PRs |
|---|---|---|---|
| **Week 1** | Nov 10 – Nov 19 | ✅ `V5` schema alignment migration; Community/Conversation/Message JPA models; `ConversationAccessPolicy` (fail-closed, per-type resolvers); Community RBAC (bitmask + hierarchy + Caffeine cache); Community, DM & Group DM REST APIs; 20 new tests | PR #4 (merged) |
| **Week 2** | Nov 20 – Nov 23 | ✅ STOMP broker + SockJS, 10s/10s heartbeats, bulkhead pools, slow-consumer limits; JWT `CONNECT` interceptor; fail-closed SUBSCRIBE/SEND guard + 5 frames/s rate limit; idempotent send with RECEIPT-after-commit and async fan-out; `/user/queue/errors`; keyset history; monotonic read state + unread counts; `@mention` resolution; 16 new tests | PR #7 (merged) |
| **Week 3** | Nov 24 – Nov 30 | ✅ `/sync` gap catch-up; multi-tab presence (ONLINE/IDLE/OFFLINE) + snapshot API; throttled ephemeral typing; real-socket dead-socket chaos test; frontend `/messaging`: reconnect state machine + backoff/jitter, durable STOMP subscriptions, optimistic SENDING/SENT/FAILED with same-key retry, `/sync` on reconnect, virtualized feed, typing & presence UI, break-ui fixtures; 9 backend + 27 frontend tests | PR #11 (merged) |
| **Week 4** | Nov 27 – Dec 07 | ✅ Notification Center backend: `MESSAGE_CREATED` outbox event in the send transaction; lease-based `SKIP LOCKED` outbox worker on a private `outbox-worker-` scheduler with per-event transactions, exponential backoff and dead-lettering; Strategy-pattern Notify/Mute (`ALL_MESSAGES`/`MENTIONS_ONLY`/`MUTED` + `muteUntil`, judged at send time); single-statement `unnest` inbox insert with dedup; live push to `/user/queue/notifications` after commit; inbox + preference REST APIs; consumes Member C's task/milestone/study-session events; 16 new tests | PR #14 (merged) |
| **Week 5** | Nov 29 – Dec 14 | ✅ Notification bell (popover inbox, 99+ badge, optimistic mark-one/mark-all, live toasts, reconnect reload, deep links); Notify/Mute header menu (1 h / 8 h / until changed) + muted icons via one preferences call; New group dialog (debounced people search, chips, 3–25 rule) and group info (roles, rename); `GET /users/search`, `GET /notifications/preferences`; k6 chat + inbox load test (50 VUs) with a reproducible CI workflow; frontend network-partition test; 3 backend + 20 frontend tests | PR #20 (merged) |
| **Week 6** | Nov 29 – Dec 21 | ✅ Cross-module wiring verified (team chats via Member C's resolver #21, CT events via Member A's handler #16); Journeys D+E rehearsal automated over real sockets (`JourneyDEAcceptanceIT`); messaging smoke test in CI; design patterns & reliability report | PR #22 (merged) |
| **Week 7** (Phase 7) | Nov 30 – | ✅ Assignment Hub & Presentation Hub: V17 `coursework_items` + history (CHECKs, target-batch indexes); `/api/v1/coursework` with lifecycle table, `@Version` 409s, CR own-department rule, cross-department target filtering; `COURSEWORK_*` outbox → bell via `CourseworkEventHandler`; `CourseworkCalendarEventProvider` (ASSIGNMENT / PRESENTATION on `/calendar`); shared `CourseworkHubView` (My Batch default, All Terms, Cross-Dept, safe CTA pills, Edit Links modal, propose form, focus links, demo store); 13 backend + 8 frontend tests | `feature/assignment-and-presentation-hubs` (PR pending) |

---


## 4. UI Craft & Design Guidelines Implementation (From `skills-main`)

In accordance with [DESIGN_GUIDELINES.md](./DESIGN_GUIDELINES.md) and Emil Kowalski’s `skills-main` (Phase 3 chat UI):

| Before (typical) | After (KUETcord chat) | Why |
|---|---|---|
| Render every message | `react-virtuoso`, 200 px overscan; 5,000 msgs → < 60 DOM rows (tested) | 60 fps scrolling, low memory |
| Spinner until server answers | Optimistic `SENDING` (70 % opacity, `motion-safe:animate-pulse`) → `SENT` ✓ on RECEIPT → `FAILED` with inline **Retry** | Instant feedback; honest failure |
| `transition: all` | `transition-opacity duration-150 ease-out` on bubbles | Only GPU-cheap properties animate |
| `overflow-wrap: break-word` | `[overflow-wrap:anywhere]` + `min-w-0` on the bubble column | 2,000-char unbroken words and long URLs wrap (tested) |
| Avatar squeezed by long names | Avatars `shrink-0 rounded-full`; names `truncate` + `title` | Circles stay circles; full name on hover |
| Raw unread count | `99+` cap, `tabular-nums` badges, counters and timestamps | No layout jump or jitter as numbers change |
| "1 members" | `pluralize()` (Intl.PluralRules): "1 member", "3 members", "0 conversations" | Correct copy for every count (tested) |
| `alert()` on errors | Sonner toasts (sync failure, rejected send, expired session) | Consistent, non-blocking |
| Animate channel switching | Switching is instant (no animation); reduced-motion respected | 100+ times/day actions must not animate |
| Silent 2,001-char send | Composer blocks > 2,000 chars, shows `2,001 / 2,000` in `tabular-nums` | Mirrors backend limit before a round trip |
| Popover scales from the center | Bell popover and Notify/Mute menu grow from their trigger (`transform-origin: var(--radix-…-transform-origin)`), `scale(0.96)` → 1 in 150 ms ease-out; none under reduced motion | Feels attached to the control that opened it |
| Badge shows 1284 | Bell badge `99+`, `tabular-nums`, ring so it reads on any background (tested) | Stable width, no jitter |
| "Create" button that fails | Group dialog's button names what is missing ("Pick 2 more people", "Give the group a name") | No guessing, no wasted round trip |
| Mute state hidden in a menu | Header shows "Muted until 3:40 PM"; list shows a bell-off icon | Users can see why a chat is quiet |

`?data=worst` covers an 80-char emoji group title, "Aleksandra Wiśniewska-Kowalczyk", "Jo", 1,284 unread, a 2,000-char word and 300 emoji. `?data=huge` loads 5,000 messages.

---

## 5. Multi-Tier Software Testing Evidence

Only suites that exist and have been run are marked PASS; everything else is `PENDING` with its target phase.

| Testing Discipline | Test Suite | Target Class / Endpoint | Pass / Fail | Evidence Log |
|---|---|---|---|---|
| **Unit Testing** | `CommunityRoleTest` (5) | `MemberAuthority`, `CommunityPermission` | PASS | Bitmask decode, OR of roles, owner immunity, non-member denial, equal-rank + escalation blocked |
| **Unit Testing** | `ConversationAccessPolicyTest` (5) | `ConversationAccessPolicy` + resolvers | PASS | Non-member / REMOVED denied, unknown ID & unresolved type fail-closed, private channel rules, duplicate resolver rejected |
| **Integration / Security** | `CommunityControllerIntegrationTest` (4) | `/api/v1/communities/**` | PASS | Kick 403 w/o permission, owner immune, kicked user loses reads, ban blocks rejoin until unban, no privilege escalation, private channels hidden |
| **Integration / Security** | `ConversationControllerIntegrationTest` (5) | `/api/v1/conversations/**` | PASS | Group <3 → 400, outsider + removed member → 403 (IDOR), Group RBAC matrix, owner hand-over on leave, DM reuse 201→200 |
| **Concurrency Testing** | `DirectConversationConcurrencyIntegrationTest` (1) | `ConversationService.openDirect` | PASS | 8 racing threads → exactly 1 DIRECT conversation with 2 members |
| **Unit Testing** | `MessageServiceTest` (4) | `MessageService`, `MentionParser` | PASS | Known key returns original without insert; >2000 chars / blank / missing or oversize key rejected before DB; non-member 403; mention parsing (emails ignored, dedupe, cap 20) |
| **Security Unit** | `StompDestinationGuardTest` (3) | `StompDestinationGuard` | PASS | Non-member SUBSCRIBE denied; raw `/queue` snooping, direct `/topic` SEND, unauthenticated frames denied; 6th frame/s rejected, per-session buckets freed on DISCONNECT |
| **Protocol / WebSocket** | `WebSocketStompIntegrationTest` (5) | `/ws` real socket, random port | PASS | `heart-beat:10000,10000` negotiated; no/forged token never CONNECTED; RECEIPT after commit + live broadcast, forged `senderId` ignored, retry not re-broadcast; non-member SUBSCRIBE → `ERROR`; oversize SEND → `/user/queue/errors` with receipt id |
| **Concurrency Testing** | `MessageConcurrencyIntegrationTest` (1) | `MessageService` idempotency | PASS | 10 threads, same key → 1 row, 1 "created", same ID returned to all |
| **Integration (REST/DB)** | `MessageHistoryIntegrationTest` (3) | `/messages`, `/read-state`, `GET /conversations` | PASS | 75 msgs → 3 pages of ≤30, no gaps or duplicates; read marker monotonic; unread counts; outsider 403; mentions only for participants |
| **Resilience & Chaos** | `DeadSocketEvictionIntegrationTest` (1) | Real silent WebSocket, heartbeat 1 s | PASS | Server closed the zombie socket after ~3 missed intervals; presence ONLINE → OFFLINE |
| **Resilience / Recovery** | `SyncGapCatchupIntegrationTest` (2) | `GET /api/v1/conversations/{id}/sync` | PASS | 7 missed msgs recovered in order over 3 paged calls, 0 duplicates; outsider 403; missing cursor 400 |
| **Unit Testing** | `SimpUserRegistryPresenceTest` (3) | `PresenceService` | PASS | 2 tabs → close 1 stays ONLINE → close both OFFLINE; duplicate disconnect is idempotent; IDLE only when all tabs idle |
| **Unit Testing** | `TypingRegistryTest` (1) | `TypingRegistry` | PASS | 2 s per-user throttle, independent users, reset on send, stale pruning |
| **Protocol / WebSocket** | `WebSocketStompIntegrationTest` (+2) | `/topic/presence`, typing topic | PASS | Multi-tab presence over real sockets; typing reaches other members and is throttled |
| **Frontend Unit** | `backoff.test.ts` (4), `connectionMachine.test.ts` (4) | Reconnect policy | PASS | 1→2→4→…→30 s cap, ±20 % jitter bounds, 1,000-client herd spread; state transitions, attempt counting, resync flag |
| **Frontend Unit** | `RealtimeClient.test.ts` (4) | `RealtimeClient` | PASS | Bearer CONNECT, re-subscribe after reconnect, backoff timing, onReconnect only on re-connect, UNAUTHORIZED stops retries, publish resolves on RECEIPT |
| **Frontend Unit** | `messageStore.test.ts` (5) | Optimistic reducer | PASS | Optimistic ↔ broadcast reconciliation, live + /sync overlap dedupe, FAILED → retry → late success, prepend history |
| **Adversarial UI (`break-ui`)** | `VirtualizedChatFeed.test.tsx` (5), `MessagingPage.test.tsx` (5) | Chat feed & page | PASS | 2,000-char word wraps; `shrink-0` avatars; delivery states + Retry; 5,000 msgs → < 60 DOM rows; 99+ badge; pluralization; empty states; > 2,000 chars blocked |
| **Unit / Strategy** | `NotificationPolicyStrategyTest` (4) | `NotificationPolicy` + 3 strategies | PASS | Each mode; defaults per conversation type; timed mute judged at send time, `muteUntil` exclusive, expired → type default; registry fails fast on missing/duplicate strategy |
| **Concurrency / Outbox** | `OutboxSkipLockedIntegrationTest` (5) | `OutboxProcessor` on real row locks | PASS | 4 workers × 120 events → each claimed exactly once, 120 notifications, 0 duplicates; a row locked by another TX is skipped without waiting; expired lease re-claimed, live lease untouched; failing event backs off then `DEAD_LETTER` after 5 without blocking its batch; CT events never claimed |
| **Integration (REST/DB)** | `NotificationIsolationIntegrationTest` (5) | message → outbox → worker → inbox | PASS | Bob muted / Carol not → only Carol notified; unmute replays nothing; backlog after mute expiry stays silent; MENTIONS_ONLY → only `@mention` (type `MENTION`); sender never notified; keyset inbox pages, idempotent mark-read, other user's ID 404, read-all isolation; preference validation 400s, outsider 403 |
| **Protocol / WebSocket** | `WebSocketStompIntegrationTest` (+1) | `/user/queue/notifications` | PASS | Live push reaches the recipient only (not sender, not outsider); re-draining pushes nothing twice |
| **Unit Testing** | `MessageServiceTest` (+1) | Outbox payload | PASS | A retry never enqueues a second event; preview collapses whitespace and cuts at 140 chars without splitting an emoji |
| **Integration (REST/DB)** | `UserDirectoryIntegrationTest` (3) | `/users/search`, `/notifications/preferences` | PASS | Name / word / username prefix; unverified, suspended and self excluded; no e-mail leaked; `%_` literal; 1-char and 51-char 400; anonymous 401; only the caller's saved preferences, with effective mode |
| **Frontend Unit** | `notificationStore.test.ts` (6), `preferences.test.ts` (3) | Bell reducer, Notify/Mute helpers | PASS | No duplicates across pages/pushes; in-flight push kept and counted; read never resurrected; rollback; 99+; target links; defaults, expiry, mute durations, status text |
| **Adversarial UI (`break-ui`)** | `NotificationBell.test.tsx` (4), `CreateGroupDialog.test.tsx` (4), `MessagingPage.test.tsx` (+2) | Bell, group dialog, mute menu | PASS | 1,284 → 99+; emoji title clamps; 300-char preview truncates; mark-all/mark-one; empty state; validation copy; debounced search; chips; inline server error; mute 1 h → header + list icon; demo group created and opened |
| **Resilience / Partition** | `useConversationMessages.partition.test.ts` (1) | Client reconnect path | PASS | Offline send stays SENDING → paged `/sync` (2 calls) recovers 3 missed → same-key resend once → late duplicates absorbed |
| **Performance & Load** | `k6_chat_pagination.js` (50 VUs) | history, `/sync`, inbox, unread count | PASS | CI run 46183205358 (GitHub runner, 50 VUs, 5,000 msgs): p95 history 7.80 ms, older keyset pages 6.86 ms, `/sync` 8.83 ms, inbox 4.09 ms, unread count 2.63 ms; 9,611 requests (127/s), 0 failed, 0 5xx, 0 page gaps, 100% checks |
| **Acceptance (E2E)** | `JourneyDEAcceptanceIT` (1) | REST + STOMP, real commits | PASS | Live group chat; mute; network drop; retried frame = 1 row, no re-broadcast; `/sync` returns exactly the 2 missed; Bob 2 live pushes + 3 inbox rows; muted Carol 0 new pushes/rows but unread 3 |
| **Unit (Phase 7)** | `CourseworkLifecycleTest` (3), `CourseworkEventHandlerTest` (2) | Transition table, bell formatting | PASS | Every transition cell; CANCELLED final with hub-specific message; title / preview (course · room · reason), actor and duplicate recipients dropped, target = work type; payload without recipients retried |
| **Integration (Phase 7)** | `CourseworkControllerIntegrationTest` (7) | `/api/v1/coursework` + V17 | PASS | CR proposal audited, student 403; cross-dept CR 403 when targeting EEE, staff may; type separation and target-batch filters (EEE feed empty, bad Year-Term / type 400); lifecycle with stale 409s and final CANCELLED; links post / clear / `javascript:` 400 / other-dept CR 403; validation 400s; DB CHECKs reject `ftp://` and unknown `work_type` |
| **Acceptance (Phase 7)** | `CourseworkNotificationAndCalendarIT` (1) | outbox → worker → bell, calendar SPI | PASS | Teacher asked to approve both items; CR reschedule notifies teacher and follower, not the CR; CSE 1-1 calendar shows the EEE 1107 assignment and presentation with room, links and `hubPath`; type filter; EEE calendar shows neither |
| **Frontend (Phase 7)** | `CourseworkHub.test.tsx` (5), `demoCourseworkSource.test.ts` (2), `notificationStore.test.ts` (+2 links) | Both hubs, demo store | PASS | My Batch default, hubs never mix, Cross-Dept, pills `_blank` + `noopener noreferrer`; focus link opens history; Edit Links modal blocks `javascript:` then saves; CR proposal with locked department; teacher approves, student read-only; demo store 403 / 409 / 400 |
| **CI/CD Smoke Testing** | `messaging_smoke.sh` (in `load-chat.yml`); `deploy.yml` health | Packaged backend + PostgreSQL 16; deployed `/actuator/health` | PASS | CI run 46241506980: all 17 smoke checks passed (health, sign in, `/ws`, search without e-mails, group 201, history, `/sync`, list, presence, Notify/Mute incl. 400, inbox, unread, read-all) |

**Phase 1 local run (2026-11-19, JDK 21, PostgreSQL 16):** `mvn test` → `Tests run: 51, Failures: 0, Errors: 0` (20 Member B + 31 existing); `mvn verify` → failsafe `AuthFlowIntegrationIT` PASS, `BUILD SUCCESS`.

**Phase 2 local run (2026-11-21, JDK 21, PostgreSQL 16, rebased on develop incl. CT Hub + Contest Board):** `mvn verify` → surefire `Tests run: 104, Failures: 0, Errors: 0` (36 Member B), failsafe `Tests run: 2, Failures: 0`, `BUILD SUCCESS`.

**Phase 3 local run (2026-11-24, rebased on develop incl. Playgrounds #8, UI shell #9, Teacher approval #10):** `mvn verify` → surefire `Tests run: 156, Failures: 0, Errors: 0`, failsafe `Tests run: 2, Failures: 0`, `BUILD SUCCESS`. Frontend `npm run typecheck` clean, `npm run test` → `Tests 37 passed (37)`, `npm run build` ✓.

**Phase 4 local run (2026-11-27, rebased on develop incl. Study Circles #12, Docker/k6/CD #13):** `mvn verify` → surefire `Tests run: 208, Failures: 0, Errors: 0` (16 new Member B), failsafe `Tests run: 5, Failures: 0`, `BUILD SUCCESS`. No frontend changes in this phase.

**Phase 5 local run (2026-11-29, rebased on develop incl. #15–#18):** `mvn verify` → surefire `Tests run: 225, Failures: 0, Errors: 0` (3 new Member B), failsafe `Tests run: 13, Failures: 0`, `BUILD SUCCESS`. Frontend `npm run typecheck` clean, `npm run test` → `Tests 116 passed (116)` (20 new Member B), `npm run build` ✓.

**Phase 7 local run (2026-11-30, rebased on develop incl. #22, #23):** surefire `Tests run: 270, Failures: 0` (13 new Member B incl. 1 IT below). A first full run hit one failure in `RequestCoalescerUnitTest` (Member A, timing-sensitive, unrelated); it passed 3/3 when re-run alone and in the next full run. Failsafe 18/19: `CourseworkNotificationAndCalendarIT` and `JourneyDEAcceptanceIT` PASS; `CtHubQueryIndexIT` fails only on the long-lived local DB (planner statistics) and passes on CI's fresh DB. Frontend: typecheck clean, `Tests 143 passed (143)` (8 new Member B), `npm run build` ✓.

---

## 6. Architectural Decision Records (ADRs) Authored

- **ADR-004:** Adoption of Unified Conversation Entity across Channels, DMs, Playgrounds, and Study Circles.
  - *Context:* five chat surfaces need persistence, pagination, real-time delivery and notifications.
  - *Decision:* one `conversations`/`messages` model and one delivery pipeline; authorization delegated to a `ConversationAccessResolver` per type, selected by `ConversationAccessPolicy`.
  - *Consequences:* Member C adds chat to Playgrounds/Study Circles by registering a resolver bean, with no messaging changes (Open/Closed). Types without a resolver are denied (fail-closed), so a missing integration can never leak messages.
- **ADR-005:** Integration of STOMP Protocol Heartbeats with Background TaskScheduler for Dead-Socket Detection.
  - *Context:* closed laptop lids and campus Wi-Fi roaming drop TCP connections without a FIN. The server keeps "zombie" sockets, leaks threads and shows stale presence.
  - *Decision:* negotiate `heart-beat:10000,10000` and run broker heartbeats on a dedicated, non-bean 2-thread `ws-heartbeat-` scheduler. Spring's simple broker closes a session after 3 silent intervals.
  - *Consequences:* zombies are evicted within ≤ 30 s and the eviction raises `SessionDisconnectEvent` (Phase 3 presence hooks in here). Heartbeat threads can't be starved by chat fan-out or future `@Scheduled` jobs. Cost: one `\n` frame per 10 s per idle socket. The simple broker supports one instance only; scaling out would need a broker relay.
- **ADR-006:** Use of PostgreSQL `FOR UPDATE SKIP LOCKED` for Reliable Multi-Thread Outbox Polling.
  - *Context:* notifications must be created for every committed message or domain event, even across crashes, without Kafka/SQS ($0 budget). Several worker threads (or instances) must not process one event twice or block each other.
  - *Decision:* transactional outbox in PostgreSQL. Claim batches with `FOR UPDATE SKIP LOCKED` inside one `UPDATE` that leases the rows (`PROCESSING`, `next_attempt_at = now() + 30 s`), then process each event in its own transaction. Exactly-once *effects* come from the `uq_notification_dedup` key rather than from holding locks.
  - *Consequences:* delivery is at-least-once with idempotent inserts, so duplicates are impossible and losses need the DB itself to lose data. Notification latency is ≈ the 1 s poll interval. Poison events stop after 5 attempts as `DEAD_LETTER` with an error code for inspection. No lock is held while handlers run, so a slow handler can't stall the queue.

---

## 7. Personal Viva & Demo Script

1. **Step 1:** Log in as 3 student accounts across separate browser windows.
2. **Step 2:** Show real-time presence pills (`ONLINE`) on member avatars. Open 2 tabs for User 1; close 1 tab and demonstrate User 1 remains `ONLINE`.
3. **Step 3:** Create a Group DM with 3 members. Send a message $\rightarrow$ verify instant broadcast without page refresh.
4. **Step 4 (Resilience Demo):** Disable network in DevTools on Client B. Send 2 messages from Client A. Re-enable network on Client B $\rightarrow$ demonstrate `/sync` catch-up restoring missed messages seamlessly.
5. **Step 5 (Idempotency Demo):** Inspect database table to confirm client message retries produced exactly 1 database row.
6. **Step 6 (Notification Mute Demo):** Set Client C's conversation preference to `MUTED` from the bell-off menu in the chat header. Send a message $\rightarrow$ Client C's unread counter increments, but no notification toast or inbox entry is generated, while Client B's bell badge goes up.
7. **Step 7 (Evidence):** Show the CI job summary: k6 p95 table (50 VUs) and the messaging smoke test. Then show `JourneyDEAcceptanceIT`, which automates Steps 3–6 on every build.

