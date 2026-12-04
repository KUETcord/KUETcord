# Member C — Individual Engineering Documentation & Sprint Portfolio
**Student Name:** Member C  
**Student Roll:** [Insert Student Roll]  
**Role:** Collaboration Architect, Opportunities & Project Systems Lead  
**Primary Ownership:**
- Contest & Challenge Board (Competitions, Hackathons, Bookmarking, Strategy Pattern Ranking)
- Project Playgrounds (Workspaces, Team Roles, Kanban Task Board, `@Version` Concurrency, Milestones, Decision Logs)
- Study Circles (Course-Linked Peer Study Sessions with UTC Timestamps, Resource Links, Pomodoro Timer Widget)
- Campus Pulse (Structured University Notices & Department/Club Announcements)
- Outbox Event Generation (Emitting Collaboration Events for Notification Delivery)
- Frontend Collaboration UI (Kanban Drag-and-Drop, Opportunity Explorer, Study Hub & Pulse Feed)

---

## 1. Executive Summary of Owned Modules

I architected and developed the **collaborative productivity modules** of KUETcord. I transformed academic and competitive student ambitions into structured outcomes: discovering hackathons on the Contest Board, spinning up Project Playgrounds, coordinating tasks via an interactive concurrent Kanban board, and organizing peer Study Circles.

```mermaid
flowchart LR
    C_CODE[Member C Scope] --> OPP[Contest & Challenge Board]
    C_CODE --> PG[Project Playgrounds & Kanban]
    C_CODE --> STUDY[Study Circles & Sessions]
    C_CODE --> UI[Kanban Drag-Drop & Hub Views]
```

---

## 2. Deep-Dive Feature Documentation

### 2.1 Contest & Challenge Board (Separated from CT Hub)
- **Strict Module Boundary:** Dedicated data model and routes strictly isolating external contests from Member A's academic class tests.
- **Strategy Pattern for Opportunity Ranking:** `DeadlineFirstStrategy`, `RecentlyPublishedStrategy`, and `RelevanceStrategy` enable dynamic sorting without conditional code bloat.
- **Contest Linking:** `opportunity_playgrounds` join table allows students to spin up a Project Playground directly from a bookmarked hackathon.

#### 2.1.1 Week 1 implementation (backend, done)

**Package:** `com.kuetcord.opportunities` (`controller`, `dto`, `model`, `ranking`, `repository`, `service`).

| Method | Route | Access | Behaviour |
|---|---|---|---|
| `GET` | `/api/v1/opportunities` | Authenticated | Ranked, paged browse. Facets: `category`, `mode`, `status`, `deadlineBefore` (ISO-8601), `q` (title/organizer search), `bookmarkedOnly`. Ranking: `strategy=deadline` (default) or `recent`. Paging: `page`, `size` (max 50). |
| `POST` | `/api/v1/opportunities` | Authenticated | Submit a listing; always stored `UNVERIFIED`. Returns `201` + detail. |
| `GET` | `/api/v1/opportunities/{id}` | Authenticated | Detail incl. eligibility, official source link, submitter, verifier, `bookmarked`, `bookmarkCount`. |
| `POST` | `/api/v1/opportunities/{id}/bookmark` | Authenticated | Idempotent bookmark, returns `{opportunityId, bookmarked: true, bookmarkCount}`. |
| `DELETE` | `/api/v1/opportunities/{id}/bookmark` | Authenticated | Idempotent removal, returns `{bookmarked: false, ...}`. |
| `POST` | `/api/v1/opportunities/{id}/verify` | `ROLE_MODERATOR` / `ROLE_ADMIN` | Marks `VERIFIED` and records `verified_by` / `verified_at`. Re-verifying keeps the original audit trail. |

**Strategy Pattern (ADR-009):**
- `OpportunityRankingStrategy`: `key()` + `rank(items, RankingContext)`. Implementations are pure and never mutate their input.
- `DeadlineFirstStrategy` (`deadline`): open listings by nearest deadline; expired listings sink below all open ones (most recently closed first); ties broken by `id`.
- `RecentlyPublishedStrategy` (`recent`): newest `createdAt` first; ties broken by newest `id`.
- `OpportunityRankingStrategyResolver`: collects every strategy bean into a key map; case-insensitive lookup; unknown key returns `400` listing the supported keys; duplicate keys fail fast at startup. A new strategy (e.g. `RelevanceStrategy`) is one new `@Component` with no service change.
- `RankingContext(viewerId, now)`: `now` is passed in so strategies are deterministic in unit tests.

**Read path (`OpportunityQueryService`, `@Transactional(readOnly = true)`):**
- Filters are JPA `Specification`s: only supplied facets become predicates (no `:x IS NULL OR ...` tricks), so `idx_opp_cat_status_deadline` stays usable.
- Ranking runs in memory over a bounded window of the 500 newest matching listings; if more match, the response sets `truncated: true`. The requested page is sliced from the ranked list.
- The viewer's bookmark flags come from one `SELECT opportunity_id ... WHERE user_id = ?` per request, not one query per card (no N+1).
- `q` escapes `%`, `_` and `\` so user input matches literally.

**Write path (`OpportunityService`):**
- Bookmarks use `INSERT ... ON CONFLICT ON CONSTRAINT uq_user_opportunity_bookmark DO NOTHING`, so double clicks and retries converge on one row instead of a `500` from a unique violation (proven by an 8-thread race test).
- Expiry is derived from `registration_deadline` at read time (`expired` flag) rather than stored as a status: no scheduler is needed and a row can never be marked expired while registration is still open.

**Migration `V6__harden_opportunity_board.sql`** (V3 is already applied on shared databases, so it is never edited):
- Adds `verified_by` (FK `users`, `ON DELETE SET NULL`) and `verified_at`.
- `CHECK` constraints mirroring the Java enums (`category`, `mode`, `verification_status`) plus `team_size_min >= 1 AND team_size_max >= team_size_min` and `event_end >= event_start`.
- Indexes `idx_opp_created_at (created_at DESC, id DESC)` for the ranking window and `idx_opp_bookmarks_opportunity` for bookmark counts.

**Request contract (`CreateOpportunityRequest`):** field limits mirror the schema (title 150, organizer 100, source URL 500 and must be `http(s)://`), the deadline must be in the future, and cross-field rules reject `endDate < startDate`, a deadline after the event ends, and `teamSizeMin > teamSizeMax`. `mode` defaults to `ONLINE`, team size to `1-4`.

**Shared fix:** `GlobalExceptionHandler` now maps malformed JSON / unknown enum values (`HttpMessageNotReadableException`), wrongly typed query parameters (`MethodArgumentTypeMismatchException`) and missing parameters to `400` instead of the generic `500`.

### 2.2 Project Playgrounds & Kanban Concurrency Control
- **Interactive Kanban Board:** 5-stage task lifecycle (`BACKLOG`, `TODO`, `IN_PROGRESS`, `REVIEW`, `DONE`).
- **Optimistic Concurrency Control:** Enforced JPA `@Version` on `project_tasks` to detect race conditions when multiple teammates update task statuses or assignments simultaneously, throwing `OptimisticLockException` and returning HTTP `409 Conflict`.
- **Milestones & Decision Log:** Structured tables tracking team milestone dates and recording technical decisions with rationales.
- **Transactional Outbox Emitters:** Writes `TASK_ASSIGNED` and `MILESTONE_REACHED` rows to `outbox_events` atomically with task mutations.

#### 2.2.1 Week 2 implementation (backend, done)

**Package:** `com.kuetcord.playgrounds` (`access`, `controller`, `dto`, `model`, `repository`, `service`).

