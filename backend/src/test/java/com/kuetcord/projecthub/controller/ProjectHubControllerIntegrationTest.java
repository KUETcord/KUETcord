package com.kuetcord.projecthub.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.model.RoleName;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.auth.repository.RoleRepository;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.auth.service.JwtTokenService;
import com.kuetcord.cthub.model.CourseOffering;
import com.kuetcord.cthub.repository.CourseOfferingRepository;
import com.kuetcord.playgrounds.support.PlaygroundApi;
import com.kuetcord.projecthub.support.AcademicFixtures;
import com.kuetcord.support.MessagingTestUsers.TestUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Phase 7 Academic Project Hub against PostgreSQL 16 + Flyway (V18). */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ProjectHubControllerIntegrationTest {

    private static final String PATH = "/api/v1/course-projects";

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
    private RateLimitingFilter rateLimitingFilter;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private AcademicFixtures fx;
    private TestUser cseCr;
    private TestUser teacher;
    private TestUser otherTeacher;
    private TestUser student;
    private TestUser moderator;
    private CourseOffering cseCourse;
    private CourseOffering eeeCourse;

    @BeforeEach
    void setUp() {
        rateLimitingFilter.clearBuckets();
        fx = new AcademicFixtures(mockMvc, objectMapper, userRepository, roleRepository, jwtTokenService, courseRepository);
        cseCr = fx.user("Karim Rahman", "CSE", "1-1", RoleName.ROLE_STUDENT, RoleName.ROLE_CR);
        teacher = fx.user("Prof. Dr. Hasan Mahmud", "CSE", null, RoleName.ROLE_TEACHER);
        otherTeacher = fx.user("Dr. Farhana Akter", "EEE", null, RoleName.ROLE_TEACHER);
        student = fx.user("Sadia Afrin", "CSE", "1-1", RoleName.ROLE_STUDENT);
        moderator = fx.user("Hub Moderator", "CSE", null, RoleName.ROLE_MODERATOR);
        cseCourse = fx.course("CSE 1102", "CSE", "1-1");
        eeeCourse = fx.course("EEE 1108", "EEE", "1-1");
    }

    private Map<String, Object> proposal(CourseOffering course, TestUser approver, String title) {
        Map<String, Object> body = new HashMap<>();
        body.put("courseOfferingId", course.getId());
        body.put("teacherId", approver.id());
        body.put("title", title);
        body.put("description", "Build and demo a working prototype.");
        body.put("dueAt", Instant.now().plus(Duration.ofDays(14)).toString());
        body.put("demoRoom", "Lab 3");
        body.put("teamSizeMin", 2);
        body.put("teamSizeMax", 4);
        return body;
    }

    private JsonNode propose(TestUser by, Map<String, Object> body) throws Exception {
        return fx.json(fx.perform(by, post(PATH), body).andExpect(status().isCreated())).get("data");
    }

    @Test
    @DisplayName("Propose: a CR's proposal is UNVERIFIED, targets their own department and the course's Year-Term, and is audited")
    void shouldProposeForOwnBatch() throws Exception {
        JsonNode project = propose(cseCr, proposal(cseCourse, teacher, "Library management system"));

        assertEquals("UNVERIFIED", project.get("status").asText());
        assertEquals("CSE", project.get("targetDepartment").asText());
        assertEquals("1-1", project.get("targetYearTerm").asText());
        assertEquals(false, project.get("crossDepartment").asBoolean());
        assertEquals("Prof. Dr. Hasan Mahmud", project.at("/assignedTeacher/displayName").asText());
        assertEquals(0, project.get("version").asLong());

        fx.perform(student, get(PATH + "/{id}", project.get("id").asLong()), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.history.length()").value(1))
                .andExpect(jsonPath("$.data.history[0].action").value("PROPOSED"))
                .andExpect(jsonPath("$.data.history[0].changedBy.displayName").value("Karim Rahman"));

        fx.perform(student, post(PATH), proposal(cseCourse, teacher, "Student tries")).andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Cross-department: a CSE CR may propose an EEE 1108 project for CSE 1-1, but never target EEE (403)")
    void shouldApplyCrOwnDepartmentRule() throws Exception {
        JsonNode project = propose(cseCr, proposal(eeeCourse, otherTeacher, "Logic gates lab project"));
        assertEquals("CSE", project.get("targetDepartment").asText());
        assertEquals("EEE", project.get("courseDepartment").asText());
        assertEquals(true, project.get("crossDepartment").asBoolean());

        Map<String, Object> eeeTargeted = proposal(eeeCourse, otherTeacher, "Not my department");
        eeeTargeted.put("targetDepartment", "EEE");
        fx.perform(cseCr, post(PATH), eeeTargeted).andExpect(status().isForbidden());

        // Teachers and moderators may target any department.
        Map<String, Object> staffTargeted = proposal(cseCourse, teacher, "For EEE students");
        staffTargeted.put("targetDepartment", "eee");
        assertEquals("EEE", propose(moderator, staffTargeted).get("targetDepartment").asText());
    }

    @Test
    @DisplayName("Filter by target batch, never by course department: CSE 1-1 sees its EEE 1108 project, EEE does not")
    void shouldFilterByTargetBatch() throws Exception {
        long cross = propose(cseCr, proposal(eeeCourse, otherTeacher, "Cross-dept project")).get("id").asLong();
        long own = propose(cseCr, proposal(cseCourse, teacher, "Own-dept project")).get("id").asLong();
        Map<String, Object> laterTerm = proposal(cseCourse, teacher, "Other term project");
        laterTerm.put("targetYearTerm", "2-1");
        long otherTerm = propose(teacher, laterTerm).get("id").asLong();

        List<Long> cse11 = ids(fx.perform(student, get(PATH).param("department", "CSE").param("yearTerm", "1-1")
                .param("courseId", String.valueOf(eeeCourse.getId())), null));
        assertEquals(List.of(cross), cse11);
        assertTrue(ids(fx.perform(student, get(PATH).param("department", "cse").param("yearTerm", "1-1"), null)).containsAll(List.of(cross, own)));
        assertTrue(!ids(fx.perform(student, get(PATH).param("department", "CSE").param("yearTerm", "1-1"), null)).contains(otherTerm));
        assertTrue(ids(fx.perform(student, get(PATH).param("department", "EEE")
                .param("courseId", String.valueOf(eeeCourse.getId())), null)).isEmpty());
        fx.perform(student, get(PATH).param("yearTerm", "9-9"), null).andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("Lifecycle: only the assigned teacher approves; stale versions 409; reschedule is audited; cancelled is final")
    void shouldRunLifecycleWithOptimisticLocking() throws Exception {
        long id = propose(cseCr, proposal(cseCourse, teacher, "Compiler front end")).get("id").asLong();

        fx.perform(otherTeacher, post(PATH + "/{id}/verify", id), Map.of("expectedVersion", 0)).andExpect(status().isForbidden());
        fx.perform(cseCr, post(PATH + "/{id}/verify", id), Map.of("expectedVersion", 0)).andExpect(status().isForbidden());
        fx.perform(teacher, post(PATH + "/{id}/verify", id), Map.of("expectedVersion", 7)).andExpect(status().isConflict());
        fx.perform(teacher, post(PATH + "/{id}/verify", id), Map.of("expectedVersion", 0, "note", "Looks good"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("VERIFIED"))
                .andExpect(jsonPath("$.data.verifiedBy.displayName").value("Prof. Dr. Hasan Mahmud"))
                .andExpect(jsonPath("$.data.version").value(1));
        fx.perform(teacher, post(PATH + "/{id}/verify", id), Map.of("expectedVersion", 1)).andExpect(status().isConflict());

        String newDue = Instant.now().plus(Duration.ofDays(21)).toString();
        fx.perform(cseCr, post(PATH + "/{id}/reschedule", id),
                        Map.of("newDueAt", newDue, "reason", "Lab closed for maintenance", "demoRoom", "Lab 5", "expectedVersion", 1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("RESCHEDULED"))
                .andExpect(jsonPath("$.data.demoRoom").value("Lab 5"));
        fx.perform(teacher, post(PATH + "/{id}/cancel", id), Map.of("reason", "Merged with final project", "expectedVersion", 2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("CANCELLED"));
        fx.perform(cseCr, post(PATH + "/{id}/reschedule", id),
                        Map.of("newDueAt", newDue, "reason", "Try again", "expectedVersion", 3))
                .andExpect(status().isConflict());

        fx.perform(student, get(PATH + "/{id}", id), null)
                .andExpect(jsonPath("$.data.history.length()").value(4))
                .andExpect(jsonPath("$.data.history[0].action").value("CANCELLED"))
                .andExpect(jsonPath("$.data.history[1].action").value("RESCHEDULED"))
                .andExpect(jsonPath("$.data.history[1].reason").value("Lab closed for maintenance"))
                .andExpect(jsonPath("$.data.history[1].previousStatus").value("VERIFIED"));
    }

    @Test
    @DisplayName("Links: CRs post and clear submission links, link a playground they work on; others are refused")
    void shouldManageLinksAndPlayground() throws Exception {
        long id = propose(cseCr, proposal(cseCourse, teacher, "Inventory tracker")).get("id").asLong();

        fx.perform(cseCr, patch(PATH + "/{id}/links", id), Map.of(
                        "submissionLink", "https://forms.gle/kuet-cse1102", "submittedListLink", "https://docs.google.com/sheet",
                        "expectedVersion", 0))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.submissionLink").value("https://forms.gle/kuet-cse1102"))
                .andExpect(jsonPath("$.data.version").value(1));
        fx.perform(cseCr, patch(PATH + "/{id}/links", id), Map.of("submissionLink", "", "expectedVersion", 1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.submissionLink").doesNotExist())
                .andExpect(jsonPath("$.data.submittedListLink").value("https://docs.google.com/sheet"));
        fx.perform(cseCr, patch(PATH + "/{id}/links", id), Map.of("submissionLink", "javascript:alert(1)", "expectedVersion", 2))
                .andExpect(status().isBadRequest());
        fx.perform(cseCr, patch(PATH + "/{id}/links", id), Map.of("expectedVersion", 2)).andExpect(status().isBadRequest());

        PlaygroundApi playgrounds = new PlaygroundApi(mockMvc, objectMapper);
        long mine = playgrounds.createPlayground(cseCr, "Inventory team", "PRIVATE");
        long notMine = playgrounds.createPlayground(student, "Someone else's team", "PRIVATE");
        fx.perform(cseCr, patch(PATH + "/{id}/links", id), Map.of("linkedPlaygroundId", notMine, "expectedVersion", 2))
                .andExpect(status().isForbidden());
        fx.perform(cseCr, patch(PATH + "/{id}/links", id), Map.of("linkedPlaygroundId", 9_999_999L, "expectedVersion", 2))
                .andExpect(status().isNotFound());
        fx.perform(cseCr, patch(PATH + "/{id}/links", id), Map.of("linkedPlaygroundId", mine, "expectedVersion", 2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.linkedPlaygroundId").value(mine));
        fx.perform(student, get(PATH + "/{id}", id), null)
                .andExpect(jsonPath("$.data.linkedPlaygroundTitle").value("Inventory team"));

        // A CR of another department cannot touch a CSE project; a plain student never can.
        TestUser eeeCr = fx.user("EEE CR", "EEE", "1-1", RoleName.ROLE_STUDENT, RoleName.ROLE_CR);
        fx.perform(eeeCr, patch(PATH + "/{id}/links", id), Map.of("submissionLink", "https://x.org/a", "expectedVersion", 3))
                .andExpect(status().isForbidden());
        fx.perform(student, patch(PATH + "/{id}/links", id), Map.of("submissionLink", "https://x.org/a", "expectedVersion", 3))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Validation: past due date, non-teacher approver, reversed team size and bad Year-Term are 400; V18 CHECKs hold")
    void shouldValidateProposals() throws Exception {
        Map<String, Object> past = proposal(cseCourse, teacher, "Late");
        past.put("dueAt", Instant.now().minus(Duration.ofDays(1)).toString());
        fx.perform(cseCr, post(PATH), past).andExpect(status().isBadRequest());

        fx.perform(cseCr, post(PATH), proposal(cseCourse, student, "Student approver")).andExpect(status().isBadRequest());

        Map<String, Object> reversed = proposal(cseCourse, teacher, "Reversed");
        reversed.put("teamSizeMin", 5);
        reversed.put("teamSizeMax", 2);
        fx.perform(cseCr, post(PATH), reversed).andExpect(status().isBadRequest());

        Map<String, Object> badTerm = proposal(cseCourse, teacher, "Bad term");
        badTerm.put("targetYearTerm", "5-1");
        fx.perform(cseCr, post(PATH), badTerm).andExpect(status().isBadRequest());

        fx.perform(cseCr, post(PATH), proposal(cseCourse, teacher, "x".repeat(151))).andExpect(status().isBadRequest());

        long id = propose(cseCr, proposal(cseCourse, teacher, "Constraint check")).get("id").asLong();
        assertThrows(DataIntegrityViolationException.class, () -> jdbcTemplate.update(
                "UPDATE academic_projects SET submission_link = 'ftp://files' WHERE id = ?", id));
    }

    private List<Long> ids(org.springframework.test.web.servlet.ResultActions result) throws Exception {
        List<Long> ids = new ArrayList<>();
        fx.json(result.andExpect(status().isOk())).get("data").forEach(n -> ids.add(n.get("id").asLong()));
        return ids;
    }
}
