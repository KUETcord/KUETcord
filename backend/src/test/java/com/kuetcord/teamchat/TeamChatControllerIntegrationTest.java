package com.kuetcord.teamchat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.common.exception.ForbiddenException;
import com.kuetcord.cthub.repository.CourseOfferingRepository;
import com.kuetcord.messaging.service.MessageService;
import com.kuetcord.playgrounds.support.PlaygroundApi;
import com.kuetcord.studycircles.support.StudyCircleApi;
import com.kuetcord.support.MessagingTestUsers;
import com.kuetcord.support.MessagingTestUsers.TestUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Week 6 Day 1: playground and study-circle chats on Member B's shared conversation engine, against
 * PostgreSQL 16. Access comes from team membership through {@link TeamChatAccessResolver}.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@Import(MessagingTestUsers.class)
class TeamChatControllerIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MessagingTestUsers users;

    @Autowired
    private RateLimitingFilter rateLimitingFilter;

    @Autowired
    private CourseOfferingRepository courseRepository;

    @Autowired
    private MessageService messageService;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private PlaygroundApi playgrounds;
    private StudyCircleApi circles;
    private TestUser lead;
    private TestUser contributor;
    private TestUser viewer;
    private TestUser outsider;
    private String tag;

    @BeforeEach
    void setUp() {
        rateLimitingFilter.clearBuckets();
        playgrounds = new PlaygroundApi(mockMvc, objectMapper);
        circles = new StudyCircleApi(mockMvc, objectMapper, courseRepository);
        lead = users.verifiedStudent("Karim Rahman");
        contributor = users.verifiedStudent("Sadia Afrin");
        viewer = users.verifiedStudent("Hasan Mahmud");
        outsider = users.verifiedStudent("Tanvir Ahmed");
        tag = UUID.randomUUID().toString().substring(0, 8);
    }

    private long teamPlayground() throws Exception {
        long id = playgrounds.createPlayground(lead, "Team " + tag, "PUBLIC");
        playgrounds.addMember(lead, id, contributor, "CONTRIBUTOR");
        playgrounds.addMember(lead, id, viewer, "VIEWER");
        return id;
    }

    private JsonNode openChat(TestUser user, String path, long id, int expectedStatus) throws Exception {
        return playgrounds.json(playgrounds.perform(user, post(path, id), null)
                .andExpect(status().is(expectedStatus))).get("data");
    }

    private void send(long conversationId, TestUser sender, String text) {
        messageService.send(conversationId, sender.id(), text, UUID.randomUUID().toString());
    }

    @Test
    @DisplayName("First open creates one PLAYGROUND conversation (201), later opens reuse it (200); version untouched")
    void shouldCreatePlaygroundChatOnceAndLinkIt() throws Exception {
        long pg = teamPlayground();
        long versionBefore = jdbcTemplate.queryForObject("SELECT version FROM playgrounds WHERE id = ?", Long.class, pg);

        JsonNode first = openChat(lead, "/api/v1/playgrounds/{id}/chat", pg, 201);
        assertEquals("PLAYGROUND", first.get("type").asText());
        assertEquals("Team " + tag, first.get("title").asText());
        assertEquals(3, first.get("memberCount").asInt());
        long cid = first.get("conversationId").asLong();

        JsonNode again = openChat(contributor, "/api/v1/playgrounds/{id}/chat", pg, 200);
        assertEquals(cid, again.get("conversationId").asLong());
        assertEquals(cid, jdbcTemplate.queryForObject("SELECT conversation_id FROM playgrounds WHERE id = ?", Long.class, pg));
        // Linking the chat is not a metadata edit: no teammate's next PATCH turns into a 409.
        assertEquals(versionBefore, jdbcTemplate.queryForObject("SELECT version FROM playgrounds WHERE id = ?", Long.class, pg));

        // It shows up in Member B's conversation list for every member.
        playgrounds.perform(viewer, get("/api/v1/conversations"), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id == " + cid + ")].type").value("PLAYGROUND"));
    }

    @Test
    @DisplayName("Roles carry over: LEAD and CONTRIBUTOR post, VIEWER reads only, outsiders are denied (IDOR)")
    void shouldApplyPlaygroundRolesToChat() throws Exception {
        long pg = teamPlayground();
        long cid = openChat(lead, "/api/v1/playgrounds/{id}/chat", pg, 201).get("conversationId").asLong();

        send(cid, lead, "Stand-up at 9?");
        send(cid, contributor, "Works for me");
        assertThrows(ForbiddenException.class, () -> send(cid, viewer, "Can I post?"));
        assertThrows(ForbiddenException.class, () -> send(cid, outsider, "Let me in"));

        playgrounds.perform(viewer, get("/api/v1/conversations/{id}/messages", cid), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.messages.length()").value(2));
        playgrounds.perform(outsider, get("/api/v1/conversations/{id}/messages", cid), null)
                .andExpect(status().isForbidden());
        // A PUBLIC playground is readable by anyone, but its chat is for members.
        playgrounds.perform(outsider, post("/api/v1/playgrounds/{id}/chat", pg), null)
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Invited teammates join the chat at once; a rename renames it; ARCHIVED freezes posting")
    void shouldFollowMembershipTitleAndArchive() throws Exception {
        long pg = teamPlayground();
        long cid = openChat(lead, "/api/v1/playgrounds/{id}/chat", pg, 201).get("conversationId").asLong();

        TestUser newcomer = users.verifiedStudent("Nusrat Jahan");
        playgrounds.addMember(lead, pg, newcomer, "CONTRIBUTOR");
        assertEquals("ACTIVE", jdbcTemplate.queryForObject(
                "SELECT active_status FROM conversation_members WHERE conversation_id = ? AND user_id = ?",
                String.class, cid, newcomer.id()));
        send(cid, newcomer, "Hi team");

        long version = jdbcTemplate.queryForObject("SELECT version FROM playgrounds WHERE id = ?", Long.class, pg);
        playgrounds.perform(lead, patch("/api/v1/playgrounds/{id}", pg),
                        Map.of("title", "Renamed " + tag, "expectedVersion", version))
                .andExpect(status().isOk());
        assertEquals("Renamed " + tag, jdbcTemplate.queryForObject("SELECT title FROM conversations WHERE id = ?", String.class, cid));
        assertEquals(cid, jdbcTemplate.queryForObject("SELECT conversation_id FROM playgrounds WHERE id = ?", Long.class, pg));

        playgrounds.perform(lead, patch("/api/v1/playgrounds/{id}", pg),
                        Map.of("status", "ARCHIVED", "expectedVersion", version + 1))
                .andExpect(status().isOk());
        assertThrows(ForbiddenException.class, () -> send(cid, contributor, "Still here?"));
        playgrounds.perform(contributor, get("/api/v1/conversations/{id}/messages", cid), null).andExpect(status().isOk());
    }

    @Test
    @DisplayName("Study circle chat: members open and post; outsiders are denied until they join")
    void shouldConnectStudyCircleChat() throws Exception {
        long circle = circles.createCircle(lead, "Graph sprint " + tag, null);
        circles.join(contributor, circle);

        JsonNode chat = openChat(contributor, "/api/v1/study-circles/{id}/chat", circle, 201);
        assertEquals("STUDY_CIRCLE", chat.get("type").asText());
        assertEquals(2, chat.get("memberCount").asInt());
        long cid = chat.get("conversationId").asLong();
        send(cid, contributor, "Dijkstra tonight?");

        playgrounds.perform(outsider, post("/api/v1/study-circles/{id}/chat", circle), null).andExpect(status().isForbidden());
        assertThrows(ForbiddenException.class, () -> send(cid, outsider, "hello?"));

        circles.join(outsider, circle);
        assertTrue(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM conversation_members WHERE conversation_id = ? AND user_id = ? AND active_status = 'ACTIVE'",
                Integer.class, cid, outsider.id()) == 1);
        send(cid, outsider, "Joined!");
        assertEquals(cid, openChat(outsider, "/api/v1/study-circles/{id}/chat", circle, 200).get("conversationId").asLong());
    }

    @Test
    @DisplayName("Unknown team ids keep their usual answers: 404 for a missing playground or circle")
    void shouldReturnNotFoundForMissingTeams() throws Exception {
        playgrounds.perform(lead, post("/api/v1/playgrounds/{id}/chat", 9_999_999L), null).andExpect(status().isNotFound());
        playgrounds.perform(lead, post("/api/v1/study-circles/{id}/chat", 9_999_999L), null).andExpect(status().isNotFound());
    }
}
