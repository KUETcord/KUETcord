package com.kuetcord.teamchat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.playgrounds.support.PlaygroundApi;
import com.kuetcord.support.MessagingTestUsers;
import com.kuetcord.support.MessagingTestUsers.TestUser;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Six teammates open a brand-new playground's chat at the same instant. Without the row lock each would
 * see {@code conversation_id IS NULL} and create its own conversation; with it exactly one is created and
 * everybody gets it. Not {@code @Transactional}: each call must commit, as in production.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(MessagingTestUsers.class)
class TeamChatConcurrencyIT {

    private static final int CALLERS = 6;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MessagingTestUsers users;

    @Autowired
    private RateLimitingFilter rateLimitingFilter;

    @Autowired
    private TeamChatService teamChatService;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    @DisplayName("Concurrent first opens create exactly one conversation and all callers get the same id")
    void concurrentOpensShouldCreateExactlyOneConversation() throws Exception {
        rateLimitingFilter.clearBuckets();
        PlaygroundApi api = new PlaygroundApi(mockMvc, objectMapper);
        String title = "Race team " + UUID.randomUUID().toString().substring(0, 8);
        TestUser lead = users.verifiedStudent("Karim Rahman");
        long pg = api.createPlayground(lead, title, "PRIVATE");
        List<TestUser> team = new ArrayList<>(List.of(lead));
        for (int i = 1; i < CALLERS; i++) {
            TestUser member = users.verifiedStudent("Teammate " + i);
            api.addMember(lead, pg, member, "CONTRIBUTOR");
            team.add(member);
        }

        ExecutorService pool = Executors.newFixedThreadPool(CALLERS);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<TeamChatDto>> results = new ArrayList<>();
        try {
            for (TestUser member : team) {
                Callable<TeamChatDto> call = () -> {
                    start.await();
                    return teamChatService.openPlaygroundChat(pg, member.id());
                };
                results.add(pool.submit(call));
            }
            start.countDown();

            Set<Long> ids = new HashSet<>();
            int created = 0;
            for (Future<TeamChatDto> result : results) {
                TeamChatDto chat = result.get(30, TimeUnit.SECONDS);
                ids.add(chat.conversationId());
                created += chat.created() ? 1 : 0;
            }

            assertEquals(1, ids.size(), "every caller must get the same conversation");
            assertEquals(1, created, "exactly one caller creates it");
            assertEquals(1, jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM conversations WHERE type = 'PLAYGROUND' AND title = ?", Integer.class, title));
            assertEquals(CALLERS, jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM conversation_members WHERE conversation_id = ? AND active_status = 'ACTIVE'",
                    Integer.class, ids.iterator().next()));
        } finally {
            pool.shutdownNow();
        }
    }
}
