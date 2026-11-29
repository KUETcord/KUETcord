package com.kuetcord.messaging;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.messaging.websocket.WebSocketConfig;
import com.kuetcord.notifications.outbox.OutboxProcessor;
import com.kuetcord.support.MessagingTestUsers;
import com.kuetcord.support.MessagingTestUsers.TestUser;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.messaging.converter.ByteArrayMessageConverter;
import org.springframework.messaging.converter.CompositeMessageConverter;
import org.springframework.messaging.converter.MappingJackson2MessageConverter;
import org.springframework.messaging.converter.StringMessageConverter;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.messaging.simp.user.SimpUserRegistry;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

import java.lang.reflect.Type;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Week 6 Day 3: the presentation's Journeys D and E as one automated rehearsal, over real HTTP and
 * real STOMP sockets with real commits (nothing mocked, nothing rolled back).
 * <pre>
 *  D  three students, a group DM created over REST, live messages over STOMP with RECEIPT-after-commit
 *  E  Carol mutes; Bob's network drops; Alice keeps talking; Bob reconnects and /sync restores exactly
 *     what he missed; a retried frame stays one row; Carol's unread count grows but she gets no
 *     notification, while Bob's inbox and live queue get every message
 * </pre>
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(MessagingTestUsers.class)
class JourneyDEAcceptanceIT {

    private static final long TIMEOUT_S = 5;

    @LocalServerPort
    private int port;

    @Autowired
    private MessagingTestUsers users;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private OutboxProcessor outboxProcessor;

    @Autowired
    private SimpUserRegistry userRegistry;

    @Autowired
    private RateLimitingFilter rateLimitingFilter;

    private final HttpClient http = HttpClient.newHttpClient();
    private ThreadPoolTaskScheduler clientScheduler;
    private WebSocketStompClient stompClient;

    @BeforeEach
    void setUp() {
        rateLimitingFilter.clearBuckets();
        outboxProcessor.drainAll(); // start from an empty queue, whatever earlier suites left behind
        clientScheduler = new ThreadPoolTaskScheduler();
        clientScheduler.setPoolSize(2);
        clientScheduler.initialize();
        MappingJackson2MessageConverter json = new MappingJackson2MessageConverter();
        json.setObjectMapper(objectMapper);
        stompClient = new WebSocketStompClient(new StandardWebSocketClient());
        stompClient.setMessageConverter(new CompositeMessageConverter(
                List.of(new StringMessageConverter(), new ByteArrayMessageConverter(), json)));
        stompClient.setTaskScheduler(clientScheduler);
        stompClient.setDefaultHeartbeat(new long[]{WebSocketConfig.HEARTBEAT_MS, WebSocketConfig.HEARTBEAT_MS});
        stompClient.setReceiptTimeLimit(TimeUnit.SECONDS.toMillis(TIMEOUT_S));
    }

    @AfterEach
    void tearDown() {
        stompClient.stop();
        clientScheduler.shutdown();
    }