| Method | Route | Access | Behaviour |
|---|---|---|---|
| `GET` | `/api/v1/playgrounds` | Authenticated | "My playgrounds": every workspace the caller belongs to with `myRole` and `memberCount`, most recently updated first. |
| `POST` | `/api/v1/playgrounds` | Authenticated | Create a workspace (`title`, `problemStatement`, up to 8 `tags`, `visibility` default `PUBLIC`, `repoUrl`, `demoUrl`). The creator becomes `LEAD`. Returns `201`. |
| `GET` | `/api/v1/playgrounds/{id}` | Member, or anyone for `PUBLIC` | Workspace header: metadata, members, per-column `taskCounts`, `myRole`, `version`. |
| `PATCH` | `/api/v1/playgrounds/{id}` | `LEAD` | Partial metadata edit incl. `status` (`PLANNING`, `IN_PROGRESS`, `COMPLETED`, `ARCHIVED`). Requires `expectedVersion`; `""` clears a link, `[]` clears tags. |
| `POST` | `/api/v1/playgrounds/{id}/members` | `LEAD` | Invite an existing student as `LEAD`, `CONTRIBUTOR` (default) or `VIEWER`. Already a member: `409`; unknown user: `404`. |
| `GET` | `/api/v1/playgrounds/{id}/tasks` | Member, or anyone for `PUBLIC` | Kanban board: always 5 columns in order `BACKLOG`, `TODO`, `IN_PROGRESS`, `REVIEW`, `DONE`; cards ordered by `position`, each with `assignee` and `version`. |
| `POST` | `/api/v1/playgrounds/{id}/tasks` | `LEAD` / `CONTRIBUTOR` | Create a card (`status` default `BACKLOG`, `priority` default `MEDIUM`, optional `assigneeId`, `dueDate`). It goes to the bottom of its column. |
| `GET` | `/api/v1/playgrounds/{id}/tasks/{taskId}` | Member, or anyone for `PUBLIC` | Full card incl. description. |
| `PATCH` | `/api/v1/playgrounds/{id}/tasks/{taskId}` | `LEAD` / `CONTRIBUTOR` | Move / assign / re-prioritise / edit. Requires `expectedVersion`; `clearAssignee` / `clearDueDate` remove values. A moved card goes to the bottom of the new column. |
| `DELETE` | `/api/v1/playgrounds/{id}/tasks/{taskId}?expectedVersion=n` | `LEAD` / `CONTRIBUTOR` | Delete a card, `204`. A stale version is `409`. |
| `GET` / `POST` | `/api/v1/playgrounds/{id}/milestones` | read: viewers; write: `LEAD` / `CONTRIBUTOR` | Timeline, soonest first; `overdue` is derived (still `PENDING` and past `dueDate`). |
| `GET` / `POST` | `/api/v1/playgrounds/{id}/decisions` | read: viewers; write: `LEAD` / `CONTRIBUTOR` | Append-only decision log (`decision`, optional `rationale`), newest first, with author name. |

**Roles (`PlaygroundAccessPolicy`, one place for every check):**
- `PlaygroundRole.grants(permission)`: `VIEW` for every role, `EDIT_BOARD` for `LEAD` and `CONTRIBUTOR`, `MANAGE` (metadata, invitations) for `LEAD` only.
- Non-members can only read, and only `PUBLIC` playgrounds. A `PRIVATE` playground answers **404** (not 403) to non-members, so outsiders cannot even discover that it exists by probing IDs.
- An `ARCHIVED` playground is frozen: board, milestone, decision and invitation writes return `409` until a lead `PATCH`es the status back. Reads keep working.
- Only `LEAD` / `CONTRIBUTOR` members can be assignees; assigning a `VIEWER` or an outsider is a `400`.
- These are per-playground roles, so they are checked against `playground_members` in the service layer, not with `@PreAuthorize` on the global JWT roles.

**Optimistic concurrency on cards (ADR-010):**
- `ProjectTask` and `Playground` carry JPA `@Version`. Clients echo the `version` they last saw as `expectedVersion`.
- A stale `expectedVersion` is rejected before anything is written (`VersionGuard` throws `OptimisticLockException`).
- When two requests carry the same, current version at the same instant, both pass that check; PostgreSQL's row lock serialises their `UPDATE ... WHERE id = ? AND version = ?`, the loser matches zero rows and Spring raises `ObjectOptimisticLockingFailureException`.
- Both paths are mapped to **409 Conflict** by the shared `GlobalExceptionHandler`, which the Week 4 Kanban UI turns into a "reload" banner. Proven by a 6-thread race test (exactly one winner) and a MockMvc lost-update test (the second write is refused and the first survives).
- Cards may move between any two columns. A Kanban board is a shared picture of the work rather than a gated workflow, and teams regularly send a card from `REVIEW` back to `IN_PROGRESS`, so there is no transition validator.

**Read path without N+1:** the board, member list and decision log are JPQL constructor projections (`TaskCardDto`, `PlaygroundMemberDto`, `DecisionDto`) that `LEFT JOIN` the user row. A board with any number of cards is one query, with no entity proxies or dirty-checking snapshots. Column grouping happens in Java because the status column is a string and would sort alphabetically in SQL.

**Migration `V9__harden_playgrounds_and_kanban.sql`** (V3 is never edited; Member C owns V3, V6, V9):
- `playgrounds.version` for metadata edits; `CHECK`s on `visibility`, `status`, member `role`, task `status` / `priority`, `position >= 0` and milestone `status` (`PENDING`, `COMPLETED`).
- `project_tasks.position` (card order inside a column; existing rows are backfilled oldest-first) and `created_by`; `project_milestones.description` and `created_by`.
- Indexes: `idx_pg_members_user` ("my playgrounds"), partial `idx_tasks_assignee`, `idx_milestones_playground_due`, `idx_decisions_playground_created`.
- Verified against `db/seed/test_fixtures.sql`: the seeded playground, members and four tasks load cleanly on V1-V9.

**Invitations are race-safe:** members are added with `INSERT ... ON CONFLICT ON CONSTRAINT uq_playground_user DO NOTHING`. A double-click or two leads inviting the same student gives one row and a clean `409`, never a `500`.

**Not in Week 2 (by plan):** outbox events for `TASK_ASSIGNED` / `MILESTONE_REACHED`, marking milestones complete, linking an opportunity to a playground, and the shared team chat (`conversation_id`) are Week 3 and Week 6 work.

#### 2.2.2 Week 4 implementation (frontend: Contest Board & Kanban UI, done)

