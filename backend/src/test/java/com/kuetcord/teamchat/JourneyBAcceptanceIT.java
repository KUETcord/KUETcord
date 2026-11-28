package com.kuetcord.teamchat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.messaging.service.MessageService;
import com.kuetcord.notifications.outbox.OutboxProcessor;
import com.kuetcord.playgrounds.support.PlaygroundApi;
import com.kuetcord.support.MessagingTestUsers;
import com.kuetcord.support.MessagingTestUsers.TestUser;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.stream.StreamSupport;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Week 6 Days 2-3: presentation Journey B as an acceptance test over HTTP, with real commits so the
 * transactional outbox and Member B's SKIP LOCKED worker run as in production:
 * contest discovery -> bookmark -> create playground -> invite and assign a teammate -> the assignee's
 * in-app notification -> team chat message -> the lead's message notification.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(MessagingTestUsers.class)
class JourneyBAcceptanceIT {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MessagingTestUsers users;

    @Autowired
    private RateLimitingFilter rateLimitingFilter;

    @Autowired
    private OutboxProcessor outboxProcessor;

    @Autowired
    private MessageService messageService;

    @Test
    @DisplayName("Journey B: contest -> bookmark -> playground -> assign teammate -> notification -> team chat")
    void contestToPlaygroundToKanbanJourney() throws Exception {
        rateLimitingFilter.clearBuckets();
        PlaygroundApi api = new PlaygroundApi(mockMvc, objectMapper);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        TestUser lead = users.verifiedStudent("Karim Rahman");
        TestUser teammate = users.verifiedStudent("Sadia Afrin");

        // 1. Discovery: a submitted hackathon is findable on the board.
        Instant deadline = Instant.now().plus(Duration.ofDays(10));
        Map<String, Object> listing = new HashMap<>();
        listing.put("title", "KUET Hackathon " + tag);
        listing.put("category", "HACKATHON");
        listing.put("organizer", "KUET Computer Club");
        listing.put("sourceUrl", "https://hackathon.kuet.ac.bd");
        listing.put("registrationDeadline", deadline.toString());
        listing.put("startDate", deadline.plus(Duration.ofDays(5)).toString());
        listing.put("endDate", deadline.plus(Duration.ofDays(6)).toString());
        listing.put("mode", "ON_SITE");
        listing.put("teamSizeMin", 2);
        listing.put("teamSizeMax", 4);
        long opportunityId = api.json(api.perform(lead, post("/api/v1/opportunities"), listing)
                .andExpect(status().isCreated())).at("/data/id").asLong();
        api.perform(lead, get("/api/v1/opportunities").param("q", tag).param("strategy", "deadline"), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].id").value(opportunityId));

        // 2. Bookmark.
        api.perform(lead, post("/api/v1/opportunities/{id}/bookmark", opportunityId), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.bookmarked").value(true));

        // 3. One-click playground formed for the contest; the caller is its LEAD.
        JsonNode link = api.json(api.perform(lead, post("/api/v1/opportunities/{id}/playgrounds", opportunityId), Map.of())
                .andExpect(status().isCreated())).get("data");
        long pg = link.at("/playground/id").asLong();
        assertEquals("LEAD", link.at("/playground/myRole").asText());

        // 4. Invite a teammate and assign them a card.
        api.addMember(lead, pg, teammate, "CONTRIBUTOR");
        JsonNode card = api.createTask(lead, pg, "Implement WebSockets " + tag, "TODO", teammate.id());
        assertEquals("Sadia Afrin", card.at("/assignee/displayName").asText());

        // 5. The outbox worker delivers TASK_ASSIGNED to the assignee only.
        outboxProcessor.drainAll();
        JsonNode inbox = notificationsOf(api, teammate);
        assertTrue(contains(inbox, "TASK_ASSIGNED", "PLAYGROUND", pg),
                "assignee should be notified about the card: " + inbox);
        assertTrue(StreamSupport.stream(inbox.spliterator(), false)
                .anyMatch(n -> n.get("title").asText().contains("Implement WebSockets " + tag)));
        assertTrue(!contains(notificationsOf(api, lead), "TASK_ASSIGNED", "PLAYGROUND", pg),
                "the person who assigned the card is not notified");

        // 6. Team chat on Member B's engine: the teammate posts, the lead is notified (PLAYGROUND = all messages).
        long cid = api.json(api.perform(teammate, post("/api/v1/playgrounds/{id}/chat", pg), null)
                .andExpect(status().isCreated())).at("/data/conversationId").asLong();
        messageService.send(cid, teammate.id(), "Picked up the WebSocket card", UUID.randomUUID().toString());
        outboxProcessor.drainAll();
        assertTrue(contains(notificationsOf(api, lead), "MESSAGE", "CONVERSATION", cid),
                "lead should be notified about the team chat message");

        // 7. The teammate sees the card on the board with their name on it.
        api.perform(teammate, get("/api/v1/playgrounds/{id}/tasks", pg), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.columns[1].tasks[0].assignee.displayName").value("Sadia Afrin"));
    }

    private JsonNode notificationsOf(PlaygroundApi api, TestUser user) throws Exception {
        return api.json(api.perform(user, get("/api/v1/notifications"), null).andExpect(status().isOk()))
                .at("/data/notifications");
    }

    private static boolean contains(JsonNode inbox, String type, String targetType, long targetId) {
        return StreamSupport.stream(inbox.spliterator(), false).anyMatch(n ->
                type.equals(n.get("type").asText())
                        && targetType.equals(n.get("targetType").asText())
                        && n.get("targetId").asLong() == targetId);
    }
}
