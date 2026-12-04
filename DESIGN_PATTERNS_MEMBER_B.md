# Design Patterns & Reliability Report: Member B's Modules

**Owner:** Member B (Real-Time Systems Architect). Modules: Campus Commons, the shared conversation engine, STOMP messaging, presence, and the Notification Center.

**Scope:** Week 6 Day 4 of the plan. Part A covers the Strategy pattern the course plan asks for (`NotificationPolicyStrategy`) and the patterns it depends on. Part B is the reliability report: heartbeats, idempotency and catch-up. Every claim names the class that implements it and the test that proves it.

---

# Part A — Design Patterns

## 1. Strategy Pattern: Notify/Mute policy

### Problem
Each recipient of each message needs one answer: notify or not. The answer depends on the user's per-conversation choice (all messages, mentions only, muted), on whether a timed mute has expired, on whether the message mentions them, and on the conversation type's default when they never chose anything.

Written inline, this becomes nested `if`s inside the outbox worker. That code can't be unit tested without a database, and every new mode edits the worker.

### Structure

```mermaid
classDiagram
    class NotificationPolicyStrategy {
        <<interface>>
        +mode() NotificationMode
        +shouldNotify(context) boolean
    }
    class AllMessagesStrategy
    class MentionsOnlyStrategy
    class MutedStrategy {
        +isMutedAt(preference, at)$ boolean
    }
    class NotificationPolicy {
        -EnumMap~NotificationMode, NotificationPolicyStrategy~ strategies
        +defaultMode(type)$ NotificationMode
        +effectiveMode(preference, type, at)$ NotificationMode
        +shouldNotify(preference, context) boolean
    }
    class NotificationContext {
        <<record>>
        conversationType
        mentioned
        occurredAt
    }
    NotificationPolicyStrategy <|.. AllMessagesStrategy
    NotificationPolicyStrategy <|.. MentionsOnlyStrategy
    NotificationPolicyStrategy <|.. MutedStrategy
    NotificationPolicy o-- NotificationPolicyStrategy
    MessageCreatedHandler --> NotificationPolicy
```

- **Context:** `notifications/policy/NotificationPolicy` receives every strategy bean from Spring and indexes them in an `EnumMap`. It **refuses to start** if a mode has no strategy or two strategies claim one.
- **Strategies:** one class per `NotificationMode`, each a single line of logic.
- **Client:** `notifications/outbox/MessageCreatedHandler` asks `policy.shouldNotify(preference, context)` for each candidate. It never looks at modes itself.

### How a decision flows
1. `effectiveMode(preference, type, occurredAt)` works out which mode applies:
   - no saved preference → the type default (DM / group / playground: all messages; channel / study circle: mentions only);
   - `MUTED` but `muteUntil <= occurredAt` → the type default;
   - otherwise → the saved mode.
2. The matching strategy decides from the context: always, only if mentioned, or never.

### Why it is the right pattern here
- Adding a mode means adding a class, for example a future `QuietHoursStrategy`. The worker, handler and REST layer stay closed for modification.
- Every rule is unit-testable with no database or Spring: `NotificationPolicyStrategyTest` (4 tests).
- The frontend mirrors the same rules in `lib/notifications/preferences.ts` (`preferences.test.ts`), so the header label never disagrees with what the worker will do.

### Trade-off and a known limit
- Judging a mute at the message's **send time** (`occurredAt`) means a backlog processed after a mute expired stays silent, and unmuting never replays suppressed messages (`NotificationIsolationIntegrationTest`).
- **Limit:** there is no history of past preference values, so a mute's *start* takes effect when the worker processes the event, normally within its 1 s poll. A message sent less than a second before the user mutes can therefore be suppressed. `JourneyDEAcceptanceIT` models this real timing: the worker drains before the mute. Storing preference history would remove the limit; for a sub-second window it is not worth a migration.

---

## 2. Supporting patterns

### 2.1 Transactional Outbox with `SKIP LOCKED` leases (ADR-006)
- **Producers write in their own transaction:**
  - `MessageService.send` writes `MESSAGE_CREATED`, only for a new row, never for a retry.
  - Member A's CT Hub and Member C's playground and study-circle emitters write their own events.
- **Claim:** `OutboxClaimRepository.claim` leases a batch in one statement: a `FOR UPDATE SKIP LOCKED` CTE plus `status = 'PROCESSING'` and a 30 s lease. No lock is held while handlers run.
- **Processing:** `OutboxProcessor` gives each event its own `REQUIRES_NEW` transaction. It retries with `2^n` s backoff and dead-letters after 5 attempts.
- **Proof:** `OutboxSkipLockedIntegrationTest`: 4 workers × 120 events claimed exactly once, a locked row skipped without waiting, an expired lease reclaimed, poison events dead-lettered.

