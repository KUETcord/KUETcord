package com.kuetcord.messaging.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.model.User;
import com.kuetcord.auth.model.UserStatus;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.messaging.dto.CreateGroupRequest;
import com.kuetcord.messaging.service.ConversationService;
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
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** People picker search and the "my notification preferences" batch read used by the Phase 5 UI. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@Import(MessagingTestUsers.class)
class UserDirectoryIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MessagingTestUsers users;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ConversationService conversationService;

    @Autowired
    private RateLimitingFilter rateLimitingFilter;

    private String tag;
    private TestUser caller;

    @BeforeEach
    void setUp() {
        rateLimitingFilter.clearBuckets();
        // A random surname keeps results independent of rows other suites left in the shared DB.
        tag = "zq" + UUID.randomUUID().toString().replace("-", "").substring(0, 6);
        caller = users.verifiedStudent("Caller " + tag);
    }

    @Test
    @DisplayName("Search: prefix on name, any word of the name, or username; only active verified users; never yourself")
    void searchFindsEligibleUsersOnly() throws Exception {
        TestUser sadia = users.verifiedStudent("Sadia " + tag);
        TestUser rahim = users.verifiedStudent(tag + " Rahim");
        save("Unverified " + tag, UserStatus.ACTIVE, null);
        save("Suspended " + tag, UserStatus.SUSPENDED, Instant.now());

        perform(caller, get("/api/v1/users/search").param("q", tag.toUpperCase()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(2)))
                .andExpect(jsonPath("$.data[*].id", containsInAnyOrder(sadia.id().intValue(), rahim.id().intValue())))
                .andExpect(jsonPath("$.data[0].email").doesNotExist());

        String username = userRepository.findById(sadia.id()).orElseThrow().getUsername();
        perform(caller, get("/api/v1/users/search").param("q", username))
                .andExpect(jsonPath("$.data[0].id").value(sadia.id()))
                .andExpect(jsonPath("$.data[0].username").value(username));

        perform(caller, get("/api/v1/users/search").param("q", tag).param("limit", "1"))
                .andExpect(jsonPath("$.data", hasSize(1)));
    }

    @Test
    @DisplayName("Search input: < 2 chars is 400, LIKE wildcards are literal, > 50 chars is 400")
    void searchValidatesAndEscapesInput() throws Exception {
        perform(caller, get("/api/v1/users/search").param("q", " a ")).andExpect(status().isBadRequest());
        perform(caller, get("/api/v1/users/search").param("q", "x".repeat(51))).andExpect(status().isBadRequest());
        perform(caller, get("/api/v1/users/search").param("q", "%_")).andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(0)));
        mockMvc.perform(get("/api/v1/users/search").param("q", "sadia")).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("GET /notifications/preferences lists only the caller's saved choices, with effective mode")
    void listsMySavedPreferences() throws Exception {
        TestUser bob = users.verifiedStudent("Bob " + tag);
        TestUser carol = users.verifiedStudent("Carol " + tag);
        long groupId = conversationService.createGroup(caller.id(),
                new CreateGroupRequest("Prefs " + tag, List.of(bob.id(), carol.id()))).id();

        perform(caller, get("/api/v1/notifications/preferences")).andExpect(jsonPath("$.data", hasSize(0)));

        perform(caller, put("/api/v1/conversations/{id}/notification-preference", groupId), Map.of("mode", "MUTED"))
                .andExpect(status().isOk());

        perform(caller, get("/api/v1/notifications/preferences"))
                .andExpect(jsonPath("$.data", hasSize(1)))
                .andExpect(jsonPath("$.data[0].conversationId").value(groupId))
                .andExpect(jsonPath("$.data[0].effectiveMode").value("MUTED"));
        perform(bob, get("/api/v1/notifications/preferences")).andExpect(jsonPath("$.data", hasSize(0)));
    }

    private void save(String displayName, UserStatus status, Instant verifiedAt) {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        userRepository.save(User.builder()
                .email("d-" + suffix + "@stud.kuet.ac.bd")
                .username("d_" + suffix)
                .displayName(displayName)
                .department("CSE")
                .batch("2k21")
                .emailVerifiedAt(verifiedAt)
                .status(status)
                .build());
    }

    private ResultActions perform(TestUser user, MockHttpServletRequestBuilder request) throws Exception {
        return perform(user, request, null);
    }

    private ResultActions perform(TestUser user, MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header(MessagingTestUsers.authHeader(), user.bearer());
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(request);
    }
}
