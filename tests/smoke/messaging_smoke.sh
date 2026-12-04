#!/usr/bin/env bash
# KUETcord messaging + notification smoke test (Member B, Week 6 Day 5).
#
# Walks the messaging demo path over plain HTTP against a running backend and fails on the first broken step:
# health -> sign in -> WebSocket endpoint -> people search -> create group DM -> history -> /sync ->
# presence snapshot -> Notify/Mute (read, mute 1 h, list) -> inbox -> unread count -> mark all read.
# Live STOMP delivery itself is covered by JourneyDEAcceptanceIT; this script proves the deployed wiring.
#
# Usage:
#   SMOKE_EMAIL=... SMOKE_PASSWORD=... SMOKE_SEARCH=<prefix matching 2+ other users> tests/smoke/messaging_smoke.sh http://localhost:8080
#   SMOKE_TOKEN=<jwt> tests/smoke/messaging_smoke.sh https://<staging-host>
# Requires curl and jq. Creates one group DM named "smoke <timestamp>".
set -euo pipefail

BASE="${1:-${SMOKE_BASE_URL:-http://localhost:8080}}"
API="$BASE/api/v1"
STAMP="smoke $(date -u +%Y%m%dT%H%M%SZ)"
SEARCH="${SMOKE_SEARCH:-k6}"
STEP=0
BODY_FILE="$(mktemp)"
trap 'rm -f "$BODY_FILE"' EXIT

pass() { STEP=$((STEP + 1)); printf 'PASS %2d  %s\n' "$STEP" "$1"; }
fail() { printf 'FAIL     %s\n' "$1" >&2; exit 1; }

# call METHOD PATH [JSON]  -> sets $CODE and $BODY
call() {
  local method="$1" path="$2" data="${3:-}"
  local args=(-s -o "$BODY_FILE" -w '%{http_code}' -X "$method" "$API$path" -H "Authorization: Bearer $TOKEN")
  [ -n "$data" ] && args+=(-H 'Content-Type: application/json' -d "$data")
  CODE=$(curl "${args[@]}")
  BODY=$(cat "$BODY_FILE")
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
  : "${SMOKE_EMAIL:?set SMOKE_EMAIL and SMOKE_PASSWORD, or SMOKE_TOKEN}"
  login=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
    -d "$(jq -n --arg e "$SMOKE_EMAIL" --arg p "$SMOKE_PASSWORD" '{email: $e, password: $p}')")
  TOKEN=$(echo "$login" | jq -r '.data.accessToken // empty')
  [ -n "$TOKEN" ] || fail "sign in: $login"
fi
pass "signed in"

info=$(curl -s "$BASE/ws/info" || true)
echo "$info" | jq -e '.websocket == true' > /dev/null || fail "SockJS /ws/info: $info"
pass "STOMP endpoint /ws is up (websocket transport enabled)"

call GET "/users/search?q=$SEARCH&limit=5"; expect 200 "people search '$SEARCH'"
MEMBERS=$(echo "$BODY" | jq -c '[.data[].id][:2]')
[ "$(echo "$MEMBERS" | jq length)" = 2 ] || fail "people search must find 2 other users, got $BODY"
echo "$BODY" | jq -e '[.data[] | has("email")] | any | not' > /dev/null || fail "search leaked e-mail addresses"
pass "search returns 2 people and no e-mail addresses"

call POST /conversations/group "$(jq -n --arg t "$STAMP" --argjson m "$MEMBERS" '{title: $t, memberIds: $m}')"
expect 201 "create group DM"
CID=$(echo "$BODY" | jq -r '.data.id')
ME=$(echo "$BODY" | jq -r '.data.members[] | select(.groupRole == "GROUP_OWNER") | .userId')

call GET "/conversations/$CID/messages?limit=30"; expect 200 "message history (keyset page)"
echo "$BODY" | jq -e '.data.messages | length == 0' > /dev/null || fail "new group should have no messages: $BODY"

call GET "/conversations/$CID/sync?afterMessageId=0"; expect 200 "reconnect /sync"
echo "$BODY" | jq -e '.data.hasMore == false' > /dev/null || fail "sync: $BODY"

call GET /conversations; expect 200 "conversation list"
echo "$BODY" | jq -e --argjson c "$CID" '[.data[].id] | index($c) != null' > /dev/null || fail "group missing from list"

call GET "/users/presence?ids=$ME"; expect 200 "presence snapshot"

call GET "/conversations/$CID/notification-preference"; expect 200 "read Notify/Mute"
echo "$BODY" | jq -e '.data.explicit == false and .data.effectiveMode == "ALL_MESSAGES"' > /dev/null || fail "default preference: $BODY"
UNTIL=$(date -u -d '+1 hour' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v+1H +%Y-%m-%dT%H:%M:%SZ)
call PUT "/conversations/$CID/notification-preference" "{\"mode\":\"MUTED\",\"muteUntil\":\"$UNTIL\"}"
expect 200 "mute for 1 hour"
echo "$BODY" | jq -e '.data.effectiveMode == "MUTED"' > /dev/null || fail "mute not applied: $BODY"
call GET /notifications/preferences; expect 200 "list my preferences"
echo "$BODY" | jq -e --argjson c "$CID" '[.data[].conversationId] | index($c) != null' > /dev/null || fail "preference missing: $BODY"
call PUT "/conversations/$CID/notification-preference" '{"mode":"ALL_MESSAGES","muteUntil":"2000-01-01T00:00:00Z"}'
expect 400 "muteUntil without MUTED is rejected"

call GET "/notifications?limit=20"; expect 200 "notification inbox"
call GET /notifications/unread-count; expect 200 "unread badge count"
call POST /notifications/read-all; expect 200 "mark all read"
echo "$BODY" | jq -e '.data.unreadCount == 0' > /dev/null || fail "read-all: $BODY"

echo "All $STEP messaging smoke checks passed against $BASE"
