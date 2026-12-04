#!/usr/bin/env bash
# KUETcord collaboration smoke test (Member C, Week 6 Day 5).
#
# Walks the demo's Journey B over plain HTTP against a running backend and fails on the first broken step:
# health -> sign in -> contest board -> playground -> Kanban card -> stale write 409 -> versioned move ->
# team chat (created once, then reused) -> chat history -> study circle chat -> Campus Pulse -> inbox,
# plus Phase 7: batch-scoped Pulse and Project Hub reads, the propose role gate, and calendar PROJECT items.
#
# Usage:
#   SMOKE_EMAIL=... SMOKE_PASSWORD=... tests/smoke/collab_smoke.sh http://localhost:8080
#   SMOKE_TOKEN=<jwt> tests/smoke/collab_smoke.sh https://<staging-host>
# Requires curl and jq. Creates one playground and one study circle named "smoke <timestamp>".
set -euo pipefail

BASE="${1:-${SMOKE_BASE_URL:-http://localhost:8080}}"
API="$BASE/api/v1"
STAMP="smoke $(date -u +%Y%m%dT%H%M%SZ)"
STEP=0

pass() { STEP=$((STEP + 1)); printf 'PASS %2d  %s\n' "$STEP" "$1"; }
fail() { printf 'FAIL     %s\n' "$1" >&2; exit 1; }

# call METHOD PATH [JSON]  -> sets $CODE and $BODY
call() {
  local method="$1" path="$2" data="${3:-}"
  local args=(-s -o /tmp/smoke_body -w '%{http_code}' -X "$method" "$API$path" -H "Authorization: Bearer $TOKEN")
  [ -n "$data" ] && args+=(-H 'Content-Type: application/json' -d "$data")
  CODE=$(curl "${args[@]}")
  BODY=$(cat /tmp/smoke_body)
}

expect() { # expect CODE description
  [ "$CODE" = "$1" ] || fail "$2: expected HTTP $1, got $CODE: $BODY"
  pass "$2 ($CODE)"
}

health=$(curl -s "$BASE/actuator/health" || true)
echo "$health" | jq -e '.status == "UP"' > /dev/null || fail "actuator health: $health"
pass "actuator health is UP"

TOKEN="${SMOKE_TOKEN:-}"
if [ -z "$TOKEN" ]; then
  [ -n "${SMOKE_EMAIL:-}" ] && [ -n "${SMOKE_PASSWORD:-}" ] || fail "set SMOKE_TOKEN or SMOKE_EMAIL and SMOKE_PASSWORD"
  login=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
    -d "$(jq -n --arg e "$SMOKE_EMAIL" --arg p "$SMOKE_PASSWORD" '{email: $e, password: $p}')")
  TOKEN=$(echo "$login" | jq -r '.data.accessToken // empty')
  [ -n "$TOKEN" ] || fail "sign in: $login"
fi
pass "signed in"

call GET "/opportunities?strategy=deadline&size=5"
expect 200 "contest board (DeadlineFirst ranking)"

call POST /playgrounds "$(jq -n --arg t "$STAMP" '{title: $t, visibility: "PRIVATE"}')"
expect 201 "create playground"
PG=$(echo "$BODY" | jq -r '.data.id')

call POST "/playgrounds/$PG/tasks" '{"title": "Smoke card", "status": "TODO", "priority": "HIGH"}'
expect 201 "create Kanban card"
TASK=$(echo "$BODY" | jq -r '.data.id')
VERSION=$(echo "$BODY" | jq -r '.data.version')

call PATCH "/playgrounds/$PG/tasks/$TASK" "$(jq -n --argjson v $((VERSION + 7)) '{status: "DONE", expectedVersion: $v}')"
expect 409 "stale expectedVersion is refused (optimistic locking)"

call PATCH "/playgrounds/$PG/tasks/$TASK" "$(jq -n --argjson v "$VERSION" '{status: "IN_PROGRESS", expectedVersion: $v}')"
expect 200 "versioned move"
[ "$(echo "$BODY" | jq -r '.data.version')" = "$((VERSION + 1))" ] || fail "version did not bump: $BODY"

call GET "/playgrounds/$PG/tasks"
expect 200 "board read"
[ "$(echo "$BODY" | jq -r '.data.columns[2].tasks[0].title')" = "Smoke card" ] || fail "card not in IN_PROGRESS: $BODY"

call POST "/playgrounds/$PG/chat"
expect 201 "team chat created on first open"
CID=$(echo "$BODY" | jq -r '.data.conversationId')
call POST "/playgrounds/$PG/chat"
expect 200 "team chat reused on second open"
[ "$(echo "$BODY" | jq -r '.data.conversationId')" = "$CID" ] || fail "second open returned another conversation: $BODY"

call GET "/conversations/$CID/messages"
expect 200 "team chat history through Member B's engine"

call POST /study-circles "$(jq -n --arg n "$STAMP" '{name: $n}')"
expect 201 "create study circle"
CIRCLE=$(echo "$BODY" | jq -r '.data.id')
call POST "/study-circles/$CIRCLE/chat"
expect 201 "study circle chat created"

call GET "/announcements?size=5"
expect 200 "Campus Pulse feed"

# Phase 7: batch-scoped reads, and the role gate on proposing a course project (the smoke user is a student).
call GET "/announcements?department=CSE&yearTerm=3-1&size=5"
expect 200 "Campus Pulse My Batch scope (CSE 3-1)"

call GET "/course-projects?department=CSE&yearTerm=3-1"
expect 200 "Project Hub batch listing"

call POST /course-projects '{"courseOfferingId": 1, "teacherId": 1, "title": "Smoke", "dueAt": "2099-01-01T00:00:00Z"}'
expect 403 "students cannot propose course projects"

call GET "/calendar/events?types=PROJECT&department=CSE&yearTerm=3-1"
expect 200 "Academic Calendar PROJECT items"

call GET /notifications
expect 200 "notification inbox"

echo "Collaboration smoke test passed: $STEP checks against $BASE"
