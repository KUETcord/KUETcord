import http from 'k6/http';
import { check, fail, group, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

/**
 * KUETcord k6 load test: chat history, reconnect catch-up and the notification inbox
 * (Member B, Week 5, 50 concurrent VUs).
 *
 * Every VU behaves like a student with the chat page open:
 *   - 55% scroll history:  GET /conversations/{id}/messages?limit=30, then 2 older pages by keyset cursor
 *                          (idx (conversation_id, id DESC); page 3 must be as fast as page 1, no OFFSET)
 *   - 15% reconnect:       GET /conversations/{id}/sync?afterMessageId=<random point>&limit=50
 *   - 25% open the bell:   GET /notifications?limit=20 + GET /notifications/unread-count
 *   -  5% conversation list: GET /conversations (unread counts from one GROUP BY)
 *
 * SLA (MEMBER_B_IMPLEMENTATION_PLAN.md Week 5): p95 < 120 ms for history and inbox reads under 50 VUs,
 * < 1% failed requests, 0 server errors.
 *
 * Data: sending happens over STOMP only (5 frames/s per session), so history is seeded with SQL.
 * .github/workflows/load-chat.yml does this; locally:
 *   1. create a group DM through the UI or POST /api/v1/conversations/group
 *   2. INSERT a few thousand rows into messages for it (see load-chat.yml)
 *   3. k6 run -e CONVERSATION_ID=<id> -e TEST_EMAIL=<member email> -e TEST_PASSWORD=<pw> tests/load/k6_chat_pagination.js
 */

const VUS = 50;

export const options = {
  stages: [
    { duration: '15s', target: 20 },
    { duration: '45s', target: VUS },
    { duration: '15s', target: 0 },
  ],
  thresholds: {
    'http_req_duration{op:history}': ['p(95)<120'],
    'http_req_duration{op:history_deep}': ['p(95)<120'],
    'http_req_duration{op:sync}': ['p(95)<120'],
    'http_req_duration{op:inbox}': ['p(95)<120'],
    'http_req_duration{op:unread}': ['p(95)<60'],
    http_req_failed: ['rate<0.01'],
    chat_server_errors: ['count==0'],
    checks: ['rate>0.99'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080/api/v1';
const TEST_EMAIL = __ENV.TEST_EMAIL || 'student.1907001@stud.kuet.ac.bd';
const TEST_PASSWORD = __ENV.TEST_PASSWORD || 'Password123!';
const CONVERSATION_ID = Number(__ENV.CONVERSATION_ID || 0);

const serverErrors = new Counter('chat_server_errors');
const pageGaps = new Counter('chat_page_gaps');
const pageSize = new Trend('chat_page_size');

function headers(token) {
  return { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } };
}

function dataOf(res) {
  const body = res.json();
  return body && body.data;
}

function track(res) {
  if (res.status >= 500) serverErrors.add(1);
}

export function setup() {
  if (!CONVERSATION_ID) {
    fail('Set -e CONVERSATION_ID=<group DM with seeded history>. See the header of this script or load-chat.yml.');
  }
  let token = __ENV.JWT_TOKEN;
  if (!token) {
    const res = http.post(`${BASE_URL}/auth/login`, JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
      { headers: { 'Content-Type': 'application/json' } });
    token = res.status === 200 ? dataOf(res).accessToken : null;
    if (!token) fail(`k6 setup login failed (status ${res.status}).`);
  }

  const first = http.get(`${BASE_URL}/conversations/${CONVERSATION_ID}/messages?limit=1`, headers(token));
  if (first.status !== 200 || dataOf(first).messages.length === 0) {
    fail(`conversation ${CONVERSATION_ID} is not readable or has no messages (status ${first.status}).`);
  }
  return { token, newestId: dataOf(first).messages[0].id };
}

function scrollHistory(data, params) {
  const base = `${BASE_URL}/conversations/${CONVERSATION_ID}/messages?limit=30`;
  let res = http.get(base, { ...params, tags: { op: 'history' } });
  track(res);
  if (!check(res, { 'history 200': (r) => r.status === 200 })) return;

  let page = dataOf(res);
  pageSize.add(page.messages.length);
  for (let i = 0; i < 2 && page.hasMore; i += 1) {
    const oldestSeen = page.messages[0].id;
    res = http.get(`${base}&cursor=${page.nextCursor}`, { ...params, tags: { op: 'history_deep' } });
    track(res);
    if (!check(res, { 'older page 200': (r) => r.status === 200 })) return;
    page = dataOf(res);
    const newestOnPage = page.messages[page.messages.length - 1].id;
    // Keyset contract: every older page ends strictly before the previous page began.
    if (!(newestOnPage < oldestSeen)) pageGaps.add(1);
    check(page, { 'pages are contiguous and chronological': () => newestOnPage < oldestSeen });
  }
}

function reconnectCatchUp(data, params) {
  const after = Math.max(0, data.newestId - 1 - Math.floor(Math.random() * 300));
  const res = http.get(`${BASE_URL}/conversations/${CONVERSATION_ID}/sync?afterMessageId=${after}&limit=50`,
    { ...params, tags: { op: 'sync' } });
  track(res);
  check(res, {
    'sync 200': (r) => r.status === 200,
    'sync returns only newer messages': (r) => r.status === 200 && dataOf(r).missedMessages.every((m) => m.id > after),
  });
}

function openBell(params) {
  const inbox = http.get(`${BASE_URL}/notifications?limit=20`, { ...params, tags: { op: 'inbox' } });
  track(inbox);
  check(inbox, { 'inbox 200': (r) => r.status === 200 });
  const unread = http.get(`${BASE_URL}/notifications/unread-count`, { ...params, tags: { op: 'unread' } });
  track(unread);
  check(unread, { 'unread-count 200': (r) => r.status === 200 });
}

function listConversations(params) {
  const res = http.get(`${BASE_URL}/conversations`, { ...params, tags: { op: 'list' } });
  track(res);
  check(res, { 'conversation list 200': (r) => r.status === 200 });
}

export default function (data) {
  const params = headers(data.token);
  const roll = Math.random();
  if (roll < 0.55) group('scroll history', () => scrollHistory(data, params));
  else if (roll < 0.7) group('reconnect catch-up', () => reconnectCatchUp(data, params));
  else if (roll < 0.95) group('open notification bell', () => openBell(params));
  else group('conversation list', () => listConversations(params));
  sleep(0.5);
}
