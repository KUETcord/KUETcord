package com.kuetcord.pulse.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.model.RoleName;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.auth.repository.RoleRepository;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.auth.service.JwtTokenService;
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
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Phase 7 Campus Pulse: Year-Term / Department / Batch targeting and CR batch notices (V18). */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class AnnouncementTargetingIntegrationTest {

    private static final String PATH = "/api/v1/announcements";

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
    private TestUser student;
    private String org;

    @BeforeEach
    void setUp() {
        rateLimitingFilter.clearBuckets();
        fx = new AcademicFixtures(mockMvc, objectMapper, userRepository, roleRepository, jwtTokenService, courseRepository);
        cseCr = fx.user("Karim Rahman", "CSE", "3-1", RoleName.ROLE_STUDENT, RoleName.ROLE_CR);
        teacher = fx.user("Prof. Dr. Hasan Mahmud", "CSE", null, RoleName.ROLE_TEACHER);
        student = fx.user("Sadia Afrin", "CSE", "3-1", RoleName.ROLE_STUDENT);
        org = "PULSE_" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
    }

    private Map<String, Object> notice(String title, String yearTerm, String department) {
        Map<String, Object> body = new HashMap<>();
        body.put("organization", org);
        body.put("category", "ACADEMIC");
        body.put("title", title);
        body.put("body", "Details inside.");
        if (yearTerm != null) {
            body.put("targetYearTerm", yearTerm);
        }
        if (department != null) {
            body.put("targetDepartment", department);
        }
        return body;
    }

    @Test
    @DisplayName("CR notice: batch-scoped, defaults to the CR's department, carries the CR role")
    void crPostsBatchNotice() throws Exception {
        fx.perform(cseCr, post(PATH), notice("Lab report deadline moved", "3-1", null))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.authorRole").value("CR"))
                .andExpect(jsonPath("$.data.targetDepartment").value("CSE"))
                .andExpect(jsonPath("$.data.targetYearTerm").value("3-1"));

        fx.perform(cseCr, post(PATH), notice("No Year-Term", null, "CSE")).andExpect(status().isBadRequest());
        fx.perform(cseCr, post(PATH), notice("Other department", "3-1", "EEE")).andExpect(status().isForbidden());
        fx.perform(student, post(PATH), notice("Student post", "3-1", "CSE")).andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Staff notices may target anything or everyone; they carry the STAFF role")
    void staffTargetsFreely() throws Exception {
        fx.perform(teacher, post(PATH), notice("EEE 2-2 viva schedule", "2-2", "eee"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.authorRole").value("STAFF"))
                .andExpect(jsonPath("$.data.targetDepartment").value("EEE"));
        fx.perform(teacher, post(PATH), notice("Campus-wide holiday", null, null))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.targetDepartment").doesNotExist())
                .andExpect(jsonPath("$.data.targetYearTerm").doesNotExist());
        fx.perform(teacher, post(PATH), notice("Bad term", "9-1", null)).andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("My Batch feed: own batch + department-wide + campus-wide notices, never another batch's")
    void myBatchFeedScopesNotices() throws Exception {
        fx.perform(cseCr, post(PATH), notice("CSE 3-1 notice", "3-1", null)).andExpect(status().isCreated());
        fx.perform(teacher, post(PATH), notice("CSE-wide notice", null, "CSE")).andExpect(status().isCreated());
        fx.perform(teacher, post(PATH), notice("Campus-wide notice", null, null)).andExpect(status().isCreated());
        fx.perform(teacher, post(PATH), notice("CSE 2-2 notice", "2-2", "CSE")).andExpect(status().isCreated());
        fx.perform(teacher, post(PATH), notice("EEE 3-1 notice", "3-1", "EEE")).andExpect(status().isCreated());

        assertEquals(List.of("Campus-wide notice", "CSE-wide notice", "CSE 3-1 notice"),
                titles(fx.json(fx.perform(student, get(PATH).param("organization", org)
                        .param("department", "CSE").param("yearTerm", "3-1"), null).andExpect(status().isOk()))));
        assertEquals(5, fx.json(fx.perform(student, get(PATH).param("organization", org), null))
                .at("/data/totalItems").asInt());
    }

    @Test
    @DisplayName("V18: the database rejects a CR notice without a department and Year-Term")
    void databaseEnforcesCrScope() {
        Long authorId = cseCr.id();
        assertThrows(DataIntegrityViolationException.class, () -> jdbcTemplate.update("""
                INSERT INTO announcements (organization, category, title, body, author_id, author_role)
                VALUES ('X', 'ACADEMIC', 'Unscoped CR notice', 'Body', ?, 'CR')
                """, authorId));
    }

    private static List<String> titles(JsonNode response) {
        List<String> titles = new ArrayList<>();
        response.at("/data/items").forEach(item -> titles.add(item.get("title").asText()));
        return titles;
    }
}