**Screens** (mounted in Member A's `AppShell`, replacing the placeholder slots):

| Route | Screen | What it does |
|---|---|---|
| `/opportunities` | `OpportunitiesPage` | Ranked contest cards with deadline badges ("2 days left", "Closed"), category chips, a debounced title/organizer search, a "Nearest deadline / Recently published" strategy toggle, a "Bookmarked" filter and optimistic bookmark toggles with rollback. |
| `/opportunities/:id` | `OpportunityDetailPage` | Eligibility, dates, team size, mode, an "Official source" button (new tab, `rel="noopener noreferrer"`), bookmark count, the teams already formed, and **Start Project Playground**, which creates a linked team and opens its board (disabled once registration has closed). |
| `/playgrounds` | `PlaygroundsPage` | "My playgrounds" with role, member count and last update, plus a quick create form. |
| `/playgrounds/:id` | `PlaygroundWorkspacePage` | Header (members, tags, repo, "Formed for" contest links) and Radix tabs: **Board**, **Milestones**, **Decision log**. |

**Kanban board (`KanbanBoard`, Days 3-4):**
- Five fixed columns in order, with counts and a dotted placeholder in empty columns ("No tasks in review").
- Cards show priority badge, due date (overdue in red), and the assignee's initials avatar (`shrink-0`).
- Cards move by **drag and drop** (`@dnd-kit/core`, pointer and keyboard sensors) or by a per-card **status dropdown**, the accessible path. Both call one `moveTask` handler.
- **Optimistic update:** the card jumps to the bottom of its new column at once (same rule as the server), then `PATCH` sends `expectedVersion`. On success the card takes the server's new version.
- **On 409:** only that card rolls back, and a non-modal `ConflictBanner` explains that a teammate changed it first. **Load Latest Changes** reloads the board.
- A new-task form offers only LEAD and CONTRIBUTOR members as assignees. VIEWERs, visitors and archived playgrounds get a read-only board.
- The lifted card is rendered in a `DragOverlay` with `scale(1.03)` and `shadow-xl` (transform and opacity only, no layout animation).

**Milestones and decisions (Day 5):** `MilestoneTimeline` is a vertical rail, soonest first, with an overdue badge and "Mark reached / Reopen" (the PATCH that emits `MILESTONE_REACHED`). `DecisionLog` is an accessible accordion (`aria-expanded` / `aria-controls`), newest first, with the rationale revealed on expand; a newly recorded decision opens at the top.

**One data layer, two sources (`lib/collab`):**
- Every screen talks to a `CollabSource` interface.
- `liveCollabSource` calls the Spring API with the shared `request()` client (JWT, `ApiError` with HTTP status).
- In preview mode, `demoCollabSource` serves an in-memory store that enforces the same rules as the server: per-playground roles, the archived freeze, mandatory `expectedVersion` with a real `ApiError(409)`, end-of-column moves, idempotent bookmarks, and DeadlineFirst ranking.
- Switching the preview role in the sidebar re-scopes it. The Teacher sees the demo board as a read-only VIEWER; the CR as LEAD.
- **Preview: simulate a teammate edit** moves a card behind your back, so the 409 banner can be shown live in a demo.
- Pure board logic (`moveCard`, `replaceCard`, `deadlineBadge`) lives in `lib/collab/kanban.ts` and is unit-tested.

### 2.3 Study Circles & Campus Pulse
- **Peer Study Sessions:** Scheduled sessions stored with UTC timestamps and rendered in local time; links to Member A's course offerings.
- **Pomodoro Timer Widget:** Frontend circular countdown timer for focused revision sprints.
- **Campus Pulse:** Verified university, departmental, and club announcements feed.

#### 2.3.1 Week 3 implementation (backend, done)

**Packages:** `com.kuetcord.studycircles` and `com.kuetcord.pulse` (new), plus `playgrounds.event` and the opportunity link in `com.kuetcord.playgrounds`. `UserRefDto` moved to `common.dto` so all three modules share it.

| Method | Route | Access | Behaviour |
|---|---|---|---|
| `GET` | `/api/v1/study-circles` | Authenticated | Directory, newest first; `courseOfferingId`, `q`, `mine`, `page`, `size` (max 50). Cards: `course`, `memberCount`, `myRole`, `nextSessionAt`. |
| `POST` | `/api/v1/study-circles` | Authenticated | Create; optional `courseOfferingId` must exist in Member A's catalog (`404` otherwise). Creator becomes `HOST`. |
| `GET` | `/api/v1/study-circles/{id}` | Authenticated | Circle page: course, creator, members, `resourceCount`; `nextSession` only for members. |
| `POST` | `/api/v1/study-circles/{id}/join` | Authenticated | Join as `ATTENDEE`; `201` first time, `200` afterwards (idempotent, a HOST stays HOST). |
| `GET` / `POST` | `/api/v1/study-circles/{id}/sessions` | Circle member | Upcoming sessions (in-progress included) or `includePast=true`; schedule with `title`, `scheduledAt`, `durationMinutes` (15-480, default 60), `agenda`, `locationOrLink`. |
| `GET` / `POST` | `/api/v1/study-circles/{id}/resources` | Circle member | Share http(s) links as `NOTES`, `QUESTION_BANK`, `SLIDES`, `RECORDING`; newest first with contributor. |
| `GET` | `/api/v1/announcements` | Authenticated | Campus Pulse feed, newest first; `category`, `organization` (case-insensitive), paging. |
| `GET` | `/api/v1/announcements/{id}` | Authenticated | One notice. |
| `POST` | `/api/v1/announcements` | `ROLE_TEACHER` / `ROLE_MODERATOR` / `ROLE_ADMIN` | Publish a verified notice; students get `403`, so the feed never carries rumours. |
| `PATCH` | `/api/v1/playgrounds/{id}/milestones/{milestoneId}` | `LEAD` / `CONTRIBUTOR` | `COMPLETED` marks the milestone reached (records `completedAt` / `completedBy`); `PENDING` reopens it. |
| `POST` | `/api/v1/opportunities/{id}/playgrounds` | Authenticated (`LEAD` to link an existing playground) | Form a team: `{}` one-click PUBLIC "`<title>` Team" playground, `{"newPlayground": {...}}`, or `{"playgroundId": n}`. `201` new link, `200` already linked. |
| `GET` | `/api/v1/opportunities/{id}/playgrounds` | Authenticated | Teams for the contest the caller may see (PUBLIC, or PRIVATE ones they belong to). |

**Session scheduler:**
- Every time is an `Instant` stored as `TIMESTAMP WITH TIME ZONE` and returned as UTC (`...Z`). A client may send any offset: `2026-11-22T20:00:00+06:00` is stored and returned as `2026-11-22T14:00:00Z`; the UI renders local time.
- `endsAt` is derived (`scheduledAt + durationMinutes`), never stored, so it can't drift.
- A session that overlaps another one in the same circle is rejected with `409`. The check treats sessions as half-open intervals, so back-to-back sessions are allowed. It is a check-then-insert, so two members creating clashing sessions in the same instant could both succeed; a PostgreSQL exclusion constraint would close that gap if it ever matters.
- Sessions and resources are members-only so the open directory cannot be scraped for meeting links.

**Transactional outbox (ADR-011):** events go to the shared `outbox_events` table through Member A's `OutboxEventPublisher` for Member B's notification engine. Each payload carries `recipientIds`.

| Event | Aggregate | Written when | Recipients |
|---|---|---|---|
| `TASK_ASSIGNED` | `PROJECT_TASK` | A card is created for, or handed to, someone other than the actor | The new assignee |
| `MILESTONE_REACHED` | `PROJECT_MILESTONE` | A milestone goes from `PENDING` to `COMPLETED` | Every member except the completer |
| `STUDY_SESSION_SCHEDULED` | `STUDY_SESSION` | A session is scheduled (payload includes `courseCode`) | Every circle member except the scheduler |

- The emitters are `@Transactional(propagation = MANDATORY)`: they refuse to run outside the transaction that changes the state, so an event can never be committed without its change, or survive a rollback.
- `TASK_ASSIGNED` is emitted after the versioned write succeeds, so a `409` card update leaves no stray event. Self-assignment, re-saving the same assignee, moving or unassigning a card notify nobody.
- Completion is a single `UPDATE ... SET status = 'COMPLETED' WHERE id = ? AND status = 'PENDING'`. When several teammates tick a milestone at once, PostgreSQL's row lock lets exactly one statement match, so exactly one `MILESTONE_REACHED` is written (proven by a 6-thread test). Completing again is a no-op.

**Opportunity -> Playground (Day 5):** the playground is created and linked in one transaction, so there is never an orphan team without its contest. Links use `INSERT ... ON CONFLICT DO NOTHING` (idempotent) and record `linked_by` / `linked_at`. The playground header now lists `linkedOpportunities`.

**No N+1:** a directory page costs a fixed five queries (circles, member counts, the viewer's roles, next session starts, courses) whatever its size. Members, sessions, resources and decision/link lists are JPQL constructor projections joining the user row. The announcement feed loads every author on a page in one query.

**Migration `V12__study_circles_pulse_and_collaboration_links.sql`** (Member C owns V3, V6, V9, V12):
- `CHECK`s: circle member role, session duration 15-480, resource category, announcement category.
- `study_sessions.created_by`; `project_milestones.completed_at` / `completed_by`; `opportunity_playgrounds.linked_by` / `linked_at`.
- Indexes: circle members by user, circles by course and by creation date, sessions by circle and start, resources by circle and date, the unfiltered announcement feed, and links by playground.

**Not in Week 3 (by plan):** the frontend for all of this (Weeks 4-5) and linking circles and playgrounds to shared chat (`conversation_id`, Week 6).

#### 2.3.2 Week 5 implementation (Study Hub UI, Pomodoro, Campus Pulse, load and query verification, done)

**Revision checklist (backend):** the plan's "revision items checklist" had no table, so Week 5 adds one.

| Method | Route | Access | Behaviour |
|---|---|---|---|
| `GET` / `POST` | `/api/v1/study-circles/{id}/revision-items` | Circle member | Oldest first, with author and ticker names in one query; `title` up to 200 characters. |
| `PATCH` | `/api/v1/study-circles/{id}/revision-items/{itemId}` | Circle member | `{"done": true}` ticks, `false` unticks. Ticking again keeps the first `completedBy` / `completedAt`. An item from another circle is `404` (no cross-circle edits). |

- Migration `V15__study_circle_revision_checklist.sql` (Member C owns V3, V6, V9, V12, V15): `study_revision_items`, with `CHECK (done = (completed_at IS NOT NULL))`, a non-blank title check, and `idx_revision_items_circle_created`.

**Screens:**

| Route | What it shows |
|---|---|
| `/study-circles` | Calendar cards for the next session of each circle you belong to; search; All / My circles toggle; Join and Create. Honours Member A's CT card link `?courseId=&courseCode=` with a "Show all courses" reset. |
| `/study-circles/:id` | Members; upcoming sessions and a scheduling form (local `datetime-local` sent as UTC); the revision checklist with a progress bar; shared resources; a sticky Pomodoro. Outsiders see the circle and its members plus a Join prompt, mirroring the server's members-only `403`. |
| `/campus-pulse` | Newest-first notices with Club / Seminar / Department / Career chips (`ACADEMIC` is shown as "Department"), "Read more" for long notices, paging, and a composer shown only to Teachers, moderators and admins. |

- **Data layer:** a `StudySource` interface with a Spring implementation and a preview store that enforces the server rules: members-only `403`, idempotent join, future sessions of 15-480 minutes, http(s) links only, staff-only publishing. Demo circles reuse the CT Hub demo course ids, so the CT card link lands on a real circle.
- **Revision checklist UI:** ticking is optimistic; a refused tick rolls back the box and the count.
- **Pomodoro** (`lib/study/pomodoro.ts`): a pure state machine.
  - Cycle: 25-minute focus, 5-minute break, and a 15-minute break after every fourth completed focus block. Skipping a focus block does not count it.
  - Time is a wall-clock deadline (`endsAt`), not a tick count, so a throttled background tab never drifts.

**Load test (Day 4):** `tests/load/k6_kanban_tasks.js` replaces the placeholder script. The `load-kanban.yml` workflow runs it against the packaged backend and PostgreSQL 16 on GitHub Actions.
- Setup creates a board through the API: 40 cards, one per VU, plus one shared "hot" card.
- 40 VUs then read the board (80% of iterations) or move a card with `expectedVersion` (20%). About a tenth of the moves go to the hot card, so stale writes really happen.

Results from run [46066176451](https://github.com/KUETcord/KUETcord/actions/runs/46066176451):

| Metric | Result | Threshold |
|---|---|---|
| Board read p95 / median | **5.83 ms** / 2.40 ms | p95 < 100 ms |
| Card move p95 | **8.44 ms** | p95 < 200 ms |
| Requests | 4,318 (56.7/s), 3,558 iterations | |
| Failed requests | 0.00% | < 1% |
| Server errors (5xx) | 0 | 0 |
| Stale moves answered with a clean `409` | 1 (716 of 717 moves succeeded) | `409`, never `5xx` |
| Checks | 7,116 of 7,116 | > 99% |

**Query performance (Day 5):** `CollaborationQueryPlanIT` seeds 100 playgrounds x 60 cards and 6,000 opportunities, runs `ANALYZE`, then `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`. Sequential scans stay enabled, so these are the planner's real choices. CI run [46066176314](https://github.com/KUETcord/KUETcord/actions/runs/46066176314):

| Query (as the repositories issue it) | Index used | Execution |
|---|---|---|
| Kanban board cards with assignee names | `idx_tasks_playground_status` + `users_pkey` | 0.162 ms |
| Card count per column | `idx_tasks_playground_status` | 0.059 ms |
| End-of-column position for a move | `idx_tasks_playground_status` | 0.034 ms |
| Contests closing within 3 days | `idx_opp_deadline` | 0.110 ms |
| Verified hackathons, nearest deadline | `idx_opp_cat_status_deadline` | 0.100 ms |
| Ranking candidate window (newest 200) | `idx_opp_created_at` | 0.249 ms |

- The plan names `idx_opportunities_deadline`; the schema's indexes are `idx_opp_deadline` and `idx_opp_cat_status_deadline`, and both are verified above.
- **Zero N+1:** Hibernate statistics count JDBC statements for `GET /playgrounds/{id}/tasks`: **3 for a 5-card board and 3 for a 60-card board**. The cost is fixed whatever the board size, because the cards and their assignees come from one projection query.

### 2.4 Week 6: Cross-Module Integration (team chats, notifications, Journey B, smoke test, done)

**Day 1: chats on Member B's engine (`com.kuetcord.teamchat`):**

| Method | Route | Access | Behaviour |
|---|---|---|---|
| `POST` | `/api/v1/playgrounds/{id}/chat` | Playground member (any role) | Returns the team's `PLAYGROUND` conversation: `201` when this call created it, `200` afterwards. Outsiders get `403`, even on a PUBLIC playground. |
| `POST` | `/api/v1/study-circles/{id}/chat` | Circle member | The same for the circle's `STUDY_CIRCLE` conversation. |

- **Using the chat:** the client opens it at `/messaging?c={conversationId}`. History, STOMP sending, typing, read state and notifications are Member B's, unchanged.
- **Access:** `TeamChatAccessResolver` plugs into Member B's `ConversationAccessPolicy` (one resolver per conversation type) and decides access from **team membership**:
  - Playground: members read; LEAD and CONTRIBUTOR post; VIEWERs are read-only; an archived playground's chat is read-only.
  - Study circle: members read and post.
  - A conversation no team owns is denied.
- **Exactly one chat per team:** the owner row is locked with `SELECT ... FOR UPDATE` while the conversation is created and linked.
  - Linking uses plain SQL, so it never bumps `@Version`.
  - `conversation_id` is `insertable = false, updatable = false` in JPA, so a concurrent playground PATCH, which rewrites every column, cannot unlink the chat.
- **Membership sync:** `conversation_members` mirrors team membership (new members added, people who left marked `REMOVED`). This runs on open, on `PlaygroundService.addMember` and on `StudyCircleService.join`. Member B's conversation list and message notifications read these rows; authorization does not. A playground rename also renames its chat.
- **No migration:** both `conversation_id` columns already exist in V3. V18 stays reserved for the Phase 7 Project Hub.

**Day 2: task assignment reaches the assignee.** `JourneyBAcceptanceIT` runs without a test transaction, so every step commits, and drains Member B's SKIP LOCKED outbox with `OutboxProcessor.drainAll()`:
- Assigning a card over HTTP puts `TASK_ASSIGNED` (`targetType PLAYGROUND`) in the assignee's inbox, and not in the assigner's.
- A team-chat post puts `MESSAGE` (`targetType CONVERSATION`) in the lead's inbox, because playground chats default to all messages.

**Day 3: Journey B rehearsal.** The same journey is automated twice:
- Over HTTP in `JourneyBAcceptanceIT`.
- Through the real routes in preview mode in `JourneyB.e2e.test.tsx`: bookmark the contest, Start Project Playground, **Invite teammate** (Sadia), add "Implement WebSockets" assigned to her, and her avatar appears on the card.
- The UI gained what the journey needed:
  - An **Invite teammate** panel for LEADs, backed by Member B's `/users/search` directory, with a Contributor or Viewer role.
  - A **Team chat** button on playgrounds and circles. In preview mode it explains that chat needs the live engine instead of failing.

**Day 4:** [DESIGN_PATTERNS_MEMBER_C.md](./DESIGN_PATTERNS_MEMBER_C.md) covers Strategy (ranking) and optimistic concurrency control (Kanban): structure, request flow, trade-offs and the tests that prove each, plus the outbox, plug-in resolver, locked get-or-create and data-source patterns.

**Day 5: smoke test.** [`tests/smoke/collab_smoke.sh`](./tests/smoke/collab_smoke.sh) walks the collaboration stack over plain HTTP. `load-kanban.yml` runs it after k6 against the packaged backend and PostgreSQL 16. Run [46186459769](https://github.com/KUETcord/KUETcord/actions/runs/46186459769) passed all 15 checks:
- actuator health UP, sign in, contest board
- create playground, create card, stale `expectedVersion` refused with `409`, versioned move, board read
- team chat created (`201`) then reused (`200`), chat history through Member B's engine
- study circle and its chat, Campus Pulse feed, notification inbox

The same run re-measured the load test: board p95 5.72 ms, move p95 9 ms, 0 server errors.

**Staging:** the repository has no deploy secrets (`RENDER_DEPLOY_HOOK_URL`, `DEPLOYED_BACKEND_URL`, Vercel). `deploy.yml` therefore skips every step and there is no staging server to smoke-test. Once one exists, run `SMOKE_TOKEN=<jwt> tests/smoke/collab_smoke.sh <url>` against it.

### 2.5 Phase 7: Academic Project Hub and Campus Pulse Year-Term / CR notices (done)

Scope: `MEMBER_C_IMPLEMENTATION_PLAN.md` section 11. Migration `V18__project_hub_and_pulse_year_term.sql`, the version reserved for Member C.

**Academic Project Hub (`com.kuetcord.projecthub`, UI `/course-projects`):**
- **Schema:**
  - `academic_projects`: course, deadline, demo room, team size, submission and submitted-list links (`CHECK` http(s)), target department / Year-Term / batch, status, proposer, approving teacher, verifier, optional `linked_playground_id`, `@Version`.
  - `academic_project_history`: one row per change (action, previous and new status and due date, reason, actor).
- **Lifecycle (CT-Hub style):**
  - A CR or staff member proposes and names the course teacher who approves.
  - The assigned teacher (or a moderator / admin) verifies.
  - A CR of the target department, the teacher or staff can reschedule, cancel or post links.
  - Rules live in `ProjectLifecycle`, one transition table (approve from UNVERIFIED or RESCHEDULED; move, cancel or edit anything live; CANCELLED is final). An illegal move is `409`.
  - Every write carries `expectedVersion`; a stale one is `409` (ADR-010 applied to projects).
- **Cross-department rule:**
  - Lists and the calendar filter on the project's **target** batch, falling back to the course's Year-Term only when the project has none, and never on the course's department. CSE 1-1 sees its EEE 1108 project with a `Cross-Dept` badge; EEE does not.
  - CRs may choose any department's course but only target their own (`403`).
  - The rule sits in `common.academic.AcademicActor`, shared with Campus Pulse.
- **Notifications:** `PROJECT_APPROVAL_REQUESTED` / `_VERIFIED` / `_RESCHEDULED` / `_CANCELLED` / `_LINKS_UPDATED` go to the outbox in the same transaction. `ProjectHubEventHandler` delivers them through Member B's SKIP LOCKED worker:
  - the teacher for a proposal;
  - course followers, the linked team, the proposer and the teacher for later changes;
  - never the actor.
- **Calendar:** `ProjectHubCalendarEventProvider` plugs into Member A's `CalendarEventProvider` SPI. Each deadline is a `PROJECT` item with demo room, status, approver, both links, and a hub path (the playground when one is linked).
- **Linking a playground:** only a LEAD or CONTRIBUTOR of that playground can link it, so a private board's existence cannot be probed.
- **No N+1:** project lists load the course and all three people through one entity graph, and history is one projection query.
- **UI:**
  - **My Batch** (`3-2 · CSE`) is on by default; **All Terms** opens department and Year-Term filters, the department defaulting to the user's own.
  - Cards show the batch, a `Cross-Dept` badge, due date, demo room and team size, plus **Submit Project** / **Submitted List** pills and **Open Kanban Playground**.
  - Approve / Reschedule / Edit links / Cancel appear only for the people the server allows (`projectRules.ts` mirrors the server).
  - A `409` reloads the latest version with a toast.
  - The propose form lists courses from every department (the chosen Year-Term's first) and the approving teacher.
  - Notifications and calendar items open the project (`?focus=`).

**Campus Pulse Year-Term targeting and CR notices:**
- `announcements` gains `target_year_term`, `target_department`, `target_batch` (null = everyone) and `author_role` (`STAFF` / `CR`), plus `idx_announcements_scope`.
- **Who may post:**
  - CRs may now publish batch notices only: their own department (defaulted, `403` otherwise) and a named Year-Term (`400` without; also a database `CHECK`).
  - Staff may target any Year-Term, department or batch, or everyone.
- **Feed:** the "My Batch" scope returns a notice when each of its targets is unset or equal to the reader's. A CSE 3-1 student sees CSE 3-1, CSE-wide and campus-wide notices, but not EEE or CSE 2-2 ones.
- **UI:**
  - **My Batch** is on by default for students with a Year-Term, with an **All Notices** toggle.
  - Each card shows an **Official / Staff** or **CR Notice** badge and its audience (`CSE · 3-2`, or `Everyone`).
  - The composer has Year-Term / Department / Batch selectors; for a CR the department is locked and the Year-Term preset.

**Smoke test:** CI run [46366226320](https://github.com/KUETcord/KUETcord/actions/runs/46366226320) passed 19 of 19 checks. The 4 new ones:
- the scoped Pulse feed
- the Project Hub batch listing
- a student's proposal refused with `403`
- calendar `PROJECT` items

The k6 board read p95 was 7.13 ms.

---

## 3. Sprint-by-Sprint Development Log

| Sprint / Week | Dates | Key Completed Tasks | Commits / PRs |
|---|---|---|---|
| **Week 1** | Nov 10 – Nov 20 | ✅ `V6` opportunity hardening migration; `Opportunity` / `OpportunityBookmark` entities, repositories & DTOs; Ranking Strategy Pattern (`deadline`, `recent`) with resolver; multi-facet browse API; detail, submit, moderator verify; idempotent race-safe bookmarks; 400 handling for malformed requests; 24 new tests | [PR #5](https://github.com/KUETcord/KUETcord/pull/5) (`feature/opportunities-contest-board`) |
| **Week 2** | Nov 17 – Nov 23 | ✅ `V9` playground/Kanban hardening migration; `Playground`, `PlaygroundMember`, `ProjectTask`, `ProjectMilestone`, `ProjectDecision` entities; `LEAD` / `CONTRIBUTOR` / `VIEWER` access policy (private playgrounds hidden with 404, archived playgrounds frozen); playground create / list / detail / PATCH / invite APIs; Kanban board + task CRUD with `@Version` optimistic locking mapped to 409; milestones and decision log endpoints; N+1-free projections; 38 new tests | [PR #8](https://github.com/KUETcord/KUETcord/pull/8) (`feature/playgrounds-kanban-board`) |
| **Week 3** | Nov 24 – Nov 30 | ✅ `V12` migration; Study Circles (directory with course filter, join, members-only sessions and resources); UTC session scheduler with overlap guard; Campus Pulse feed with staff-only publishing; transactional outbox events `TASK_ASSIGNED`, `MILESTONE_REACHED`, `STUDY_SESSION_SCHEDULED`; milestone completion (exactly-once under races); opportunity -> playground team formation; 32 new tests | [PR #12](https://github.com/KUETcord/KUETcord/pull/12) (`feature/study-circles-pulse-outbox`) |
| **Week 4** | Dec 01 – Dec 07 | ✅ Contest Board UI (deadline badges, category chips, search, strategy toggle, optimistic bookmarks); opportunity detail with official source and "Start Project Playground"; playground list and workspace; drag-and-drop + dropdown Kanban with optimistic moves, rollback and the 409 "Load Latest Changes" banner; milestone timeline and decision-log accordion; demo data source that enforces the server rules; 32 new frontend tests | [PR #15](https://github.com/KUETcord/KUETcord/pull/15) (`feature/contest-board-kanban-ui`) |
| **Week 5** | Dec 08 – Dec 14 | ✅ `V15` revision checklist API; Study Circles hub (upcoming-session calendar cards, join, create, CT Hub course deep link); circle page with sessions, optimistic checklist, vetted resources and a drift-free Pomodoro; Campus Pulse feed with category chips and staff composer; 40-VU k6 Kanban load test in CI (board p95 5.83 ms, 0 errors); `EXPLAIN ANALYZE` index verification and N+1 statement count; 9 new backend and 21 new frontend tests | [PR #17](https://github.com/KUETcord/KUETcord/pull/17) (`feature/study-hub-pomodoro-load-test`) |
| **Week 6** | Dec 15 – Dec 21 | ✅ Playground and study-circle chats on Member B's conversation engine (membership-derived access resolver, exactly-once creation under a row lock, member sync); TASK_ASSIGNED and chat MESSAGE notifications proven end to end through the outbox; Journey B automated over HTTP and through the UI; Invite teammate and Team chat UI; design-patterns document; 15-check collaboration smoke test in CI; 7 new backend and 5 new frontend tests | [PR #21](https://github.com/KUETcord/KUETcord/pull/21) (`feature/team-chat-journey-b`) |
| **Phase 7** | Dec 22 – Dec 28 | ✅ `V18` Academic Project Hub (CT-style lifecycle, `@Version` 409s, audit history, cross-department target batch, CR own-department rule, outbox notifications, calendar `PROJECT` provider, playground linking); Campus Pulse Year-Term / department / batch targeting with CR batch notices; `/course-projects` page and My Batch Pulse feed with targeted composer; smoke test extended to 19 checks; 29 new backend and 12 new frontend tests | [PR #23](https://github.com/KUETcord/KUETcord/pull/23) (`feature/project-hub-and-pulse-yearterm`) |

---

## 4. UI Craft & Design Guidelines Implementation (From `skills-main`)

In accordance with [DESIGN_GUIDELINES.md](./DESIGN_GUIDELINES.md) and Emil Kowalski’s `skills-main`:
- **Kanban Drag-and-Drop (Week 4):** `@dnd-kit/core` with pointer (6px activation distance, so the card's dropdown stays clickable) and keyboard sensors. The lifted card renders in a `DragOverlay` at `scale(1.03)` with `shadow-xl`; only `transform` and `opacity` animate.
- **Conflict Banner (Week 4):** on a 409 the card snaps back and a non-modal `role="alert"` banner offers **Load Latest Changes**. The rest of the board stays usable.
- **Buttons:** global `scale(0.97)` press feedback; async buttons show an inline `Loader2` spinner with a fixed `min-width` so they do not jump; disabled buttons use `cursor-not-allowed opacity-50`.
- **Numbers and dates:** counts, deadlines, due dates and timestamps use `tabular-nums`; counts go through `pluralize` ("1 opportunity", "0 teams").
- **Toasts:** `sonner` for bookmarks, new tasks, milestones and decisions, and the preview teammate edit; never `alert()`.
- **Adversarial Testing (`break-ui`):** empty columns show dotted placeholders; 110-character card titles clamp to 3 lines with the full title in `title`; long Unicode names ("Aleksandra Wiśniewska-Kowalczyk") and two-letter names ("Jo") render clean initials on non-shrinking avatars.
- **Pomodoro Timer (Week 5):** the `role="timer"` clock uses `tabular-nums` so digits never jitter. The progress ring animates only `stroke-dashoffset`, and phase changes are announced through an `aria-live="polite"` region. Every control is a labelled button ("Reset timer", "Skip to break").
- **Study Hub craft (Week 5):**
  - Session dates are calendar tiles in tabular figures.
  - The checklist progress bar is a `role="progressbar"` scaled with `transform` only.
  - Long notices clamp to three lines with an `aria-expanded` "Read more".
  - Long locations and organizations truncate.
  - External links open with `rel="noopener noreferrer"`.

---

## 5. Multi-Tier Software Testing Evidence

| Testing Discipline | Test Suite | Target Class / Endpoint | Pass / Fail | Evidence Log |
|---|---|---|---|---|
| **Unit Testing** | `DeadlineFirstStrategyTest` (4) | `DeadlineFirstStrategy` | PASS | Nearest deadline first; expired last (most recently closed first); stable id tie-break; input not mutated |
| **Unit / Strategy** | `RecentlyPublishedStrategyTest` (2) | `RecentlyPublishedStrategy` | PASS | Descending `createdAt`; id tie-break |
| **Unit / Strategy** | `OpportunityRankingStrategyResolverTest` (4) | `OpportunityRankingStrategyResolver` | PASS | Default `deadline`; case-insensitive keys; unknown key gives 400; duplicate keys fail fast |
| **Contract / Validation** | `CreateOpportunityRequestValidationTest` (4) | `CreateOpportunityRequest` | PASS | Plan payload valid; `javascript:` links, past deadlines, reversed windows and bad team sizes rejected |
| **Unit** | `OpportunitySpecificationsTest` (1) | `OpportunitySpecifications` | PASS | `%`, `_`, `\` in search text escaped |
| **Integration (MockMvc + PostgreSQL)** | `OpportunityControllerIntegrationTest` (8) | `/api/v1/opportunities/**` | PASS | Submit stored `UNVERIFIED`; 400/401 on bad input; strategy toggle reorders; facet filters; idempotent bookmarks; moderator-only verify (403 for students); 404s; V6 `CHECK` constraint enforced |
| **Concurrency / DB** | `OpportunityBookmarkConcurrencyIntegrationTest` (1) | `OpportunityService.bookmark` | PASS | 8 simultaneous bookmark calls: every call succeeds, exactly 1 row |
| **Unit / Roles** | `PlaygroundRoleTest` (9) | `PlaygroundRole.grants` | PASS | Full role x permission matrix: LEAD manages, CONTRIBUTOR edits the board, VIEWER only reads |
| **Security / IDOR** | `PlaygroundAccessPolicyTest` (4) | `PlaygroundAccessPolicy` | PASS | Member roles applied; outsiders read PUBLIC only; PRIVATE answers the same 404 as a missing playground; ARCHIVED rejects writes with 409 |
| **Contract / Validation** | `PlaygroundRequestValidationTest` (4) | Playground and task request DTOs | PASS | Tag limits and comma-free tags; http(s) links; mandatory `expectedVersion`; `assigneeId` + `clearAssignee` together rejected; defaults `BACKLOG` / `MEDIUM` |
| **Unit** | `PlaygroundTagsTest` (2) | `PlaygroundService.normalizeTags`, `Playground.tagList` | PASS | Trim + case-insensitive de-dup; seed-format tag column round-trips |
| **Integration (MockMvc + PostgreSQL)** | `PlaygroundControllerIntegrationTest` (8) | `/api/v1/playgrounds/**` | PASS | Creator becomes LEAD; PRIVATE is 404 to outsiders; LEAD-only invites with 409 on duplicate; stale PATCH 409; archive freezes writes until reopened; 400 validation; V9 `CHECK`s enforced |
| **Integration / Concurrency contract** | `ProjectTaskControllerIntegrationTest` (7) | `/api/v1/playgrounds/{id}/tasks/**` | PASS | 5 ordered columns with positions and assignee names; move + assign bumps version; **lost update refused with 409 and the first write survives**; assignee rules; VIEWER read-only; cross-playground task id 404; versioned delete |
| **Integration** | `ProjectJournalControllerIntegrationTest` (3) | `/milestones`, `/decisions` | PASS | Milestones soonest first with `overdue`; decision log newest first with author; VIEWER cannot write |
| **Concurrency / DB** | `ProjectTaskConcurrencyIntegrationTest` (1) | `ProjectTaskService.update` | PASS | 6 simultaneous moves of one card from version 0: exactly one wins, all others get optimistic-lock errors, final version 1 |
| **Automated CI (Week 2)** | `ci.yml` run [44923408358](https://github.com/KUETcord/KUETcord/actions/runs/44923408358) | Backend, frontend, Docker, PR title | PASS | Backend: `Tests run: 142, Failures: 0, Errors: 0, Skipped: 0` on PostgreSQL 16 + Java 21 |
| **Integration / Outbox** | `PlaygroundOutboxIntegrationTest` (5) | `ProjectTaskService`, `ProjectMilestoneService` | PASS | `TASK_ASSIGNED` with assignee, actor and recipients; none for self-assign / same assignee / move / unassign / a 409 update; `MILESTONE_REACHED` once, to every other member; idempotent re-complete; reopen and reach again; VIEWER 403 |
| **Concurrency / Atomicity** | `MilestoneCompletionConcurrencyIntegrationTest` (2) | `ProjectMilestoneService`, `PlaygroundOutboxEmitter` | PASS | 6 simultaneous completions: all succeed, exactly one event; emitter refuses to run outside a transaction |
| **Integration / Relation** | `OpportunityPlaygroundControllerIntegrationTest` (4) | `/api/v1/opportunities/{id}/playgrounds` | PASS | One-click team (title, description, category tag, LEAD, `linkedOpportunities`); LEAD-only linking, 201 then 200; PRIVATE teams hidden from outsiders; `linked_by` recorded; 400/404 cases; FK enforced |
| **Unit / Contract** | `OpportunityPlaygroundDefaultsTest` (3) | `OpportunityPlaygroundLinkService` | PASS | Default team fits the 150-char title and 5000-char statement limits; ambiguous link request rejected |
| **Integration (MockMvc + PostgreSQL)** | `StudyCircleControllerIntegrationTest` (5) | `/api/v1/study-circles/**` | PASS | HOST on create with catalog course; unknown course 404; idempotent join (201/200); course / name / mine filters with counts, my role, next session; LIKE wildcards literal; next session hidden from outsiders; V12 `CHECK` |
| **Integration / Scheduler** | `StudySessionControllerIntegrationTest` (5) | `/sessions`, `/resources` | PASS | `+06:00` input returned as UTC with derived `endsAt`; `STUDY_SESSION_SCHEDULED` to the other members with course code; overlap 409, back-to-back allowed; past / 10-min / 600-min 400; upcoming vs history; members-only; resources newest first |
| **Security / RBAC** | `AnnouncementControllerIntegrationTest` (4) | `/api/v1/announcements/**` | PASS | Teacher and moderator publish, student 403; newest first; category and case-insensitive organization filters; paging; 400/404; V12 `CHECK` |
| **Contract / Validation** | `StudyRequestValidationTest` (3), `StudyCircleSpecificationsTest` (1) | Session / resource DTOs, directory search | PASS | Duration bounds and default; future start; derived `endsAt`; http(s) links; LIKE escaping |
| **Automated CI (Week 3)** | `ci.yml` run [45450163646](https://github.com/KUETcord/KUETcord/actions/runs/45450163646) | Backend, frontend, Docker, PR title | PASS | Backend: `Tests run: 188, Failures: 0, Errors: 0, Skipped: 0` on PostgreSQL 16 + Java 21 |
| **Unit (Vitest)** | `kanban.test.ts` (6) | `moveCard`, `replaceCard`, `addCard`, `deadlineBadge` | PASS | End-of-column move without mutating the rollback snapshot; same-column no-op; rollback and commit; closed / today / urgent / soon / far badges; malformed date safe |
| **Contract (Vitest)** | `demoCollabSource.test.ts` (6) | Demo `CollabSource` | PASS | DeadlineFirst and Recent ranking; version bump and 409 on stale version; teammate edit forces 409; VIEWER 403; start-playground links contest and makes caller LEAD; idempotent bookmarks |
| **Interaction & Concurrency UI** | `KanbanBoard.test.tsx` (5) | `<KanbanBoard />` | PASS | 5 ordered columns and placeholders; **optimistic move before the server answers, with `expectedVersion`**; **409 rolls the card back, shows the banner, "Load Latest Changes" reloads**; VIEWER read-only; VIEWERs not offered as assignees |
| **Integration UI** | `OpportunitiesPage.test.tsx` (4), `OpportunityDetailPage.test.tsx` (4) | `/opportunities`, `/opportunities/:id` | PASS | Ranked cards and badges; strategy toggle reorders; category / search filters and empty state; optimistic bookmark + Bookmarked filter; source link `noopener`; "Start Project Playground" opens the new linked board; closed contest disables it; unknown id handled |
| **Integration UI** | `PlaygroundWorkspacePage.test.tsx` (4) | `/playgrounds/:id` | PASS | Preview teammate edit, then the user's move conflicts, then reload shows the teammate's change; milestone timeline order, overdue badge, "Mark reached"; decision accordion expand and new entry; Teacher preview is a read-only VIEWER |
| **Adversarial UI (`break-ui`)** | `Collab.break-ui.test.tsx` (3) | `<KanbanBoard />`, `<Avatar />` | PASS | 110-char title clamped with full `title`; Unicode name initials; "Jo"; dotted empty column; exact pluralization |
| **Frontend full suite** | `npm run typecheck && npm test && npm run build` | Whole frontend | PASS | Week 4: `Test Files 17 passed (17)`, `Tests 69 passed (69)`. Week 5: `Test Files 23 passed (23)`, `Tests 90 passed (90)`; production build succeeds |
| **Automated CI (Week 4)** | `ci.yml` run [46012036032](https://github.com/KUETcord/KUETcord/actions/runs/46012036032) | Backend, frontend, Docker, PR title | PASS | Frontend job: typecheck, `Test Files 17 passed (17)`, production build; backend suite unchanged and green |
| **Automated CI** | `ci.yml` run [44691405642](https://github.com/KUETcord/KUETcord/actions/runs/44691405642) | Backend, frontend, Docker, PR title | PASS | Backend: `Tests run: 75, Failures: 0, Errors: 0, Skipped: 0` on PostgreSQL 16 + Java 21 |
| **Unit** | `RevisionItemTest` (2) | `RevisionItem.markDone` | PASS | First tick recorded, re-tick keeps it; untick clears `completedBy` / `completedAt` |
| **Integration / Security** | `RevisionItemControllerIntegrationTest` (5) | `/api/v1/study-circles/{id}/revision-items/**` | PASS | Oldest first with author; tick / re-tick / untick; outsider 403 and cross-circle item 404; blank / 201-char / missing `done` 400; V15 `CHECK` enforced |
| **Performance / Query plans** | `CollaborationQueryPlanIT` (3) | Kanban and opportunity hot queries | PASS | `EXPLAIN (ANALYZE, BUFFERS)` on 6,000 cards / 6,000 opportunities: `idx_tasks_playground_status`, `idx_opp_deadline`, `idx_opp_cat_status_deadline`, `idx_opp_created_at` all chosen, 0.03-0.25 ms |
| **Performance / N+1** | `CollaborationQueryPlanIT.boardReadShouldIssueConstantStatementCount` | `GET /playgrounds/{id}/tasks` | PASS | `board statements: 5 cards -> 3, 60 cards -> 3` |
| **Performance & Load** | `k6_kanban_tasks.js` (40 VUs) via `load-kanban.yml` run [46066176451](https://github.com/KUETcord/KUETcord/actions/runs/46066176451) | Board read + versioned `PATCH` moves | PASS | Board p95 **5.83 ms**, move p95 8.44 ms, 4,318 requests, 0.00% failed, 0 5xx, stale move answered with a clean 409 |
| **Unit (Vitest)** | `pomodoro.test.ts` (5), `demoStudySource.test.ts` (4) | Pomodoro state machine, preview `StudySource` | PASS | Pause/resume keeps exact time; a late tick ends a block once (no drift); long break after the 4th block; skip not counted; `mm:ss` rounding. Members-only 403, idempotent join, first tick kept, session and link validation, staff-only publishing |
| **Interaction / A11y** | `PomodoroTimer.test.tsx` (3) | `<PomodoroTimer />` | PASS | Fake timers: 25:00 -> 24:00 -> short break with polite announcement; pause freezes, reset restores; labelled, focusable controls; `tabular-nums` |
| **Integration UI** | `StudyCircles.test.tsx` (4), `CampusPulsePage.test.tsx` (2) | `/study-circles`, `/study-circles/:id`, `/campus-pulse` | PASS | Upcoming calendar cards; Join adds the circle's session; `?courseId=` deep link and reset; optimistic tick moves progress to 50%; topics append; resource `noopener`; outsider Join reveals content. Category chips filter; students see no composer; a Teacher's post appears first |
| **Adversarial UI (`break-ui`)** | `Study.break-ui.test.tsx` (3) | Pulse card, `<SessionCard />`, `<RevisionChecklist />` | PASS | 700-char notice clamps with "Read more"; 300-char location truncates; meeting link `noopener`; refused tick rolls back |
| **Automated CI (Week 5)** | `ci.yml` run [46066176314](https://github.com/KUETcord/KUETcord/actions/runs/46066176314) | Backend, frontend, Docker, PR title | PASS | Backend: `Tests run: 219, Failures: 0, Errors: 0, Skipped: 0` plus 9 failsafe ITs on PostgreSQL 16 + Java 21; frontend `Test Files 23 passed (23)` |
| **Integration / Security** | `TeamChatControllerIntegrationTest` (5) | `/playgrounds/{id}/chat`, `/study-circles/{id}/chat`, Member B's history and send | PASS | 201 then 200 with the same conversation; `@Version` untouched; listed in every member's conversations; LEAD/CONTRIBUTOR post, VIEWER and outsider 403, outsider history 403; invitee joins at once; rename renames the chat; ARCHIVED read-only; circle join adds the member; missing team 404 |
| **Concurrency / DB** | `TeamChatConcurrencyIT` (1) | `TeamChatService.openPlaygroundChat` | PASS | 6 simultaneous first opens: 1 conversation, 1 creator, all 6 callers get the same id, 6 active members |
| **Acceptance / E2E (backend)** | `JourneyBAcceptanceIT` (1) | Contest -> bookmark -> playground -> assign -> outbox -> inbox -> team chat | PASS | Assignee gets `TASK_ASSIGNED` (assigner does not); lead gets `MESSAGE` for the team-chat post; board shows the assignee |
| **Acceptance / E2E (UI)** | `JourneyB.e2e.test.tsx` (2) | `/opportunities` -> `/opportunities/:id` -> `/playgrounds/:id` | PASS | Bookmark, Start Project Playground, Invite Sadia, add an assigned card with her avatar; only the LEAD sees Invite; existing members not offered |
| **Interaction** | `TeamChatButton.test.tsx` (3) | `<TeamChatButton />` | PASS | Opens `/messaging?c=42`; stays put on 403; preview mode never calls the engine |
| **CI/CD Smoke Testing** | `collab_smoke.sh` in `load-kanban.yml` run [46186459769](https://github.com/KUETcord/KUETcord/actions/runs/46186459769) | Health + 14 collaboration endpoints | PASS | `Collaboration smoke test passed: 15 checks`. Not run on staging: no deploy secrets are configured, so no staging server exists |
| **Unit / State machine** | `ProjectLifecycleTest` (16) | `ProjectLifecycle` | PASS | Full transition matrix: approve from UNVERIFIED / RESCHEDULED; move, cancel or edit anything live; approving twice and any change to a cancelled project is a 409 with a clear message |
| **Unit / Notifications** | `ProjectHubEventHandlerTest` (2) | `ProjectHubEventHandler` | PASS | Approval request to the teacher with course, proposer and due date; updates fan out once per recipient, never to the actor |
| **Integration / Security** | `ProjectHubControllerIntegrationTest` (6) | `/api/v1/course-projects/**` | PASS | CR proposal targets own department and the course's Year-Term, audited; cross-department EEE course for CSE allowed, targeting EEE 403; staff target anything; target-batch filtering; only the assigned teacher approves; stale version 409; reschedule audited; cancelled final; links post / clear / validate; playground linking 403 / 404 / 200; other-department CR and students 403; validation 400s; V18 link `CHECK` |
| **Integration / RBAC** | `AnnouncementTargetingIntegrationTest` (4) | `/api/v1/announcements` | PASS | CR batch notice (defaults to own department, CR role); missing Year-Term 400; other department 403; staff target freely or everyone; My Batch scope excludes other batches; V18 CR-scope `CHECK` |
| **Cross-module (real commits)** | `ProjectHubNotificationAndCalendarIT` (1) | Project Hub -> outbox -> inbox; Project Hub -> Academic Calendar | PASS | Teacher gets the approval request; follower and proposer get the approval, the approving teacher does not; CSE 1-1 calendar shows the EEE 1108 deadline with room, link and hub path; EEE calendar does not |
| **Frontend (Vitest)** | `demoProjectHubSource.test.ts` (5), `ProjectHubPage.test.tsx` (4), Campus Pulse Phase 7 (3) | `/course-projects`, `/campus-pulse` | PASS | My Batch default with cross-department card and links; CR proposes cross-department project; teacher approves and history records it; CR reschedules and posts links; student read-only; CR notice composer locked to own department; staff targeting; All Notices |
| **Automated CI (Phase 7)** | `ci.yml` run [46366226329](https://github.com/KUETcord/KUETcord/actions/runs/46366226329), smoke run [46366226320](https://github.com/KUETcord/KUETcord/actions/runs/46366226320) | Backend, frontend, Docker, PR title, smoke | PASS | Backend: `Tests run: 258, Failures: 0, Errors: 0, Skipped: 0` plus 18 failsafe ITs; frontend `Test Files 36 passed (36)`; `Collaboration smoke test passed: 19 checks` |
| **Automated CI (Week 6)** | `ci.yml` run [46186459794](https://github.com/KUETcord/KUETcord/actions/runs/46186459794) | Backend, frontend, Docker | PASS | Backend: `Tests run: 230, Failures: 0, Errors: 0, Skipped: 0` plus 16 failsafe ITs; frontend `Test Files 34 passed (34)` |

---

## 6. Architectural Decision Records (ADRs) Authored

- **ADR-007:** Explicit Boundary Separation between CT Hub (Academic) and Contest & Challenge Board (Opportunities).
- **ADR-008:** Adoption of `@dnd-kit/core` over HTML5 Drag-and-Drop for Accessible and Responsive Kanban Boards.
- **ADR-009:** Application of Strategy Pattern for Dynamic Opportunity Ranking without Query Fragmentation.
  - *Context:* students switch between "Nearest Deadline" and "Recently Published", and a relevance ranking is planned.
  - *Decision:* one `OpportunityRankingStrategy` bean per rule, chosen by key through `OpportunityRankingStrategyResolver`. Filtering stays in SQL (`Specification`s); ordering happens in Java over a bounded 500-row window.
  - *Consequences:* each rule is a pure class tested without Spring or a database, and adding a rule touches no existing code. The trade-off is the window: if more than 500 listings match, the response reports `truncated: true` and the client narrows its filters. A campus board stays far below that.
- **ADR-010:** Optimistic Locking with a Client-Supplied `expectedVersion` for Kanban Cards.
  - *Context:* teammates drag and re-assign the same cards during a hackathon. Last-write-wins silently loses an assignee or a status change; pessimistic `SELECT ... FOR UPDATE` would hold row locks across user think-time and does not fit stateless REST.
  - *Decision:* `@Version` on `project_tasks` and `playgrounds`. Every `PATCH` / `DELETE` must send the version the client last saw; a mismatch is rejected before any change, and a true race is caught by the versioned `UPDATE`. Both become `409 Conflict`.
  - *Consequences:* no locks are held between requests and no write is lost. The cost is that a client must reload and retry on 409, which the Week 4 UI handles with a reload banner. Making `expectedVersion` mandatory (400 when missing) means no client can opt out by accident.
- **ADR-011:** Collaboration Notifications through the Transactional Outbox, Emitted Exactly Once.
  - *Context:* assigning a card, reaching a milestone and scheduling a study session must notify people. Sending from the request thread (or a post-commit listener) can lose the notification if the process dies after commit, or send one for a change that rolled back.
  - *Decision:* write the event to `outbox_events` in the same transaction as the change, through `@Transactional(propagation = MANDATORY)` emitters that cannot run on their own. Events that could be triggered twice by a race (milestone completion) are guarded by a conditional `UPDATE ... WHERE status = 'PENDING'`, and an event is written only when that statement changed a row.
  - *Consequences:* a notification exists if and only if its change committed, and Member B's worker can deliver it later with retries. Payloads include `recipientIds` so the worker does not re-query membership. Rows stay `PENDING` until Member B's notification worker picks them up (the `idx_outbox_poll` index and retry columns from V5 are already in place for it).
- **ADR-012:** Team Chats on the Shared Conversation Engine, with Access Derived from Team Membership.
  - *Context:* playgrounds and study circles need chat. A second chat stack would duplicate Member B's history, STOMP, typing and notifications. Copying members into `conversation_members` and using them for access would let chat access drift from the board when people join, leave or change role.
  - *Decision:* one `PLAYGROUND` / `STUDY_CIRCLE` conversation per team, created on first open under a row lock and linked through the team's `conversation_id`. Access is decided by `TeamChatAccessResolver` from team roles. `conversation_members` is only a projection, synced on open, invite and join, for Member B's list and notifications.
  - *Consequences:* no messaging code changed, and roles (VIEWER read-only, archived frozen) apply to chat the moment they change on the board. Projection rows are refreshed on the next open or membership change; until then a removed member can still receive a notification preview. That window is acceptable for the demo, and an event-driven sync would close it.
- **ADR-013:** Academic Projects Target a Student Batch, Not a Course Department.
  - *Context:* KUET students regularly take sessional projects offered by another department (CSE 1-1 in EEE 1108). Filtering by the course's department hides those projects from the students who must do them. Letting CRs post for any department would let one batch's CR edit another's deadlines.
  - *Decision:* every project stores `target_department` (NOT NULL) and `target_year_term`. Hub, calendar and notifications filter on these, falling back to the course's Year-Term only when unset. `AcademicActor` lets a CR pick any course but only target their own department, in both Project Hub and Campus Pulse. Staff may target any department.
  - *Consequences:* a batch sees exactly its projects whichever department teaches them, shown with a Cross-Dept badge. It matches Member A's V19 rule for CT Hub, so the Academic Calendar is consistent across hubs. The cost is one extra column and index per hub table, plus a CR who has not set their department cannot post until they do.
- **Design patterns:** see [DESIGN_PATTERNS_MEMBER_C.md](./DESIGN_PATTERNS_MEMBER_C.md).

---

## 7. Personal Viva & Demo Script

> **Preview mode is local-only.** The fixture-backed preview (one-click Student / CR / Teacher / Admin roles, "Preview: simulate a teammate edit") runs under `npm run dev`, but production builds turn it off (`frontend/src/lib/demoMode.ts`). On the live site sign in with real accounts; for an offline viva, run the frontend locally or deploy a Vercel Preview with `VITE_ENABLE_DEMO_MODE=true`.

1. **Step 1:** Open the Contest & Challenge Board. Toggle ranking strategy from `"Nearest Deadline"` to `"Recently Published"` $\rightarrow$ demonstrate dynamic sorting.
2. **Step 2:** Open a hackathon listing, click `"Bookmark"` $\rightarrow$ observe toast confirmation.
3. **Step 3:** Click `"Create Playground from Contest"` $\rightarrow$ show seamless creation of a new team workspace linked to the hackathon.
4. **Step 4:** Navigate to the Kanban board, create a new task `"Implement WebSockets"`, assign a teammate $\rightarrow$ observe assignee avatar.
5. **Step 5 (Concurrency Demo):** Open two browser tabs on the same Kanban board. In Tab 1, move the task to `DONE`. In Tab 2, attempt moving the task to `REVIEW` with an older version $\rightarrow$ show HTTP 409 conflict banner prompting reload. *(Without a backend: in preview mode click "Preview: simulate a teammate edit", then move that card.)*
6. **Step 6:** Open Study Circles, schedule a 90-minute session, and start the Pomodoro countdown timer.
   - The session's calendar card appears on the hub.
   - Ticking a revision topic moves the progress bar at once.
   - In preview mode, open "Design Patterns Case Drill" to show the Join prompt that guards members-only content.
7. **Step 7:** Open Campus Pulse and filter by Department. Switch the preview role to Teacher to show the staff-only composer.
8. **Step 8 (Performance):** open the `load-kanban.yml` run summary (board p95 5.83 ms at 40 VUs) and the `[query-plan]` lines in the CI backend log.
9. **Step 9 (Integration, signed in):** on the playground from Step 3, click **Invite teammate**, invite a classmate, then assign them the card. Their bell shows "You were assigned …". Click **Team chat** to land in Core Messaging on the team's conversation; their reply notifies you.
10. **Step 10 (Smoke):** show the "Collaboration smoke test" section of the `load-kanban.yml` run summary: 19 checks from health to the inbox.
11. **Step 11 (Phase 7, preview mode as the CR):** open Project Hub.
    - **My Batch (3-2 · CSE)** shows the EEE 3110 project with a **Cross-Dept** badge.
    - Propose a project for EEE 3110. The department is locked to CSE.
    - Switch to Teacher and **Approve** the shortest-path project. The history shows it.
    - Open Campus Pulse: the **CR Notice** for CSE 3-2 is on top, and **All Notices** reveals the EEE 3-1 notice.

