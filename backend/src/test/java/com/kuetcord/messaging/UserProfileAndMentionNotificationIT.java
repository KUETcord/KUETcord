package com.kuetcord.messaging;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.model.User;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.messaging.model.MessageMention;
import com.kuetcord.messaging.repository.MessageMentionRepository;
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

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Verifies public user profile lookup (by ID and case-insensitive username)
 * and user-specific {@code @mention} notification delivery across channels, group DMs, and direct chats.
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
    private MessageMentionRepository mentionRepository;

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

    @Test
    @DisplayName("Mentioning @outsider in GROUP_DM or DIRECT chat records 0 message_mentions and 0 notifications for outsider")
    void directAndGroupDmMentionsIgnoreOutsiders() throws Exception {
        TestUser outsider = users.verifiedStudent("Outsider Student");
        User outsiderEntity = userRepository.findById(outsider.id()).orElseThrow();

        // 1. GROUP_DM containing studentA, studentB, studentC (outsider is NOT a member)
        JsonNode createdGroup = objectMapper.readTree(
                perform(studentA, post("/api/v1/conversations/group"),
                        Map.of("title", "Private Study Group",
                                "memberIds", List.of(studentB.id(), studentC.id())))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString());
        long groupId = createdGroup.at("/data/id").asLong();

        // GET /api/v1/conversations/{id} returns active members with exact usernames
        perform(studentA, get("/api/v1/conversations/{id}", groupId), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.members", hasSize(3)))
                .andExpect(jsonPath("$.data.members[*].username", hasItem(studentBEntity.getUsername())));

        // 2. DIRECT chat between studentA and studentB (outsider is NOT a member)
        JsonNode createdDirect = objectMapper.readTree(
                perform(studentA, post("/api/v1/conversations/direct"),
                        Map.of("userId", studentB.id()))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString());
        long directId = createdDirect.at("/data/id").asLong();

        perform(studentA, get("/api/v1/conversations/{id}", directId), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.members", hasSize(2)))
                .andExpect(jsonPath("$.data.members[*].username", hasItem(studentBEntity.getUsername())));

        outboxProcessor.drainAll();

        // Send message mentioning @outsider (and member @studentB) inside GROUP_DM
        var groupSent = messageService.send(
                groupId,
                studentA.id(),
                "Hey @" + outsiderEntity.getUsername() + " and @" + studentBEntity.getUsername() + " check this",
                UUID.randomUUID().toString());
        List<MessageMention> groupMentions = mentionRepository.findByMessageId(groupSent.message().id());
        assertEquals(0L, groupMentions.stream().filter(m -> m.getMentionedUserId().equals(outsider.id())).count());
        assertEquals(1, groupMentions.size());
        assertEquals(studentB.id(), groupMentions.get(0).getMentionedUserId());

        // Send message mentioning @outsider inside DIRECT chat
        var directSent = messageService.send(
                directId,
                studentA.id(),
                "Looping in @" + outsiderEntity.getUsername() + " privately",
                UUID.randomUUID().toString());
        List<MessageMention> directMentions = mentionRepository.findByMessageId(directSent.message().id());
        assertTrue(directMentions.isEmpty());

        outboxProcessor.drainAll();

        // Outsider receives 0 notifications across both GROUP_DM and DIRECT chats
        perform(outsider, get("/api/v1/notifications"), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.notifications", hasSize(0)))
                .andExpect(jsonPath("$.data.unreadCount").value(0));
    }

    private ResultActions perform(TestUser user, MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header(MessagingTestUsers.authHeader(), user.bearer());
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(request);
    }
}