### 2.2 Handler registry (Open/Closed)
- `OutboxEventHandler` declares the event types it owns, and the processor claims only those types.
- Member A added CT Hub notifications (#16) by adding a `CtHubEventHandler` bean, without editing the worker.

### 2.3 Plug-in access resolver (ADR-004)
- `ConversationAccessPolicy` picks one `ConversationAccessResolver` per conversation type and is fail-closed: an unknown type is denied.
- Member C's `TeamChatAccessResolver` (#21) brought playground and study-circle chats onto the shared engine as a new bean, with no change to messaging.

### 2.4 Web-Queue-Worker and Bulkheads
- The STOMP inbound thread persists the message, ACKs with a RECEIPT after commit, and hands fan-out to `fanout-worker-` (`MessageBroadcaster`).
- Each concern has its own pool: `ws-inbound`, `ws-outbound`, `fanout-worker`, the private `ws-heartbeat-` scheduler and the private `outbox-worker-` scheduler. A notification burst can't starve heartbeats or logins.

### 2.5 Idempotent upserts instead of catch-and-retry
- `INSERT ... ON CONFLICT DO NOTHING` is used for DMs (`direct_key`), messages (idempotency key) and notifications (`uq_notification_dedup`).
- The monotonic `GREATEST` upsert is used for read markers.
- On PostgreSQL, catching `DataIntegrityViolationException` would abort the surrounding transaction, so conflicts are resolved in SQL instead.

### 2.6 Pure reducers on the client
- `messageStore.ts` (chat) and `notificationStore.ts` (bell) are pure reducers keyed by idempotency key or notification id.
- Pages, live pushes and reconnect reloads can therefore arrive in any order without duplicates, and each reducer is unit-tested without React.

---

# Part B — Reliability Report

| Concern | Mechanism | Where | Evidence |
|---|---|---|---|
| **Dead sockets** (lid closed, Wi-Fi roam) | STOMP `heart-beat:10000,10000` on a dedicated scheduler. The broker closes a session after 3 silent intervals (≤ 30 s); the disconnect event flips presence to OFFLINE | `WebSocketConfig`, `WebSocketSessionListener` | `DeadSocketEvictionIntegrationTest` (raw silent socket evicted at a 1 s interval); `WebSocketStompIntegrationTest` (10 s/10 s negotiated) |
| **Duplicate sends** (client retry, flaky network) | The client keeps one idempotency key per message, even across reconnects and manual Retry. Unique index `(conversation_id, sender_id, idempotency_key)` + `ON CONFLICT DO NOTHING`. A retry is ACKed but not re-broadcast and enqueues no second outbox event | `MessageService.send`, `messageStore.ts` | `MessageConcurrencyIntegrationTest` (10 threads, same key → 1 row); `MessageServiceTest`; `JourneyDEAcceptanceIT` (retried frame → 1 row, no second broadcast) |
| **Messages missed while offline** | The client reconnects with jittered backoff `min(30 s, 1 s·2^n)×(0.8–1.2)` and re-subscribes, then pages `GET /sync?afterMessageId=<last confirmed>` until `hasMore=false`, and resends pending messages with the same key | `RealtimeClient`, `useConversationMessages`, `MessageService.sync` | `SyncGapCatchupIntegrationTest`; `useConversationMessages.partition.test.ts`; `JourneyDEAcceptanceIT` (Bob drops, misses 2, `/sync` returns exactly those 2) |
| **Notifications missed while offline** | Inbox rows persist regardless of connection. The bell reloads its first page after every reconnect, and a new socket receives pushes for later drains | `useNotifications`, `NotificationPusher` | `notificationStore.test.ts`; `JourneyDEAcceptanceIT` (Bob's inbox holds all 3) |
| **Worker crash mid-batch** | 30 s lease, then the batch is reclaimed. The dedup key and `RETURNING` mean no duplicate row and no double push | `OutboxClaimRepository`, `NotificationWriter` | `OutboxSkipLockedIntegrationTest`, `WebSocketStompIntegrationTest` (re-drain pushes nothing) |
| **Multi-tab presence** | Per user, a set of session IDs (not a counter) updated atomically with `compute()`; only transitions are broadcast | `PresenceService` | `SimpUserRegistryPresenceTest` (duplicate disconnect harmless) |
| **Slow consumers / bursts** | 512 KB send buffer, 10 s send time limit, 64 KB frames, 5 frames/s per session, bounded fan-out queue (overflow is logged; clients recover via `/sync`) | `WebSocketConfig`, `StompDestinationGuard`, `MessageBroadcaster` | `StompDestinationGuardTest`, `WebSocketStompIntegrationTest` (oversize → `/user/queue/errors`) |
| **Read latency under load** | Keyset pagination on `(conversation_id, id)`, one GROUP BY for unread counts, inbox index `(recipient_id, read_at, id DESC)` | `MessageRepository`, `NotificationRepository` | `k6_chat_pagination.js` in CI at 50 VUs over 5,000 messages: p95 history 7.80 ms, older pages 6.86 ms, `/sync` 8.83 ms, inbox 4.09 ms, unread 2.63 ms; 0 failed of 9,611 |
| **Deployed wiring** | Smoke test of the messaging demo path over HTTP: health, sign in, `/ws`, search, group, history, `/sync`, presence, Notify/Mute, inbox. After deploy, `deploy.yml` checks `/actuator/health` and Prometheus | `tests/smoke/messaging_smoke.sh`, `load-chat.yml`, `deploy.yml` | CI job "k6 chat history + inbox (50 VUs)" |

### Known limits (honest list)
- The simple in-memory STOMP broker supports **one backend instance**. Scaling out would need a broker relay (RabbitMQ/ActiveMQ), which conflicts with the $0 free-tier constraint. It is documented in ADR-005.
- A mute's start is applied at processing time (≤ ~1 s worker lag); see Part A §1.
- Live push and toasts are best effort: an offline user sees the inbox row and unread badge on the next load, never a toast for an old event.
