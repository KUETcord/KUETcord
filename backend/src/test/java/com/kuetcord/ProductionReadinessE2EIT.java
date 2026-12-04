package com.kuetcord;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.admin.dto.AdminCreateUserRequest;
import com.kuetcord.admin.dto.AdminUpdateUserRequest;
import com.kuetcord.auth.dto.UpdateProfileRequest;
import com.kuetcord.auth.model.Role;
import com.kuetcord.auth.model.RoleName;
import com.kuetcord.auth.model.User;
import com.kuetcord.auth.model.UserStatus;
import com.kuetcord.auth.ratelimit.RateLimitingFilter;
import com.kuetcord.auth.repository.RoleRepository;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.auth.service.JwtTokenService;
import com.kuetcord.auth.service.PasswordService;
import com.kuetcord.calendar.model.CalendarEventType;
import com.kuetcord.coursework.dto.CreateCourseworkRequest;
import com.kuetcord.coursework.model.CourseworkType;
import com.kuetcord.cthub.dto.CreateCourseOfferingRequest;
import com.kuetcord.cthub.dto.CreateCtEventRequest;
import com.kuetcord.cthub.dto.RoomAllocationDto;
import com.kuetcord.cthub.model.AssessmentType;
import com.kuetcord.projecthub.dto.CreateProjectRequest;
import com.kuetcord.termhub.dto.UpsertTermFinalScheduleRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.StreamSupport;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Production-readiness end-to-end integration test suite validating:
 * <ol>
 *   <li>Unified 7-hub Academic Calendar sync and strict cross-department isolation.</li>
 *   <li>Security, RBAC boundaries, privilege-escalation defense, and XSS/abuse-case rejection.</li>
 *   <li>Production observability (/actuator/health) and CORS preflight contracts.</li>
 * </ol>
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ProductionReadinessE2EIT {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RoleRepository roleRepository;

    @Autowired
    private PasswordService passwordService;

    @Autowired
    private JwtTokenService jwtTokenService;

    @Autowired
    private RateLimitingFilter rateLimitingFilter;

    @BeforeEach
    void clearRateLimitBuckets() {
        rateLimitingFilter.clearBuckets();
    }

    @Test
    @DisplayName("Test 1 — Unified 7-Hub Calendar & Cross-Dept Isolation E2E")
    void unifiedSevenHubCalendarAndCrossDeptIsolation() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 6);

        User admin = createVerifiedUser("pr.admin." + suffix + "@kuet.ac.bd", "PR Admin " + suffix, "CSE", "3-2", Set.of(RoleName.ROLE_ADMIN));
        User moderator = createVerifiedUser("pr.mod." + suffix + "@kuet.ac.bd", "PR Moderator " + suffix, "CSE", "3-2", Set.of(RoleName.ROLE_MODERATOR));
        User cseCr = createVerifiedUser("pr.csecr." + suffix + "@stud.kuet.ac.bd", "CSE CR " + suffix, "CSE", "3-2", Set.of(RoleName.ROLE_STUDENT, RoleName.ROLE_CR));
        User eeeCr = createVerifiedUser("pr.eeecr." + suffix + "@stud.kuet.ac.bd", "EEE CR " + suffix, "EEE", "3-2", Set.of(RoleName.ROLE_STUDENT, RoleName.ROLE_CR));
        User cseStudent = createVerifiedUser("pr.csestu." + suffix + "@stud.kuet.ac.bd", "CSE Student " + suffix, "CSE", "3-2", Set.of(RoleName.ROLE_STUDENT));
        User teacher1 = createVerifiedUser("pr.t1." + suffix + "@cse.kuet.ac.bd", "Dr. One " + suffix, "CSE", null, Set.of(RoleName.ROLE_TEACHER));
        User teacher2 = createVerifiedUser("pr.t2." + suffix + "@eee.kuet.ac.bd", "Dr. Two " + suffix, "EEE", null, Set.of(RoleName.ROLE_TEACHER));

        String adminJwt = jwtTokenService.generateToken(admin);
        String modJwt = jwtTokenService.generateToken(moderator);
        String cseCrJwt = jwtTokenService.generateToken(cseCr);
        String eeeCrJwt = jwtTokenService.generateToken(eeeCr);
        String cseStudentJwt = jwtTokenService.generateToken(cseStudent);

        // Sanity check moderator access to admin directory
        mockMvc.perform(get("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + modJwt))
                .andExpect(status().isOk());

        // Admin creates CSE 3220 (3-2) and cross-department EEE 1107 (3-2)
        String cseCode = "CSE 3220-" + suffix.toUpperCase();
        String eeeCode = "EEE 1107-" + suffix.toUpperCase();
        long cseCourseId = createCourse(adminJwt, cseCode, "Software Engineering Lab", "CSE", "3-2");
        long eeeCourseId = createCourse(adminJwt, eeeCode, "Basic Electrical Engineering", "EEE", "3-2");

        Instant baseTime = Instant.now().plus(7, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS);
        LocalDate termFinalDate = LocalDate.ofInstant(baseTime.plus(2, ChronoUnit.DAYS), ZoneOffset.UTC);

        String ctTitle = "PR CT-1 Multi-Room " + suffix;
        String labTitle = "PR Labtest-1 Spring " + suffix;
        String quizTitle = "PR Quiz-1 Cross-Dept EEE1107 " + suffix;
        String assignmentTitle = "PR Assignment-1 Cross-Dept " + suffix;
        String presentationTitle = "PR Presentation-1 Architecture " + suffix;
        String projectTitle = "PR Project-1 KUETcord Capstone " + suffix;

        // 1. CT (multi-room roll ranges + 2 combined teachers)
        CreateCtEventRequest ctReq = new CreateCtEventRequest(
                cseCourseId,
                teacher1.getId(),
                teacher2.getId(),
                ctTitle,
                baseTime,
                45,
                "Concurrency, Outbox, and Caching",
                null,
                "2k21",
                List.of(
                        new RoomAllocationDto(1, 60, "CSE-101"),
                        new RoomAllocationDto(61, 120, "CSE-102")
                ),
                "CSE",
                "3-2",
                AssessmentType.CT
        );
        mockMvc.perform(post("/api/v1/ct/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseCrJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(ctReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.assessmentType").value("CT"))
                .andExpect(jsonPath("$.data.coTeacherId").value(teacher2.getId()))
                .andExpect(jsonPath("$.data.roomAllocations.length()").value(2));

        // 2. LABTEST
        CreateCtEventRequest labReq = new CreateCtEventRequest(
                cseCourseId,
                teacher1.getId(),
                null,
                labTitle,
                baseTime.plus(1, ChronoUnit.DAYS),
                90,
                "REST APIs & Flyway",
                "CSE Software Lab-1",
                "2k21",
                List.of(new RoomAllocationDto(1, 60, "CSE Software Lab-1")),
                "CSE",
                "3-2",
                AssessmentType.LABTEST
        );
        mockMvc.perform(post("/api/v1/ct/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseCrJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(labReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.assessmentType").value("LABTEST"));

        // 3. QUIZ (cross-department EEE 1107 targeted at CSE 3-2)
        CreateCtEventRequest quizReq = new CreateCtEventRequest(
                eeeCourseId,
                teacher2.getId(),
                null,
                quizTitle,
                baseTime.plus(3, ChronoUnit.DAYS),
                25,
                "AC Circuits & Phasors",
                "CSE-204",
                "2k21",
                List.of(new RoomAllocationDto(1, 120, "CSE-204")),
                "CSE",
                "3-2",
                AssessmentType.QUIZ
        );
        mockMvc.perform(post("/api/v1/ct/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseCrJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(quizReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.assessmentType").value("QUIZ"))
                .andExpect(jsonPath("$.data.courseDepartment").value("EEE"))
                .andExpect(jsonPath("$.data.targetDepartment").value("CSE"));

        // 4. TERM_FINAL (with central multi-room roll ranges & cross-dept EEE 1107 row)
        UpsertTermFinalScheduleRequest termFinalReq = new UpsertTermFinalScheduleRequest(
                "CSE 3-2 Term Final Routine " + suffix,
                "CSE",
                "3-2",
                "2k21",
                "2025-2026",
                LocalTime.of(9, 30),
                LocalTime.of(12, 30),
                null,
                List.of(
                        new RoomAllocationDto(1, 40, "CSE-101"),
                        new RoomAllocationDto(41, 80, "CSE-105"),
                        new RoomAllocationDto(81, 121, "CSE-102")
                ),
                List.of(new UpsertTermFinalScheduleRequest.ExamRowRequest(
                        termFinalDate,
                        eeeCourseId,
                        null,
                        null,
                        null
                ))
        );
        mockMvc.perform(post("/api/v1/term-finals")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseCrJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(termFinalReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.roomAllocations.length()").value(3));

        // 5. ASSIGNMENT (valid https:// submissionLink, cross-dept EEE 1107 targeted at CSE 3-2)
        CreateCourseworkRequest assignmentReq = new CreateCourseworkRequest(
                CourseworkType.ASSIGNMENT,
                eeeCourseId,
                teacher2.getId(),
                assignmentTitle,
                "Solve problem set 1-5 and upload PDF",
                baseTime.plus(4, ChronoUnit.DAYS),
                null,
                "https://classroom.google.com/c/kuetcord-" + suffix,
                null,
                "CSE",
                "3-2",
                "2k21"
        );
        mockMvc.perform(post("/api/v1/coursework")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseCrJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(assignmentReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.workType").value("ASSIGNMENT"));

        // 6. PRESENTATION
        CreateCourseworkRequest presentationReq = new CreateCourseworkRequest(
                CourseworkType.PRESENTATION,
                cseCourseId,
                teacher1.getId(),
                presentationTitle,
                "10-minute system architecture walkthrough",
                baseTime.plus(5, ChronoUnit.DAYS),
                "CSE Seminar Room",
                "https://forms.gle/kuetcord-slides-" + suffix,
                null,
                "CSE",
                "3-2",
                "2k21"
        );
        mockMvc.perform(post("/api/v1/coursework")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseCrJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(presentationReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.workType").value("PRESENTATION"));

        // 7. PROJECT (valid https:// submissionLink)
        CreateProjectRequest projectReq = new CreateProjectRequest(
                cseCourseId,
                teacher1.getId(),
                projectTitle,
                "Full-stack campus collaboration platform",
                baseTime.plus(6, ChronoUnit.DAYS),
                "CSE Software Lab-2",
                2,
                4,
                "https://github.com/kuetcord/project-" + suffix,
                null,
                "CSE",
                "3-2",
                "2k21",
                null
        );
        mockMvc.perform(post("/api/v1/course-projects")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseCrJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(projectReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.title").value(projectTitle));

        // Verify unified CSE 3-2 Calendar contains ALL 7 CalendarEventType values
        Instant from = baseTime.minus(2, ChronoUnit.DAYS);
        Instant to = baseTime.plus(10, ChronoUnit.DAYS);

        MvcResult cseCalRes = mockMvc.perform(get("/api/v1/calendar/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseStudentJwt)
                        .param("from", from.toString())
                        .param("to", to.toString())
                        .param("department", "CSE")
                        .param("yearTerm", "3-2"))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode cseEvents = objectMapper.readTree(cseCalRes.getResponse().getContentAsString()).path("data");
        Set<CalendarEventType> presentTypes = StreamSupport.stream(cseEvents.spliterator(), false)
                .map(node -> CalendarEventType.valueOf(node.path("type").asText()))
                .collect(Collectors.toSet());

        assertEquals(
                EnumSet.allOf(CalendarEventType.class),
                presentTypes,
                "Expected all 7 CalendarEventType values on CSE 3-2 calendar, got: " + presentTypes
        );

        Set<String> cseTitles = StreamSupport.stream(cseEvents.spliterator(), false)
                .map(node -> node.path("title").asText())
                .collect(Collectors.toSet());
        assertTrue(cseTitles.contains(ctTitle), "CT missing from CSE 3-2 calendar");
        assertTrue(cseTitles.contains(labTitle), "LABTEST missing from CSE 3-2 calendar");
        assertTrue(cseTitles.contains(quizTitle), "Cross-dept QUIZ missing from CSE 3-2 calendar");
        assertTrue(cseTitles.contains(assignmentTitle), "Cross-dept ASSIGNMENT missing from CSE 3-2 calendar");
        assertTrue(cseTitles.contains(presentationTitle), "PRESENTATION missing from CSE 3-2 calendar");
        assertTrue(cseTitles.contains(projectTitle), "PROJECT missing from CSE 3-2 calendar");
        assertTrue(
                StreamSupport.stream(cseEvents.spliterator(), false)
                        .anyMatch(n -> "TERM_FINAL".equals(n.path("type").asText()) && eeeCode.equals(n.path("courseCode").asText())),
                "Cross-dept TERM_FINAL for EEE 1107 missing from CSE 3-2 calendar"
        );

        // Verify strict cross-dept isolation: EEE 3-2 calendar sees ZERO of CSE's events (not even EEE 1107 targeted at CSE)
        MvcResult eeeCalRes = mockMvc.perform(get("/api/v1/calendar/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + eeeCrJwt)
                        .param("from", from.toString())
                        .param("to", to.toString())
                        .param("department", "EEE")
                        .param("yearTerm", "3-2"))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode eeeEvents = objectMapper.readTree(eeeCalRes.getResponse().getContentAsString()).path("data");
        Set<String> cseCreatedTitles = Set.of(ctTitle, labTitle, quizTitle, assignmentTitle, presentationTitle, projectTitle);
        boolean leakedByTitle = StreamSupport.stream(eeeEvents.spliterator(), false)
                .anyMatch(n -> cseCreatedTitles.contains(n.path("title").asText()));
        boolean leakedByCrossDeptCourse = StreamSupport.stream(eeeEvents.spliterator(), false)
                .anyMatch(n -> eeeCode.equals(n.path("courseCode").asText()) || cseCode.equals(n.path("courseCode").asText()));

        assertFalse(leakedByTitle, "CSE hub events leaked into EEE 3-2 calendar: " + eeeEvents);
        assertFalse(leakedByCrossDeptCourse, "Cross-dept EEE 1107 events targeted at CSE leaked into EEE 3-2 calendar: " + eeeEvents);
    }

    @Test
    @DisplayName("Test 2 — Security, RBAC & XSS/Abuse-Case Matrix")
    void securityRbacAndAbuseCaseMatrix() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 6);

        User admin = createVerifiedUser("sec.admin." + suffix + "@kuet.ac.bd", "Sec Admin", "CSE", "3-2", Set.of(RoleName.ROLE_ADMIN));
        User moderator = createVerifiedUser("sec.mod." + suffix + "@kuet.ac.bd", "Sec Moderator", "CSE", "3-2", Set.of(RoleName.ROLE_MODERATOR));
        User cseCr = createVerifiedUser("sec.cr." + suffix + "@stud.kuet.ac.bd", "Sec CSE CR", "CSE", "3-2", Set.of(RoleName.ROLE_STUDENT, RoleName.ROLE_CR));
        User student = createVerifiedUser("sec.stu." + suffix + "@stud.kuet.ac.bd", "Sec Student", "CSE", "3-2", Set.of(RoleName.ROLE_STUDENT));
        User teacher = createVerifiedUser("sec.t." + suffix + "@cse.kuet.ac.bd", "Sec Teacher", "CSE", null, Set.of(RoleName.ROLE_TEACHER));

        String adminJwt = jwtTokenService.generateToken(admin);
        String modJwt = jwtTokenService.generateToken(moderator);
        String cseCrJwt = jwtTokenService.generateToken(cseCr);
        String studentJwt = jwtTokenService.generateToken(student);

        long cseCourseId = createCourse(adminJwt, "CSE 3299-" + suffix.toUpperCase(), "Security Engineering", "CSE", "3-2");
        Instant futureAt = Instant.now().plus(5, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS);

        // 1. Unauthenticated requests -> 401
        mockMvc.perform(get("/api/v1/me")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/admin/users")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/notifications")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/calendar/events")).andExpect(status().isUnauthorized());

        // 2. STUDENT attempting privileged mutations -> 403
        mockMvc.perform(post("/api/v1/admin/courses")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new CreateCourseOfferingRequest(
                                "CSE 9999-" + suffix.toUpperCase(), "Unauthorized Course", "CSE", "3-2", "2025-2026"
                        ))))
                .andExpect(status().isForbidden());

        UpsertTermFinalScheduleRequest validTermFinal = new UpsertTermFinalScheduleRequest(
                "Student Forbidden Routine " + suffix,
                "CSE",
                "3-2",
                "2k21",
                "2025-2026",
                LocalTime.of(9, 30),
                LocalTime.of(12, 30),
                "CSE-101",
                null,
                List.of(new UpsertTermFinalScheduleRequest.ExamRowRequest(
                        LocalDate.now(ZoneOffset.UTC).plusDays(10),
                        cseCourseId,
                        null,
                        null,
                        null
                ))
        );
        mockMvc.perform(post("/api/v1/term-finals")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(validTermFinal)))
                .andExpect(status().isForbidden());

        CreateCtEventRequest validCt = new CreateCtEventRequest(
                cseCourseId,
                teacher.getId(),
                null,
                "Student Forbidden CT " + suffix,
                futureAt,
                30,
                "Topics",
                "CSE-101",
                "2k21",
                null,
                "CSE",
                "3-2",
                AssessmentType.CT
        );
        mockMvc.perform(post("/api/v1/ct/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(validCt)))
                .andExpect(status().isForbidden());

        // 3. MODERATOR attempting to create or grant ROLE_ADMIN -> 403
        AdminCreateUserRequest modCreateAdminReq = new AdminCreateUserRequest(
                "rogue.admin." + suffix + "@kuet.ac.bd",
                "Rogue Admin",
                "CSE",
                null,
                null,
                null,
                null,
                "StrongPass123!",
                Set.of(RoleName.ROLE_ADMIN)
        );
        mockMvc.perform(post("/api/v1/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + modJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(modCreateAdminReq)))
                .andExpect(status().isForbidden());

        AdminUpdateUserRequest modGrantAdminReq = new AdminUpdateUserRequest(
                null, null, null, null, null, null, Set.of(RoleName.ROLE_ADMIN), null, null, null
        );
        mockMvc.perform(put("/api/v1/admin/users/" + student.getId())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + modJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(modGrantAdminReq)))
                .andExpect(status().isForbidden());

        // 4. CSE CR attempting to create TERM_FINAL or CT for targetDepartment = "EEE" -> 403
        UpsertTermFinalScheduleRequest eeeTermFinal = new UpsertTermFinalScheduleRequest(
                "Cross-Dept Forbidden Term Final " + suffix,
                "EEE",
                "3-2",
                "2k21",
                "2025-2026",
                LocalTime.of(9, 30),
                LocalTime.of(12, 30),
                "EEE-101",
                null,
                List.of(new UpsertTermFinalScheduleRequest.ExamRowRequest(
                        LocalDate.now(ZoneOffset.UTC).plusDays(11),
                        cseCourseId,
                        null,
                        null,
                        null
                ))
        );
        mockMvc.perform(post("/api/v1/term-finals")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseCrJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(eeeTermFinal)))
                .andExpect(status().isForbidden());

        CreateCtEventRequest eeeCt = new CreateCtEventRequest(
                cseCourseId,
                teacher.getId(),
                null,
                "Cross-Dept Forbidden CT " + suffix,
                futureAt,
                30,
                "Topics",
                "EEE-101",
                "2k21",
                null,
                "EEE",
                "3-2",
                AssessmentType.CT
        );
        mockMvc.perform(post("/api/v1/ct/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseCrJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(eeeCt)))
                .andExpect(status().isForbidden());

        // 5. Malicious avatarUrl (SVG XSS & javascript: URI) on PATCH /api/v1/me -> 400
        UpdateProfileRequest svgAvatarReq = new UpdateProfileRequest(
                "Sec Student", null, "CSE", "2k21", "3-2", null, null,
                "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+",
                false
        );
        mockMvc.perform(patch("/api/v1/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(svgAvatarReq)))
                .andExpect(status().isBadRequest());

        UpdateProfileRequest jsAvatarReq = new UpdateProfileRequest(
                "Sec Student", null, "CSE", "2k21", "3-2", null, null,
                "javascript:alert(1)",
                false
        );
        mockMvc.perform(patch("/api/v1/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(jsAvatarReq)))
                .andExpect(status().isBadRequest());

        // 6. Malicious submissionLink (javascript:alert(1)) on coursework and course-projects -> 400
        CreateCourseworkRequest xssCoursework = new CreateCourseworkRequest(
                CourseworkType.ASSIGNMENT,
                cseCourseId,
                teacher.getId(),
                "XSS Coursework " + suffix,
                "Malicious link test",
                futureAt,
                null,
                "javascript:alert(1)",
                null,
                "CSE",
                "3-2",
                "2k21"
        );
        mockMvc.perform(post("/api/v1/coursework")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseCrJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(xssCoursework)))
                .andExpect(status().isBadRequest());

        CreateProjectRequest xssProject = new CreateProjectRequest(
                cseCourseId,
                teacher.getId(),
                "XSS Project " + suffix,
                "Malicious link test",
                futureAt,
                "CSE-101",
                1,
                3,
                "javascript:alert(1)",
                null,
                "CSE",
                "3-2",
                "2k21",
                null
        );
        mockMvc.perform(post("/api/v1/course-projects")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cseCrJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(xssProject)))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("Test 3 — Observability & CORS Production Contract")
    void observabilityAndCorsProductionContract() throws Exception {
        // 1. Actuator health endpoint returns 200 UP
        mockMvc.perform(get("/actuator/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));

        // 2. CORS preflight for production Vercel origin succeeds with exact ACAO header
        mockMvc.perform(options("/api/v1/auth/login")
                        .header(HttpHeaders.ORIGIN, "https://kuetcord.vercel.app")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "Content-Type,Authorization"))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, "https://kuetcord.vercel.app"));
    }

    private long createCourse(String adminJwt, String code, String title, String dept, String yearTerm) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/admin/courses")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new CreateCourseOfferingRequest(
                                code, title, dept, yearTerm, "2025-2026"
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString())
                .path("data").path("id").asLong();
    }

    private User createVerifiedUser(String email, String displayName, String department, String yearTerm, Set<RoleName> roleNames) {
        Set<Role> roles = new HashSet<>();
        for (RoleName rn : roleNames) {
            roles.add(roleRepository.findByName(rn)
                    .orElseThrow(() -> new IllegalStateException("Missing seeded role: " + rn)));
        }
        User user = User.builder()
                .email(email)
                .username("u_" + UUID.randomUUID().toString().substring(0, 10))
                .passwordHash(passwordService.hash("TestPass123!"))
                .displayName(displayName)
                .department(department)
                .batch("2k21")
                .yearTerm(yearTerm)
                .status(UserStatus.ACTIVE)
                .emailVerifiedAt(Instant.now())
                .roles(roles)
                .build();
        return userRepository.saveAndFlush(user);
    }
}
