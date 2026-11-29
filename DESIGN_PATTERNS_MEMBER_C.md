# Design Patterns in Member C's Modules

**Owner:** Member C (Collaboration Architect): Contest Board, Project Playgrounds, Kanban, Study Circles, Campus Pulse.
**Scope:** the two patterns the course plan asks for, Strategy (opportunity ranking) and Optimistic Concurrency Control (Kanban), followed by the supporting patterns they depend on. Every claim below names the class that implements it and the test that proves it.

---

## 1. Strategy Pattern: opportunity ranking

### Problem
The Contest Board must sort the same filtered listings in more than one way: "Nearest deadline" and "Recently published" today, with a relevance ranking planned. Without a pattern this becomes a growing `switch` in the service, or `ORDER BY` fragments assembled from strings. Neither can be tested without a database, and every new rule edits existing code.

### Structure

```mermaid
classDiagram
    class OpportunityRankingStrategy {
        <<interface>>
        +key() String
        +rank(items, context) List~OpportunitySummaryDto~
    }
    class DeadlineFirstStrategy {
        +KEY = "deadline"
    }
    class RecentlyPublishedStrategy {
        +KEY = "recent"
    }
    class OpportunityRankingStrategyResolver {
        -Map~String, OpportunityRankingStrategy~ byKey
        +resolve(key) OpportunityRankingStrategy
    }
    class OpportunityQueryService {
        +browse(viewerId, criteria, strategyKey)
    }
    OpportunityRankingStrategy <|.. DeadlineFirstStrategy
    OpportunityRankingStrategy <|.. RecentlyPublishedStrategy
    OpportunityRankingStrategyResolver o-- OpportunityRankingStrategy : all beans
    OpportunityQueryService --> OpportunityRankingStrategyResolver : ?strategy=
```

| Role | Class |
|---|---|
| Strategy | `opportunities.ranking.OpportunityRankingStrategy` |
| Concrete strategies | `DeadlineFirstStrategy` (open listings first, soonest deadline on top; closed ones sink, most recently closed first), `RecentlyPublishedStrategy` (newest `createdAt`) |
| Context | `OpportunityQueryService`: filters in SQL with `OpportunitySpecifications`, then ranks a bounded window |
| Selector | `OpportunityRankingStrategyResolver`: Spring injects every strategy bean; keys are case-insensitive, an unknown key is `400`, and a duplicate key fails application start-up |

### How a request flows
1. `GET /api/v1/opportunities?strategy=recent&category=HACKATHON`.
2. SQL applies the filters only, reading the newest 500 candidates (served by `idx_opp_created_at`, which the Week 5 query-plan test verified).
3. The resolver picks the bean for `recent`, and that bean orders the window in memory. It never mutates its input.

### Why it is the right pattern here
- **Open/Closed:** a relevance ranking is one new `@Component`. No existing class changes and the resolver picks it up automatically.
- **Testability:** each rule is a pure function of `(items, now)`. `DeadlineFirstStrategyTest` (4) and `RecentlyPublishedStrategyTest` (2) run without Spring or PostgreSQL. `OpportunityRankingStrategyResolverTest` (4) covers the default, case-insensitivity, unknown keys and duplicate keys.
- **Front end mirrors it:** the preview store (`demoCollabSource`) uses the same two orderings, so the strategy toggle behaves identically with and without a backend.

### Trade-off (ADR-009)
Ranking happens over a 500-row window, not across the whole table. If more listings match, the response says `truncated: true` and the user narrows the filters. A campus board stays far below that limit, and in exchange every rule stays a plain, testable class.

---

## 2. Optimistic Concurrency Control: Kanban cards

### Problem
During a hackathon several teammates drag and re-assign the same cards. Last-write-wins silently loses a status change or an assignee. Pessimistic `SELECT ... FOR UPDATE` would hold row locks while a person thinks, and does not fit stateless REST.

### Mechanism

```mermaid
sequenceDiagram
    participant A as Teammate A (version 3)
    participant B as Teammate B (version 3)
    participant API as ProjectTaskService
    participant DB as PostgreSQL
    A->>API: PATCH status=DONE, expectedVersion=3
    API->>API: VersionGuard: 3 == 3
    API->>DB: UPDATE ... SET version=4 WHERE id=? AND version=3
    DB-->>API: 1 row
    API-->>A: 200 (version 4)
    B->>API: PATCH status=REVIEW, expectedVersion=3
    API->>API: VersionGuard: 3 != 4
    API-->>B: 409 Conflict
    Note over B: UI rolls back only that card and shows "Load Latest Changes"
```

There are two layers, and both end in HTTP 409 through the shared `GlobalExceptionHandler`:

