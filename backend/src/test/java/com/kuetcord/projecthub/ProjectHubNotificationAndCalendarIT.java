package com.kuetcord.projecthub;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.model.RoleName;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.auth.repository.RoleRepository;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.auth.service.JwtTokenService;
import com.kuetcord.cthub.model.CourseOffering;
import com.kuetcord.cthub.repository.CourseOfferingRepository;
import com.kuetcord.cthub.service.CourseOfferingService;
import com.kuetcord.notifications.outbox.OutboxProcessor;
import com.kuetcord.projecthub.support.AcademicFixtures;
import com.kuetcord.support.MessagingTestUsers.TestUser;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.stream.StreamSupport;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Phase 7 cross-module integration with real commits:
 * <ol>
 *   <li>Project Hub -> transactional outbox -> Member B's SKIP LOCKED worker -> in-app notifications
 *       ({@code ProjectHubEventHandler}): the teacher is asked to approve, followers hear about the approval,
 *       and the actor is never notified about their own action.</li>
 *   <li>Project Hub -> Member A's Academic Calendar ({@code ProjectHubCalendarEventProvider}): the deadline
 *       appears as a PROJECT item for the target batch, cross-department included.</li>
 * </ol>
 */
@SpringBootTest
@AutoConfigureMockMvc
class ProjectHubNotificationAndCalendarIT {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RoleRepository roleRepository;

    @Autowired
    private JwtTokenService jwtTokenService;

    @Autowired
    private CourseOfferingRepository courseRepository;

    @Autowired
    private CourseOfferingService courseOfferingService;

    @Autowired
    private RateLimitingFilter rateLimitingFilter;

    @Autowired
    private OutboxProcessor outboxProcessor;

    @Test
    @DisplayName("Propose -> teacher notified; approve -> follower and proposer notified; calendar shows the PROJECT deadline")
    void projectLifecycleReachesInboxAndCalendar() throws Exception {
        rateLimitingFilter.clearBuckets();
        AcademicFixtures fx = new AcademicFixtures(mockMvc, objectMapper, userRepository, roleRepository,
                jwtTokenService, courseRepository);
        TestUser cr = fx.user("Karim Rahman", "CSE", "1-1", RoleName.ROLE_STUDENT, RoleName.ROLE_CR);
        TestUser teacher = fx.user("Dr. Farhana Akter", "EEE", null, RoleName.ROLE_TEACHER);
        TestUser follower = fx.user("Sadia Afrin", "CSE", "1-1", RoleName.ROLE_STUDENT);
        CourseOffering eee = fx.course("EEE 1108", "EEE", "1-1");
        courseOfferingService.followCourse(follower.id(), eee.getId());

        Instant due = Instant.now().plus(Duration.ofDays(9));
        Map<String, Object> body = new HashMap<>();
        body.put("courseOfferingId", eee.getId());
        body.put("teacherId", teacher.id());
        body.put("title", "Digital logic trainer board");
        body.put("dueAt", due.toString());
        body.put("demoRoom", "EEE Lab 2");
        body.put("submissionLink", "https://forms.gle/eee1108");
        JsonNode project = fx.json(fx.perform(cr, post("/api/v1/course-projects"), body)
                .andExpect(status().isCreated())).get("data");
        long id = project.get("id").asLong();

        outboxProcessor.drainAll();
        assertTrue(has(fx, teacher, "PROJECT_APPROVAL_REQUESTED", id), "teacher must be asked to approve");
        assertFalse(has(fx, cr, "PROJECT_APPROVAL_REQUESTED", id), "the proposer is not notified about their own proposal");

        fx.perform(teacher, post("/api/v1/course-projects/{id}/verify", id), Map.of("expectedVersion", 0))
                .andExpect(status().isOk());
        outboxProcessor.drainAll();
        assertTrue(has(fx, follower, "PROJECT_VERIFIED", id), "course followers hear about the approval");
        assertTrue(has(fx, cr, "PROJECT_VERIFIED", id), "the proposer hears about the approval");
        assertFalse(has(fx, teacher, "PROJECT_VERIFIED", id), "the approving teacher is not notified");

        // Calendar: CSE 1-1 sees the EEE 1108 deadline; EEE 1-1 does not.
        JsonNode cse = fx.json(fx.perform(follower, get("/api/v1/calendar/events")
                .param("types", "PROJECT").param("department", "CSE").param("yearTerm", "1-1")
                .param("from", due.minus(Duration.ofDays(1)).toString())
                .param("to", due.plus(Duration.ofDays(1)).toString()), null)
                .andExpect(status().isOk())).get("data");
        JsonNode item = StreamSupport.stream(cse.spliterator(), false)
                .filter(e -> ("project:" + id).equals(e.get("id").asText()))
                .findFirst().orElseThrow(() -> new AssertionError("project missing from the CSE 1-1 calendar: " + cse));
        assertEquals("PROJECT", item.get("type").asText());
        assertEquals("VERIFIED", item.get("status").asText());
        assertEquals("EEE Lab 2", item.get("room").asText());
        assertEquals("https://forms.gle/eee1108", item.get("submissionLink").asText());
        assertEquals("/course-projects?focus=" + id, item.get("hubPath").asText());

        JsonNode eeeCalendar = fx.json(fx.perform(follower, get("/api/v1/calendar/events")
                .param("types", "PROJECT").param("department", "EEE").param("yearTerm", "1-1")
                .param("from", due.minus(Duration.ofDays(1)).toString())
                .param("to", due.plus(Duration.ofDays(1)).toString()), null)
                .andExpect(status().isOk())).get("data");
        assertFalse(StreamSupport.stream(eeeCalendar.spliterator(), false)
                .anyMatch(e -> ("project:" + id).equals(e.get("id").asText())));
    }

    private static boolean has(AcademicFixtures fx, TestUser user, String type, long projectId) throws Exception {
        JsonNode inbox = fx.json(fx.perform(user, get("/api/v1/notifications"), null).andExpect(status().isOk()))
                .at("/data/notifications");
        return StreamSupport.stream(inbox.spliterator(), false).anyMatch(n ->
                type.equals(n.get("type").asText())
                        && "PROJECT".equals(n.get("targetType").asText())
                        && n.get("targetId").asLong() == projectId);
    }
}
