package com.kuetcord.messaging;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.model.User;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.messaging.service.MessageService;
import com.kuetcord.notifications.outbox.OutboxProcessor;
import com.kuetcord.support.MessagingTestUsers;
import com.kuetcord.support.MessagingTestUsers.TestUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.Map;
import java.util.UUID;

import static org.hamcrest.Matchers.hasSize;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Verifies public user profile lookup (by ID and case-insensitive username)
 * and user-specific {@code @mention} notification delivery in a channel.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(MessagingTestUsers.class)
class UserProfileAndMentionNotificationIT {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MessagingTestUsers users;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private MessageService messageService;

    @Autowired
    private OutboxProcessor outboxProcessor;

    @Autowired
    private RateLimitingFilter rateLimitingFilter;

    private TestUser studentA;
    private TestUser studentB;
    private TestUser studentC;
    private User studentBEntity;

    @BeforeEach
    void setUp() {
        rateLimitingFilter.clearBuckets();
        studentA = users.verifiedStudent("Student Alpha");
        studentB = users.verifiedStudent("Student Beta");
        studentC = users.verifiedStudent("Student Gamma");

        studentBEntity = userRepository.findById(studentB.id()).orElseThrow();
        studentBEntity.setYearTerm("3-2");
        studentBEntity.setRollNumber("2107042");
        studentBEntity.setBio("Systems & compilers enthusiast at KUET CSE.");
        studentBEntity = userRepository.save(studentBEntity);
    }

    @Test
    @DisplayName("GET /api/v1/users/{id} and /by-username/{username} return public profile (200) and 404 for unknown")
    void publicProfileLookupByIdAndUsername() throws Exception {
        perform(studentA, get("/api/v1/users/{id}", studentB.id()), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(studentB.id()))
                .andExpect(jsonPath("$.data.displayName").value("Student Beta"))
                .andExpect(jsonPath("$.data.username").value(studentBEntity.getUsername()))
                .andExpect(jsonPath("$.data.department").value("CSE"))
                .andExpect(jsonPath("$.data.batch").value("2k21"))
                .andExpect(jsonPath("$.data.yearTerm").value("3-2"))
                .andExpect(jsonPath("$.data.rollNumber").value("2107042"))
                .andExpect(jsonPath("$.data.bio").value("Systems & compilers enthusiast at KUET CSE."))
                .andExpect(jsonPath("$.data.passwordHash").doesNotExist())
                .andExpect(jsonPath("$.data.email").doesNotExist());

        // Case-insensitive username lookup
        perform(studentA, get("/api/v1/users/by-username/{username}", studentBEntity.getUsername().toUpperCase()), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(studentB.id()))
                .andExpect(jsonPath("$.data.username").value(studentBEntity.getUsername()));

        // Unknown ID and unknown username -> 404
        perform(studentA, get("/api/v1/users/{id}", 999_999_999L), null)
                .andExpect(status().isNotFound());
        perform(studentA, get("/api/v1/users/by-username/{username}", "nonexistent_user_" + UUID.randomUUID()), null)
                .andExpect(status().isNotFound());

        // Unauthenticated -> 401
        mockMvc.perform(get("/api/v1/users/{id}", studentB.id()))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Mentioning @studentB in a channel creates a MENTION notification ONLY for studentB, not studentC")
    void channelMentionNotifiesOnlyMentionedUser() throws Exception {
        // Create a real community (which provisions the default #general CHANNEL) and join studentB & studentC
        JsonNode created = objectMapper.readTree(
                perform(studentA, post("/api/v1/communities"),
                        Map.of("name", "Mention Test Hub " + UUID.randomUUID().toString().substring(0, 6),
                                "description", "Channel mention isolation test"))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString());
        long communityId = created.at("/data/id").asLong();
        long channelId = created.at("/data/channels/0/id").asLong();

        perform(studentB, post("/api/v1/communities/{id}/join", communityId), null)
                .andExpect(status().isOk());
        perform(studentC, post("/api/v1/communities/{id}/join", communityId), null)
                .andExpect(status().isOk());

        // Drain any prior outbox events before sending the mention message
        outboxProcessor.drainAll();

        // Send message mentioning only @studentB and process outbox
        String mentionText = "Hey @" + studentBEntity.getUsername() + ", please check the lab report!";
        var sent = messageService.send(channelId, studentA.id(), mentionText, UUID.randomUUID().toString());
        assertEquals(mentionText, sent.message().content());

        outboxProcessor.drainAll();

        // studentB receives the MENTION notification
        perform(studentB, get("/api/v1/notifications"), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.notifications", hasSize(1)))
                .andExpect(jsonPath("$.data.notifications[0].type").value("MENTION"))
                .andExpect(jsonPath("$.data.notifications[0].targetType").value("CONVERSATION"))
                .andExpect(jsonPath("$.data.notifications[0].targetId").value(channelId))
                .andExpect(jsonPath("$.data.unreadCount").value(1));

        // studentC in the same channel is NOT mentioned -> 0 notifications
        perform(studentC, get("/api/v1/notifications"), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.notifications", hasSize(0)))
                .andExpect(jsonPath("$.data.unreadCount").value(0));

        // studentA (sender) -> 0 notifications
        perform(studentA, get("/api/v1/notifications"), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.notifications", hasSize(0)));
    }

    private ResultActions perform(TestUser user, MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header(MessagingTestUsers.authHeader(), user.bearer());
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(request);
    }
}