    @Test
    @DisplayName("Journeys D+E: live group chat, mute, network drop, /sync catch-up, idempotent retry, mute isolation")
    void presentationRehearsal() throws Exception {
        TestUser alice = users.verifiedStudent("Alice Journey");
        TestUser bob = users.verifiedStudent("Bob Journey");
        TestUser carol = users.verifiedStudent("Carol Journey");

        // --- Journey D: create the group over REST, everyone connects ---------------------------------
        JsonNode created = call(alice, "POST", "/api/v1/conversations/group",
                Map.of("title", "Viva rehearsal", "memberIds", List.of(bob.id(), carol.id())), 201);
        long groupId = created.at("/data/id").asLong();
        String topic = "/topic/conversations/" + groupId;

        Client aliceClient = connect(alice);
        Client bobClient = connect(bob);
        Client carolClient = connect(carol);
        BlockingQueue<Map<String, Object>> bobLive = subscribe(bobClient, bob, topic);
        BlockingQueue<Map<String, Object>> carolLive = subscribe(carolClient, carol, topic);
        BlockingQueue<Map<String, Object>> carolPushes = subscribe(carolClient, carol, "/user/queue/notifications");

        long m1 = sendAndReceive(aliceClient, groupId, "Slides are final, rehearsal at 4", UUID.randomUUID().toString(), bobLive);
        Map<String, Object> carolCopy = carolLive.poll(TIMEOUT_S, TimeUnit.SECONDS);
        assertNotNull(carolCopy, "Carol sees the message live, no refresh");
        assertEquals(m1, ((Number) carolCopy.get("id")).longValue());
        // The background worker (1 s poll in production) handles m1 before anyone touches a setting.
        outboxProcessor.drainAll();
        Map<String, Object> beforeMute = carolPushes.poll(TIMEOUT_S, TimeUnit.SECONDS);
        assertNotNull(beforeMute, "before muting, Carol is notified live");
        assertEquals("Alice Journey in Viva rehearsal", beforeMute.get("title"));

        // --- Journey E: Carol mutes; Bob's network drops ----------------------------------------------
        call(carol, "PUT", "/api/v1/conversations/" + groupId + "/notification-preference", Map.of("mode", "MUTED"), 200);
        bobClient.session.disconnect();

        String retriedKey = UUID.randomUUID().toString();
        long m2 = sendAndReceive(aliceClient, groupId, "Room changed to 304", UUID.randomUUID().toString(), carolLive);
        long m3 = sendAndReceive(aliceClient, groupId, "Bring the HDMI adapter", retriedKey, carolLive);
        // Alice's client times out and retries the same frame: ACKed, not stored or broadcast twice.
        assertTrue(sendWithReceipt(aliceClient, groupId, "Bring the HDMI adapter", retriedKey));
        assertNull(carolLive.poll(1, TimeUnit.SECONDS), "a retried frame is not re-broadcast");
        assertEquals(1, jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM messages WHERE conversation_id = ? AND idempotency_key = ?", Integer.class, groupId, retriedKey));

        // --- Bob reconnects and catches up from his last confirmed message ----------------------------
        Client bobAgain = connect(bob);
        BlockingQueue<Map<String, Object>> bobPushes = subscribe(bobAgain, bob, "/user/queue/notifications");
        JsonNode sync = call(bob, "GET", "/api/v1/conversations/" + groupId + "/sync?afterMessageId=" + m1, null, 200);
        List<Long> recovered = new ArrayList<>();
        sync.at("/data/missedMessages").forEach(m -> recovered.add(m.get("id").asLong()));
        assertEquals(List.of(m2, m3), recovered, "exactly the two missed messages, in order, no duplicates");
        assertEquals(false, sync.at("/data/hasMore").asBoolean());

        // --- Notifications: the worker runs; mute isolation holds -------------------------------------
        outboxProcessor.drainAll();

        List<Map<String, Object>> bobLivePushes = new ArrayList<>();
        Map<String, Object> push;
        while ((push = bobPushes.poll(bobLivePushes.size() < 2 ? TIMEOUT_S : 0, TimeUnit.SECONDS)) != null) {
            bobLivePushes.add(push);
        }
        assertEquals(2, bobLivePushes.size(), "Bob's new socket gets live pushes for the two messages he missed");
        assertEquals(3, count("SELECT COUNT(*) FROM notifications WHERE recipient_id = ? AND target_id = ?", bob.id(), groupId),
                "and his inbox holds all three, including m1 from before the drop");

        assertNull(carolPushes.poll(1, TimeUnit.SECONDS), "muted: no live push for Carol");
        assertEquals(1, count("SELECT COUNT(*) FROM notifications WHERE recipient_id = ? AND target_id = ?", carol.id(), groupId),
                "only m1, sent before she muted");
        JsonNode carolList = call(carol, "GET", "/api/v1/conversations", null, 200);
        long carolUnread = -1;
        for (JsonNode conversation : carolList.get("data")) {
            if (conversation.get("id").asLong() == groupId) {
                carolUnread = conversation.get("unreadCount").asLong();
            }
        }
        assertEquals(3, carolUnread, "muting silences notifications but never hides unread messages");

        aliceClient.session.disconnect();
        bobAgain.session.disconnect();
        carolClient.session.disconnect();
    }

    // ----------------------------------------------------------------- helpers

    private long sendAndReceive(Client sender, long groupId, String content, String key,
                                BlockingQueue<Map<String, Object>> observer) throws InterruptedException {
        assertTrue(sendWithReceipt(sender, groupId, content, key), "RECEIPT after commit");
        Map<String, Object> delivered = observer.poll(TIMEOUT_S, TimeUnit.SECONDS);
        assertNotNull(delivered, "broadcast for: " + content);
        assertEquals(content, delivered.get("content"));
        return ((Number) delivered.get("id")).longValue();
    }

    private boolean sendWithReceipt(Client client, long groupId, String content, String key) throws InterruptedException {
        StompHeaders headers = new StompHeaders();
        headers.setDestination("/app/conversations/" + groupId + "/messages");
        headers.setReceipt("msg-" + UUID.randomUUID());
        CountDownLatch receipt = new CountDownLatch(1);
        client.session.send(headers, Map.of("content", content, "idempotencyKey", key)).addReceiptTask(receipt::countDown);
        return receipt.await(TIMEOUT_S, TimeUnit.SECONDS);
    }

    private BlockingQueue<Map<String, Object>> subscribe(Client client, TestUser user, String destination) throws InterruptedException {
        BlockingQueue<Map<String, Object>> inbox = new LinkedBlockingQueue<>();
        client.session.subscribe(destination, new MapFrameHandler(inbox));
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(TIMEOUT_S);
        while (System.nanoTime() < deadline) {
            var registered = userRegistry.getUser(String.valueOf(user.id()));
            if (registered != null && registered.getSessions().stream()
                    .anyMatch(s -> s.getSubscriptions().stream().anyMatch(sub -> sub.getDestination().equals(destination)))) {
                return inbox;
            }
            Thread.sleep(25);
        }
        throw new AssertionError("Subscription to " + destination + " was never registered");
    }

    private Client connect(TestUser user) throws Exception {
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", user.bearer());
        StompSession session = stompClient.connectAsync("ws://localhost:" + port + "/ws/websocket",
                        new WebSocketHttpHeaders(), connectHeaders, new StompSessionHandlerAdapter() {
                        })
                .get(TIMEOUT_S, TimeUnit.SECONDS);
        session.setAutoReceipt(false);
        return new Client(session);
    }

    private JsonNode call(TestUser user, String method, String path, Object body, int expectedStatus) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("Authorization", user.bearer())
                .timeout(java.time.Duration.ofSeconds(TIMEOUT_S));
        if (body == null) {
            request.method(method, HttpRequest.BodyPublishers.noBody());
        } else {
            request.header("Content-Type", "application/json")
                    .method(method, HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)));
        }
        HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, response.statusCode(), method + " " + path + " -> " + response.body());
        return objectMapper.readTree(response.body());
    }

    private int count(String sql, Object... args) {
        Integer value = jdbcTemplate.queryForObject(sql, Integer.class, args);
        return value == null ? 0 : value;
    }

    private record Client(StompSession session) {
    }

    private record MapFrameHandler(BlockingQueue<Map<String, Object>> inbox) implements StompFrameHandler {
        @Override
        public Type getPayloadType(StompHeaders headers) {
            return Map.class;
        }

        @Override
        @SuppressWarnings("unchecked")
        public void handleFrame(StompHeaders headers, Object payload) {
            inbox.add((Map<String, Object>) payload);
        }
    }
}