| Layer | Where | Catches |
|---|---|---|
| Version guard | `playgrounds.service.VersionGuard.assertMatches` | The common case: a stale tab sends an old `expectedVersion`. The request is refused before anything changes, with a clear message. |
| `@Version` column | `ProjectTask.version`, `Playground.version` (V3 / V9) | The true race: two requests pass the guard at the same instant, and the second `UPDATE ... WHERE version = ?` matches no row. |

- `expectedVersion` is **mandatory** on `PATCH` and `DELETE` (`400` when missing), so no client can opt out by accident.
- **Client side (Week 4):** `KanbanBoard` moves the card optimistically (`moveCard` is immutable, which keeps a rollback snapshot). On 409 it restores only that card and shows the non-modal `ConflictBanner`. Drag-and-drop and the status dropdown share one code path.

### Evidence

| Test | Proves |
|---|---|
| `ProjectTaskConcurrencyIntegrationTest` | Six threads move one card from version 0 at the same moment: exactly one succeeds, the rest get optimistic-lock errors, final version 1. |
| `ProjectTaskControllerIntegrationTest` | Lost update refused with 409 and the first write survives; a successful move bumps the version. |
| `KanbanBoard.test.tsx` | The move shows before the server answers and carries `expectedVersion`; a 409 rolls back the card and "Load Latest Changes" reloads. |
| `k6_kanban_tasks.js` (Week 5 CI) | 40 VUs with a shared hot card: stale moves come back as clean 409s, with zero 5xx. |
| `collab_smoke.sh` (Week 6 CI) | A stale `expectedVersion` is 409 and the correct one is 200 with the version bumped, over plain HTTP. |

### Trade-off (ADR-010)
No locks are held between requests and no write is lost. The cost is that a client must reload and retry after a 409, which the UI turns into a single click.

**Where optimistic locking is the wrong tool:** creating a team chat, where concurrent "open chat" calls must all end with the same conversation (section 3.3). A version check would just make all but one caller fail. Those calls must wait for each other instead, so they use a short pessimistic row lock.

---

## 3. Supporting patterns

### 3.1 Transactional Outbox (ADR-011)
- **Classes:** `PlaygroundOutboxEmitter`, `StudyCircleOutboxEmitter`, which use Member A's `OutboxEventPublisher`.
- **How:** events go to `outbox_events` in the same transaction as the change. The emitters are `@Transactional(propagation = MANDATORY)`, so they cannot run on their own. Member B's SKIP LOCKED worker (`CollaborationEventHandler`) turns them into in-app notifications.
- **Week 6 proof:** `JourneyBAcceptanceIT` commits for real.
  - Assigning a card over HTTP puts `TASK_ASSIGNED` in the assignee's inbox, and not in the assigner's.
  - A team-chat message puts `MESSAGE` in the other member's inbox.

### 3.2 Plug-in access resolver (Open/Closed, Week 6)
Member B's `ConversationAccessPolicy` delegates by conversation type to `ConversationAccessResolver` beans. `teamchat.TeamChatAccessResolver` registers for `PLAYGROUND` and `STUDY_CIRCLE` without touching messaging code. Access is derived from **team membership**, so it can never drift from the board:

| Type | Rule |
|---|---|
| `PLAYGROUND` | Members read. LEAD and CONTRIBUTOR post. VIEWERs are read-only. An archived playground's chat is read-only, like its board. |
| `STUDY_CIRCLE` | Members read and post. |

A conversation owned by no team is denied (fail closed).

### 3.3 Get-or-create under a row lock (Week 6)
`TeamChatService.open*Chat` locks the playground or circle row (`SELECT ... FOR UPDATE`), creates the conversation only if `conversation_id` is still null, and links it with plain SQL. Two details make this safe:
- The JPA mapping of `conversation_id` is `insertable = false, updatable = false`. A concurrent metadata edit, which rewrites every column, therefore cannot reset the link to null.
- Linking does not bump `@Version`, so it never makes a teammate's next edit conflict.

`TeamChatConcurrencyIT` fires six simultaneous first opens: one conversation is created, all six callers get its id, and all six are chat members.

### 3.4 Projection and sync
`conversation_members` rows are a projection of team membership, kept in step by `TeamChatStore.syncMembers`:
- Members are added on first open, when someone is invited, and when someone joins a circle.
- People no longer in the team are marked REMOVED.

Member B's conversation list and message notifications read those rows. Authorization never does (section 3.2).

### 3.5 Data-source interface (front end)
`CollabSource` and `StudySource` each have two implementations: the Spring API, and an in-memory preview store that enforces the same rules (409 on a stale version, members-only 403, roles). Pages depend only on the interface, so the viva can run without a backend while exercising the real error paths.
