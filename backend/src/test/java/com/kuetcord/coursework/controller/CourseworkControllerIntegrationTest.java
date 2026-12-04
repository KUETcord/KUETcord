package com.kuetcord.coursework.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.model.RoleName;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.auth.repository.RoleRepository;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.auth.service.JwtTokenService;
import com.kuetcord.cthub.model.CourseOffering;
import com.kuetcord.cthub.repository.CourseOfferingRepository;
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
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Assignment Hub and Presentation Hub over HTTP with real JWTs and PostgreSQL 16 (rolled back per test). */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class CourseworkControllerIntegrationTest {

    private static final String PATH = "/api/v1/coursework";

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
    private TestUser eeeTeacher;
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
        eeeTeacher = fx.user("Dr. Farhana Akter", "EEE", null, RoleName.ROLE_TEACHER);
        student = fx.user("Sadia Afrin", "CSE", "1-1", RoleName.ROLE_STUDENT);
        moderator = fx.user("Hub Moderator", "CSE", null, RoleName.ROLE_MODERATOR);
        cseCourse = fx.course("CSE 1101", "CSE", "1-1");
        eeeCourse = fx.course("EEE 1107", "EEE", "1-1");
    }

    private Map<String, Object> item(String type, CourseOffering course, TestUser approver, String title) {
        Map<String, Object> body = new HashMap<>();
        body.put("workType", type);
        body.put("courseOfferingId", course.getId());
        body.put("teacherId", approver.id());
        body.put("title", title);
        body.put("description", "Follow the template on the course page.");
        body.put("dueAt", Instant.now().plus(Duration.ofDays(7)).toString());
        body.put("locationOrRoom", "PRESENTATION".equals(type) ? "Room 304" : null);
        return body;
    }

    private JsonNode propose(TestUser by, Map<String, Object> body) throws Exception {
        return fx.json(fx.perform(by, post(PATH), body).andExpect(status().isCreated())).get("data");
    }

    @Test
    @DisplayName("Propose: CR's assignment is UNVERIFIED for their own batch and audited; students cannot propose")
    void shouldProposeAssignmentForOwnBatch() throws Exception {
        JsonNode a = propose(cseCr, item("ASSIGNMENT", cseCourse, teacher, "Lab report 1: number systems"));

        assertEquals("ASSIGNMENT", a.get("workType").asText());
        assertEquals("UNVERIFIED", a.get("status").asText());
        assertEquals("CSE", a.get("targetDepartment").asText());
        assertEquals("1-1", a.get("targetYearTerm").asText());
        assertFalse(a.get("crossDepartment").asBoolean());
        assertEquals("Prof. Dr. Hasan Mahmud", a.at("/assignedTeacher/displayName").asText());
        assertEquals(0, a.get("version").asLong());

        fx.perform(student, get(PATH + "/{id}", a.get("id").asLong()), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.history.length()").value(1))
                .andExpect(jsonPath("$.data.history[0].action").value("PROPOSED"))
                .andExpect(jsonPath("$.data.history[0].changedBy.displayName").value("Karim Rahman"));

        fx.perform(student, post(PATH), item("ASSIGNMENT", cseCourse, teacher, "Student tries")).andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Cross-department: CSE CR may post EEE 1107 work for CSE 1-1, but never target EEE (403); staff may")
    void shouldApplyCrOwnDepartmentRule() throws Exception {
        JsonNode p = propose(cseCr, item("PRESENTATION", eeeCourse, eeeTeacher, "Circuit analysis talk"));
        assertEquals("CSE", p.get("targetDepartment").asText());
        assertEquals("EEE", p.get("courseDepartment").asText());
        assertTrue(p.get("crossDepartment").asBoolean());
        assertEquals("Room 304", p.get("locationOrRoom").asText());

        Map<String, Object> eeeTargeted = item("ASSIGNMENT", eeeCourse, eeeTeacher, "Not my department");
        eeeTargeted.put("targetDepartment", "EEE");
        fx.perform(cseCr, post(PATH), eeeTargeted).andExpect(status().isForbidden());

        Map<String, Object> staff = item("ASSIGNMENT", cseCourse, teacher, "For EEE students");
        staff.put("targetDepartment", "eee");
        assertEquals("EEE", propose(moderator, staff).get("targetDepartment").asText());
    }

    @Test
    @DisplayName("Filters: by type (hubs never mix), by target batch not course department, by Year-Term")
    void shouldFilterByTypeAndTargetBatch() throws Exception {
        long assignment = propose(cseCr, item("ASSIGNMENT", eeeCourse, eeeTeacher, "EEE 1107 problem set")).get("id").asLong();
        long presentation = propose(cseCr, item("PRESENTATION", cseCourse, teacher, "CSE 1101 talk")).get("id").asLong();
        Map<String, Object> laterTerm = item("ASSIGNMENT", cseCourse, teacher, "Other term");
        laterTerm.put("targetYearTerm", "2-1");
        long otherTerm = propose(teacher, laterTerm).get("id").asLong();

        List<Long> cseAssignments = ids(fx.perform(student, get(PATH).param("type", "ASSIGNMENT")
                .param("department", "cse").param("yearTerm", "1-1"), null));
        assertTrue(cseAssignments.contains(assignment), "CSE 1-1 sees its EEE 1107 assignment");
        assertFalse(cseAssignments.contains(presentation), "the Assignment Hub never lists presentations");
        assertFalse(cseAssignments.contains(otherTerm), "2-1 work is not in the 1-1 view");

        List<Long> csePresentations = ids(fx.perform(student, get(PATH).param("type", "PRESENTATION")
                .param("department", "CSE").param("yearTerm", "1-1"), null));
        assertTrue(csePresentations.contains(presentation));
        assertFalse(csePresentations.contains(assignment));

        assertTrue(ids(fx.perform(student, get(PATH).param("type", "ASSIGNMENT").param("department", "EEE")
                .param("courseId", String.valueOf(eeeCourse.getId())), null)).isEmpty(), "EEE's feed does not get CSE's work");
        fx.perform(student, get(PATH).param("yearTerm", "9-9"), null).andExpect(status().isBadRequest());
        fx.perform(student, get(PATH).param("type", "ESSAY"), null).andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("Lifecycle: only the assigned teacher approves; stale versions 409; reschedule moves room; cancelled is final")
    void shouldRunLifecycleWithOptimisticLocking() throws Exception {
        long id = propose(cseCr, item("PRESENTATION", cseCourse, teacher, "Sorting algorithms")).get("id").asLong();

        fx.perform(eeeTeacher, post(PATH + "/{id}/verify", id), Map.of("expectedVersion", 0)).andExpect(status().isForbidden());
        fx.perform(cseCr, post(PATH + "/{id}/verify", id), Map.of("expectedVersion", 0)).andExpect(status().isForbidden());
        fx.perform(teacher, post(PATH + "/{id}/verify", id), Map.of("expectedVersion", 5)).andExpect(status().isConflict());
        fx.perform(teacher, post(PATH + "/{id}/verify", id), Map.of("expectedVersion", 0, "note", "Slot confirmed"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("VERIFIED"))
                .andExpect(jsonPath("$.data.verifiedBy.displayName").value("Prof. Dr. Hasan Mahmud"))
                .andExpect(jsonPath("$.data.version").value(1));
        fx.perform(teacher, post(PATH + "/{id}/verify", id), Map.of("expectedVersion", 1)).andExpect(status().isConflict());

        String newDue = Instant.now().plus(Duration.ofDays(10)).toString();
        fx.perform(cseCr, post(PATH + "/{id}/reschedule", id),
                        Map.of("newDueAt", newDue, "reason", "Room booked for a seminar", "locationOrRoom", "Gallery 2", "expectedVersion", 1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("RESCHEDULED"))
                .andExpect(jsonPath("$.data.locationOrRoom").value("Gallery 2"));
        fx.perform(teacher, post(PATH + "/{id}/cancel", id), Map.of("reason", "Merged into the final viva", "expectedVersion", 2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("CANCELLED"));
        fx.perform(cseCr, post(PATH + "/{id}/reschedule", id), Map.of("newDueAt", newDue, "reason", "Again", "expectedVersion", 3))
                .andExpect(status().isConflict());

        fx.perform(student, get(PATH + "/{id}", id), null)
                .andExpect(jsonPath("$.data.history.length()").value(4))
                .andExpect(jsonPath("$.data.history[0].action").value("CANCELLED"))
                .andExpect(jsonPath("$.data.history[1].action").value("RESCHEDULED"))
                .andExpect(jsonPath("$.data.history[1].reason").value("Room booked for a seminar"))
                .andExpect(jsonPath("$.data.history[1].previousStatus").value("VERIFIED"));
    }

    @Test
    @DisplayName("Links: CRs and the teacher post and clear links anytime; unsafe schemes 400; other-dept CR and students 403")
    void shouldManageLinks() throws Exception {
        long id = propose(cseCr, item("ASSIGNMENT", cseCourse, teacher, "Lab report 2")).get("id").asLong();

        fx.perform(cseCr, patch(PATH + "/{id}/links", id), Map.of(
                        "submissionLink", "https://classroom.google.com/c/abc", "submittedListLink", "https://docs.google.com/sheet",
                        "expectedVersion", 0))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.submissionLink").value("https://classroom.google.com/c/abc"))
                .andExpect(jsonPath("$.data.version").value(1));
        fx.perform(teacher, patch(PATH + "/{id}/links", id), Map.of("submissionLink", "", "expectedVersion", 1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.submissionLink").doesNotExist())
                .andExpect(jsonPath("$.data.submittedListLink").value("https://docs.google.com/sheet"));
        fx.perform(cseCr, patch(PATH + "/{id}/links", id), Map.of("submissionLink", "javascript:alert(1)", "expectedVersion", 2))
                .andExpect(status().isBadRequest());
        fx.perform(cseCr, patch(PATH + "/{id}/links", id), Map.of("expectedVersion", 2)).andExpect(status().isBadRequest());

        TestUser eeeCr = fx.user("EEE CR", "EEE", "1-1", RoleName.ROLE_STUDENT, RoleName.ROLE_CR);
        fx.perform(eeeCr, patch(PATH + "/{id}/links", id), Map.of("submissionLink", "https://x.org/a", "expectedVersion", 2))
                .andExpect(status().isForbidden());
        fx.perform(student, patch(PATH + "/{id}/links", id), Map.of("submissionLink", "https://x.org/a", "expectedVersion", 2))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Validation: missing type, past due, non-teacher approver, bad Year-Term, long title 400; V17 CHECKs hold")
    void shouldValidateProposals() throws Exception {
        Map<String, Object> noType = item("ASSIGNMENT", cseCourse, teacher, "No type");
        noType.remove("workType");
        fx.perform(cseCr, post(PATH), noType).andExpect(status().isBadRequest());

        Map<String, Object> past = item("ASSIGNMENT", cseCourse, teacher, "Late");
        past.put("dueAt", Instant.now().minus(Duration.ofDays(1)).toString());
        fx.perform(cseCr, post(PATH), past).andExpect(status().isBadRequest());

        fx.perform(cseCr, post(PATH), item("ASSIGNMENT", cseCourse, student, "Student approver")).andExpect(status().isBadRequest());

        Map<String, Object> badTerm = item("ASSIGNMENT", cseCourse, teacher, "Bad term");
        badTerm.put("targetYearTerm", "5-1");
        fx.perform(cseCr, post(PATH), badTerm).andExpect(status().isBadRequest());

        Map<String, Object> badLink = item("ASSIGNMENT", cseCourse, teacher, "Bad link");
        badLink.put("submissionLink", "ftp://files.kuet.ac.bd");
        fx.perform(cseCr, post(PATH), badLink).andExpect(status().isBadRequest());

        fx.perform(cseCr, post(PATH), item("ASSIGNMENT", cseCourse, teacher, "x".repeat(151))).andExpect(status().isBadRequest());

        long id = propose(cseCr, item("ASSIGNMENT", cseCourse, teacher, "Constraint check")).get("id").asLong();
        assertThrows(DataIntegrityViolationException.class, () -> jdbcTemplate.update(
                "UPDATE coursework_items SET submission_link = 'ftp://files' WHERE id = ?", id));
    }

    @Test
    @DisplayName("V17 CHECK: work_type is ASSIGNMENT or PRESENTATION even for writes that bypass the API")
    void shouldRejectUnknownWorkTypeInDatabase() throws Exception {
        // Separate test: PostgreSQL aborts the transaction after the first constraint violation.
        long id = propose(cseCr, item("PRESENTATION", cseCourse, teacher, "Type check")).get("id").asLong();
        assertThrows(DataIntegrityViolationException.class, () -> jdbcTemplate.update(
                "UPDATE coursework_items SET work_type = 'ESSAY' WHERE id = ?", id));
    }

    private List<Long> ids(ResultActions result) throws Exception {
        List<Long> ids = new ArrayList<>();
        fx.json(result.andExpect(status().isOk())).get("data").forEach(n -> ids.add(n.get("id").asLong()));
        return ids;
    }
}
