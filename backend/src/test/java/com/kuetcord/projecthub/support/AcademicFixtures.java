package com.kuetcord.projecthub.support;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kuetcord.auth.model.RoleName;
import com.kuetcord.auth.model.User;
import com.kuetcord.auth.model.UserStatus;
import com.kuetcord.auth.repository.RoleRepository;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.auth.service.JwtTokenService;
import com.kuetcord.cthub.model.CourseOffering;
import com.kuetcord.cthub.repository.CourseOfferingRepository;
import com.kuetcord.support.MessagingTestUsers.TestUser;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Instant;
import java.util.UUID;

/**
 * Users with KUET roles, a department and a Year-Term, plus catalog courses, for Project Hub and Campus
 * Pulse tests. Tokens are real JWTs, so the production security filter chain and {@code @PreAuthorize} run.
 */
public final class AcademicFixtures {

    private final MockMvc mockMvc;
    private final ObjectMapper objectMapper;
    private final UserRepository userRepository;
    private final RoleRepository roleRepository;
    private final JwtTokenService jwtTokenService;
    private final CourseOfferingRepository courseRepository;

    public AcademicFixtures(MockMvc mockMvc, ObjectMapper objectMapper, UserRepository userRepository,
                            RoleRepository roleRepository, JwtTokenService jwtTokenService,
                            CourseOfferingRepository courseRepository) {
        this.mockMvc = mockMvc;
        this.objectMapper = objectMapper;
        this.userRepository = userRepository;
        this.roleRepository = roleRepository;
        this.jwtTokenService = jwtTokenService;
        this.courseRepository = courseRepository;
    }

    public TestUser user(String displayName, String department, String yearTerm, RoleName... roles) {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        User user = User.builder()
                .email("p7-" + suffix + "@stud.kuet.ac.bd")
                .username("p7_" + suffix)
                .displayName(displayName)
                .department(department)
                .batch("2k22")
                .yearTerm(yearTerm)
                .emailVerifiedAt(Instant.now())
                .status(UserStatus.ACTIVE)
                .build();
        for (RoleName role : roles) {
            user.getRoles().add(roleRepository.findByName(role).orElseThrow());
        }
        User saved = userRepository.save(user);
        return new TestUser(saved.getId(), displayName, "Bearer " + jwtTokenService.generateToken(saved));
    }

    /** A course with a unique code, offered by {@code department} in {@code yearTerm}. */
    public CourseOffering course(String prefix, String department, String yearTerm) {
        String code = prefix + " " + UUID.randomUUID().toString().substring(0, 5).toUpperCase();
        return courseRepository.save(CourseOffering.builder()
                .courseCode(code)
                .courseTitle(prefix + " Sessional")
                .department(department)
                .semester(yearTerm)
                .yearTerm(yearTerm)
                .academicYear("2026")
                .build());
    }

    public ResultActions perform(TestUser user, MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header(HttpHeaders.AUTHORIZATION, user.bearer());
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(request);
    }

    public JsonNode json(ResultActions result) throws Exception {
        return objectMapper.readTree(result.andReturn().getResponse().getContentAsString());
    }
}
