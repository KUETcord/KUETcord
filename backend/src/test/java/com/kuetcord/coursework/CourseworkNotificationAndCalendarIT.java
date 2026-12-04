package com.kuetcord.coursework;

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
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.StreamSupport;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Committed end to end (no rollback): coursework lifecycle -> outbox -> SKIP LOCKED worker -> bell inbox,
 * and both hubs' deadlines on the Academic Calendar through {@code CourseworkCalendarEventProvider}.
 */
@SpringBootTest
@AutoConfigureMockMvc
class CourseworkNotificationAndCalendarIT {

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
    @DisplayName("Propose -> teacher asked; CR reschedules -> teacher and followers told; calendar shows both hubs per batch")
    void courseworkReachesInboxAndCalendar() throws Exception {
        rateLimitingFilter.clearBuckets();
        AcademicFixtures fx = new AcademicFixtures(mockMvc, objectMapper, userRepository, roleRepository,
                jwtTokenService, courseRepository);
        TestUser cr = fx.user("Karim Rahman", "CSE", "1-1", RoleName.ROLE_STUDENT, RoleName.ROLE_CR);
        TestUser teacher = fx.user("Dr. Farhana Akter", "EEE", null, RoleName.ROLE_TEACHER);
        TestUser follower = fx.user("Sadia Afrin", "CSE", "1-1", RoleName.ROLE_STUDENT);
        CourseOffering eee = fx.course("EEE 1107", "EEE", "1-1");
        courseOfferingService.followCourse(follower.id(), eee.getId());
        outboxProcessor.drainAll();

        Instant due = Instant.now().plus(Duration.ofDays(6));
        long assignment = create(fx, cr, eee, teacher, "ASSIGNMENT", "Thevenin problem set", due, null);
        long presentation = create(fx, cr, eee, teacher, "PRESENTATION", "Op-amp demo", due.plus(Duration.ofHours(2)), "EEE Lab 2");

        outboxProcessor.drainAll();
        assertTrue(has(fx, teacher, "COURSEWORK_APPROVAL_REQUESTED", "ASSIGNMENT", assignment), "teacher asked to approve");
        assertTrue(has(fx, teacher, "COURSEWORK_APPROVAL_REQUESTED", "PRESENTATION", presentation));
        assertFalse(has(fx, cr, "COURSEWORK_APPROVAL_REQUESTED", "ASSIGNMENT", assignment), "never about your own proposal");

        // A CR moving the date notifies the assigned teacher (plan §11.1.2) as well as the course's followers.
        Instant moved = due.plus(Duration.ofDays(2));
        fx.perform(cr, post("/api/v1/coursework/{id}/reschedule", assignment),
                        Map.of("newDueAt", moved.toString(), "reason", "Clashes with CT 2", "expectedVersion", 0))
                .andExpect(status().isOk());
        outboxProcessor.drainAll();
        assertTrue(has(fx, teacher, "COURSEWORK_RESCHEDULED", "ASSIGNMENT", assignment));
        assertTrue(has(fx, follower, "COURSEWORK_RESCHEDULED", "ASSIGNMENT", assignment));
        assertFalse(has(fx, cr, "COURSEWORK_RESCHEDULED", "ASSIGNMENT", assignment));

        // Calendar: CSE 1-1 sees both (EEE 1107 is cross-department); EEE 1-1 sees neither; type filter works.
        JsonNode cse = calendar(fx, follower, "CSE", "ASSIGNMENT,PRESENTATION", due, moved);
        Map<String, JsonNode> byId = StreamSupport.stream(cse.spliterator(), false)
                .collect(Collectors.toMap(e -> e.get("id").asText(), e -> e, (a, b) -> a));
        JsonNode a = byId.get("assignment:" + assignment);
        JsonNode p = byId.get("presentation:" + presentation);
        assertTrue(a != null && p != null, "both hubs on the CSE 1-1 calendar: " + cse);
        assertEquals("ASSIGNMENT", a.get("type").asText());
        assertEquals("RESCHEDULED", a.get("status").asText());
        assertEquals(moved.toString().substring(0, 16), a.get("startsAt").asText().substring(0, 16));
        assertEquals("/assignments?focus=" + assignment, a.get("hubPath").asText());
        assertEquals("PRESENTATION", p.get("type").asText());
        assertEquals("EEE Lab 2", p.get("room").asText());
        assertEquals("https://forms.gle/eee1107", p.get("submissionLink").asText());
        assertEquals("/presentations?focus=" + presentation, p.get("hubPath").asText());

        Set<String> onlyPresentations = StreamSupport.stream(calendar(fx, follower, "CSE", "PRESENTATION", due, moved).spliterator(), false)
                .map(e -> e.get("type").asText()).collect(Collectors.toSet());
        assertEquals(Set.of("PRESENTATION"), onlyPresentations);

        JsonNode eeeCalendar = calendar(fx, follower, "EEE", "ASSIGNMENT,PRESENTATION", due, moved);
        assertFalse(StreamSupport.stream(eeeCalendar.spliterator(), false).anyMatch(e ->
                e.get("id").asText().equals("assignment:" + assignment) || e.get("id").asText().equals("presentation:" + presentation)));
    }

    private static long create(AcademicFixtures fx, TestUser by, CourseOffering course, TestUser teacher, String type,
                               String title, Instant due, String room) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("workType", type);
        body.put("courseOfferingId", course.getId());
        body.put("teacherId", teacher.id());
        body.put("title", title);
        body.put("dueAt", due.toString());
        body.put("locationOrRoom", room);
        body.put("submissionLink", "https://forms.gle/eee1107");
        return fx.json(fx.perform(by, post("/api/v1/coursework"), body).andExpect(status().isCreated()))
                .at("/data/id").asLong();
    }

    private static JsonNode calendar(AcademicFixtures fx, TestUser user, String department, String types,
                                     Instant from, Instant to) throws Exception {
        var request = get("/api/v1/calendar/events")
                .param("department", department).param("yearTerm", "1-1")
                .param("from", from.minus(Duration.ofDays(1)).toString())
                .param("to", to.plus(Duration.ofDays(1)).toString());
        for (String type : types.split(",")) {
            request.param("types", type);
        }
        return fx.json(fx.perform(user, request, null).andExpect(status().isOk())).get("data");
    }

    private static boolean has(AcademicFixtures fx, TestUser user, String type, String target, long id) throws Exception {
        JsonNode inbox = fx.json(fx.perform(user, get("/api/v1/notifications").param("limit", "50"), null)
                .andExpect(status().isOk())).at("/data/notifications");
        return StreamSupport.stream(inbox.spliterator(), false).anyMatch(n ->
                type.equals(n.get("type").asText())
                        && target.equals(n.get("targetType").asText())
                        && n.get("targetId").asLong() == id);
    }
}
