#!/usr/bin/env bash
set -euo pipefail

BACKEND_URL="${1:-${BACKEND_URL:-http://localhost:8081}}"
FRONTEND_URL="${2:-${FRONTEND_URL:-http://localhost:5173}}"
ORIGIN_HEADER="${ORIGIN_HEADER:-https://kuetcord.vercel.app}"

BACKEND_URL="${BACKEND_URL%/}"
FRONTEND_URL="${FRONTEND_URL%/}"

PASS=0
FAIL=0

check_result() {
  local name="$1"
  local ok="$2"
  local detail="$3"
  if [[ "$ok" == "1" ]]; then
    echo "[PASS] ${name} (${detail})"
    PASS=$((PASS + 1))
  else
    echo "[FAIL] ${name} (${detail})"
    FAIL=$((FAIL + 1))
  fi
}

echo "=== KUETcord Production Smoke Suite ==="
echo "Backend : ${BACKEND_URL}"
echo "Frontend: ${FRONTEND_URL}"
echo ""

# 1. Backend /actuator/health -> 200 and UP
health_body="$(mktemp)"
health_code="$(curl -sS -o "$health_body" -w '%{http_code}' "${BACKEND_URL}/actuator/health" || echo "000")"
if [[ "$health_code" == "200" ]] && grep -q '"status"[[:space:]]*:[[:space:]]*"UP"' "$health_body"; then
  check_result "GET /actuator/health" 1 "HTTP ${health_code}, status=UP"
else
  check_result "GET /actuator/health" 0 "HTTP ${health_code}, body=$(cat "$health_body")"
fi
rm -f "$health_body"

# 2. Backend /actuator/prometheus -> 200 and metrics payload
prom_body="$(mktemp)"
prom_code="$(curl -sS -o "$prom_body" -w '%{http_code}' "${BACKEND_URL}/actuator/prometheus" || echo "000")"
if [[ "$prom_code" == "200" ]] && grep -q 'jvm_' "$prom_body"; then
  check_result "GET /actuator/prometheus" 1 "HTTP ${prom_code}, jvm_ metrics present"
else
  check_result "GET /actuator/prometheus" 0 "HTTP ${prom_code}"
fi
rm -f "$prom_body"

# 3. Backend CORS preflight on /api/v1/auth/login
cors_headers="$(mktemp)"
cors_code="$(curl -sS -X OPTIONS \
  -H "Origin: ${ORIGIN_HEADER}" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: Content-Type,Authorization" \
  -D "$cors_headers" -o /dev/null -w '%{http_code}' \
  "${BACKEND_URL}/api/v1/auth/login" || echo "000")"
if [[ "$cors_code" == "200" || "$cors_code" == "204" ]] && grep -iq "access-control-allow-origin:.*${ORIGIN_HEADER}" "$cors_headers"; then
  check_result "OPTIONS /api/v1/auth/login CORS" 1 "HTTP ${cors_code}, ACAO=${ORIGIN_HEADER}"
else
  check_result "OPTIONS /api/v1/auth/login CORS" 0 "HTTP ${cors_code}"
fi
rm -f "$cors_headers"

# 4. Unauthenticated /api/v1/me -> 401 or 403
me_code="$(curl -sS -o /dev/null -w '%{http_code}' "${BACKEND_URL}/api/v1/me" || echo "000")"
if [[ "$me_code" == "401" || "$me_code" == "403" ]]; then
  check_result "GET /api/v1/me (unauthenticated)" 1 "HTTP ${me_code}"
else
  check_result "GET /api/v1/me (unauthenticated)" 0 "expected 401/403, got HTTP ${me_code}"
fi

# 5. Frontend SPA routes -> HTTP 200
SPA_ROUTES=(
  "/"
  "/auth"
  "/ct-hub"
  "/term-hub"
  "/labtest-hub"
  "/quiz-hub"
  "/assignments"
  "/presentations"
  "/course-projects"
  "/calendar"
  "/chat"
  "/account"
)

for route in "${SPA_ROUTES[@]}"; do
  route_code="$(curl -sS -L -o /dev/null -w '%{http_code}' "${FRONTEND_URL}${route}" || echo "000")"
  if [[ "$route_code" == "200" ]]; then
    check_result "GET ${route} (SPA)" 1 "HTTP ${route_code}"
  else
    check_result "GET ${route} (SPA)" 0 "expected 200, got HTTP ${route_code}"
  fi
done

echo ""
echo "=== Summary: ${PASS} passed, ${FAIL} failed ==="
if [[ "$FAIL" -gt 0 ]]; then
  exit 1
fi
