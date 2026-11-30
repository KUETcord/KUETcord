package com.kuetcord.projecthub.service;

import com.kuetcord.auth.model.RoleName;
import com.kuetcord.auth.model.User;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.common.academic.AcademicActor;
import com.kuetcord.common.academic.YearTerm;
import com.kuetcord.common.exception.BadRequestException;
import com.kuetcord.common.exception.ForbiddenException;
import com.kuetcord.common.exception.ResourceNotFoundException;
import com.kuetcord.common.outbox.OutboxEventPublisher;
import com.kuetcord.cthub.model.CourseOffering;
import com.kuetcord.cthub.repository.CourseFollowRepository;
import com.kuetcord.cthub.repository.CourseOfferingRepository;
import com.kuetcord.playgrounds.model.Playground;
import com.kuetcord.playgrounds.model.PlaygroundPermission;
import com.kuetcord.playgrounds.repository.PlaygroundMemberRepository;
import com.kuetcord.playgrounds.repository.PlaygroundRepository;
import com.kuetcord.projecthub.dto.CreateProjectRequest;
import com.kuetcord.projecthub.dto.ProjectDetailDto;
import com.kuetcord.projecthub.dto.ProjectLifecycleRequests;
import com.kuetcord.projecthub.dto.ProjectLinks;
import com.kuetcord.projecthub.dto.ProjectSummaryDto;
import com.kuetcord.projecthub.model.AcademicProject;
import com.kuetcord.projecthub.model.AcademicProjectHistory;
import com.kuetcord.projecthub.model.ProjectAction;
import com.kuetcord.projecthub.model.ProjectLifecycle;
import com.kuetcord.projecthub.model.ProjectStatus;
import com.kuetcord.projecthub.repository.AcademicProjectHistoryRepository;
import com.kuetcord.projecthub.repository.AcademicProjectRepository;
import jakarta.persistence.OptimisticLockException;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Academic Project Hub (Phase 7): sessional and course projects with the CT Hub lifecycle.
 * <ul>
 *   <li>A CR or teacher proposes a project for a course and names the course teacher who approves it.</li>
 *   <li>That teacher (or a moderator / admin) verifies it; CRs, the teacher and staff can reschedule,
 *       cancel or post the submission links. Every change carries {@code expectedVersion} (409 when stale)
 *       and leaves a history row.</li>
 *   <li>CRs may choose a course from any department but only target their own (403 otherwise).</li>
 *   <li>Each change writes an outbox event in the same transaction; Member B's worker turns it into
 *       in-app notifications ({@code ProjectHubEventHandler}).</li>
 * </ul>
 */
@Service
@RequiredArgsConstructor
@Transactional
public class ProjectHubService {

    public static final String AGGREGATE_TYPE = "ACADEMIC_PROJECT";
    public static final String PROJECT_APPROVAL_REQUESTED = "PROJECT_APPROVAL_REQUESTED";
    public static final String PROJECT_VERIFIED = "PROJECT_VERIFIED";
    public static final String PROJECT_RESCHEDULED = "PROJECT_RESCHEDULED";
    public static final String PROJECT_CANCELLED = "PROJECT_CANCELLED";
    public static final String PROJECT_LINKS_UPDATED = "PROJECT_LINKS_UPDATED";

    private final AcademicProjectRepository projectRepository;
    private final AcademicProjectHistoryRepository historyRepository;
    private final CourseOfferingRepository courseRepository;
    private final CourseFollowRepository courseFollowRepository;
    private final UserRepository userRepository;
    private final PlaygroundRepository playgroundRepository;
    private final PlaygroundMemberRepository playgroundMemberRepository;
    private final OutboxEventPublisher outboxEventPublisher;

    @Transactional(readOnly = true)
    public List<ProjectSummaryDto> list(String department, String yearTerm, String batch, Long courseId,
                                        ProjectStatus status, Long teacherId, Instant from, Instant to) {
        String normalizedYearTerm = YearTerm.normalizeNullable(yearTerm);
        return projectRepository.findAll(
                        AcademicProjectRepository.matching(department, normalizedYearTerm, batch, courseId, status,
                                teacherId, from, to),
                        Sort.by(Sort.Order.asc("dueAt"), Sort.Order.asc("id")))
                .stream()
                .map(ProjectSummaryDto::from)
                .toList();
    }

    @Transactional(readOnly = true)
    public ProjectDetailDto detail(Long projectId) {
        AcademicProject project = requireProject(projectId);
        String playgroundTitle = project.getLinkedPlaygroundId() == null ? null
                : playgroundRepository.findById(project.getLinkedPlaygroundId()).map(Playground::getTitle).orElse(null);
        return new ProjectDetailDto(ProjectSummaryDto.from(project), playgroundTitle, historyRepository.findHistory(projectId));
    }

    public ProjectSummaryDto propose(Long actorId, CreateProjectRequest request) {
        User submitter = requireUser(actorId);
        AcademicActor actor = AcademicActor.of(submitter);
        CourseOffering course = courseRepository.findById(request.courseOfferingId())
                .orElseThrow(() -> new ResourceNotFoundException("Course offering not found"));
        User teacher = requireActiveTeacher(request.teacherId());

        // Target the student batch: what was asked for, else a CR's own department, else the course's.
        String requestedDepartment = ProjectLinks.normalize(request.targetDepartment());
        String targetDepartment = requestedDepartment != null ? requestedDepartment.toUpperCase(Locale.ROOT)
                : actor.crOnly() && actor.department() != null ? actor.department()
                : course.getDepartment().strip().toUpperCase(Locale.ROOT);
        actor.requireMayTarget(targetDepartment, "projects");

        String targetYearTerm = YearTerm.normalizeNullable(request.targetYearTerm());
        String targetBatch = ProjectLinks.normalize(request.targetBatch());
        Long playgroundId = request.linkedPlaygroundId();
        if (playgroundId != null) {
            requirePlaygroundTeammate(playgroundId, actorId);
        }

        AcademicProject saved = projectRepository.saveAndFlush(AcademicProject.builder()
                .courseOffering(course)
                .title(request.title().strip())
                .description(ProjectLinks.normalize(request.description()))
                .dueAt(request.dueAt())
                .demoRoom(ProjectLinks.normalize(request.demoRoom()))
                .teamSizeMin(request.resolvedTeamSizeMin())
                .teamSizeMax(request.resolvedTeamSizeMax())
                .submissionLink(ProjectLinks.normalize(request.submissionLink()))
                .submittedListLink(ProjectLinks.normalize(request.submittedListLink()))
                .targetDepartment(targetDepartment)
                .targetYearTerm(targetYearTerm != null ? targetYearTerm : course.getYearTerm())
                .targetBatch(targetBatch != null ? targetBatch : course.getTargetBatch())
                .status(ProjectStatus.UNVERIFIED)
                .submittedBy(submitter)
                .assignedTeacher(teacher)
                .linkedPlaygroundId(playgroundId)
                .build());

        record(saved, ProjectAction.PROPOSED, null, null,
                "Proposed by " + submitter.getDisplayName() + " for approval by " + teacher.getDisplayName(), submitter);

        Set<Long> recipients = new LinkedHashSet<>();
        if (!teacher.getId().equals(actorId)) {
            recipients.add(teacher.getId());
        }
        publish(saved, PROJECT_APPROVAL_REQUESTED, submitter, null, recipients);
        return ProjectSummaryDto.from(saved);
    }

    public ProjectSummaryDto verify(Long projectId, Long actorId, ProjectLifecycleRequests.Verify request) {
        AcademicProject project = requireProject(projectId);
        assertVersion(project, request.expectedVersion());
        User user = requireUser(actorId);
        AcademicActor actor = AcademicActor.of(user);
        if (!actor.elevated() && !isAssignedTeacher(project, actorId)) {
            throw new ForbiddenException("Only the assigned course teacher can approve this project");
        }
        ProjectStatus previous = project.getStatus();
        project.setStatus(ProjectLifecycle.next(previous, ProjectAction.VERIFIED));
        project.setVerifiedBy(user);
        AcademicProject saved = projectRepository.saveAndFlush(project);

        String note = request.note() == null || request.note().isBlank() ? "Approved by the course teacher" : request.note().strip();
        record(saved, ProjectAction.VERIFIED, previous, saved.getDueAt(), note, user);
        publish(saved, PROJECT_VERIFIED, user, note, audienceOf(saved, actorId));
        return ProjectSummaryDto.from(saved);
    }

    public ProjectSummaryDto reschedule(Long projectId, Long actorId, ProjectLifecycleRequests.Reschedule request) {
        AcademicProject project = requireProject(projectId);
        assertVersion(project, request.expectedVersion());
        User user = requireUser(actorId);
        requireMayManage(project, AcademicActor.of(user));

        ProjectStatus previous = project.getStatus();
        Instant previousDue = project.getDueAt();
        project.setStatus(ProjectLifecycle.next(previous, ProjectAction.RESCHEDULED));
        project.setDueAt(request.newDueAt());
        if (request.demoRoom() != null) {
            project.setDemoRoom(ProjectLinks.normalize(request.demoRoom()));
        }
        AcademicProject saved = projectRepository.saveAndFlush(project);

        String reason = request.reason().strip();
        record(saved, ProjectAction.RESCHEDULED, previous, previousDue, reason, user);
        publish(saved, PROJECT_RESCHEDULED, user, reason, audienceOf(saved, actorId));
        return ProjectSummaryDto.from(saved);
    }

    public ProjectSummaryDto cancel(Long projectId, Long actorId, ProjectLifecycleRequests.Cancel request) {
        AcademicProject project = requireProject(projectId);
        assertVersion(project, request.expectedVersion());
        User user = requireUser(actorId);
        requireMayManage(project, AcademicActor.of(user));

        ProjectStatus previous = project.getStatus();
        project.setStatus(ProjectLifecycle.next(previous, ProjectAction.CANCELLED));
        AcademicProject saved = projectRepository.saveAndFlush(project);

        String reason = request.reason().strip();
        record(saved, ProjectAction.CANCELLED, previous, saved.getDueAt(), reason, user);
        publish(saved, PROJECT_CANCELLED, user, reason, audienceOf(saved, actorId));
        return ProjectSummaryDto.from(saved);
    }

    /** Submission link, submitted-list link and the linked Kanban playground. Null = unchanged, "" = clear. */
    public ProjectSummaryDto updateLinks(Long projectId, Long actorId, ProjectLifecycleRequests.UpdateLinks request) {
        AcademicProject project = requireProject(projectId);
        assertVersion(project, request.expectedVersion());
        User user = requireUser(actorId);
        requireMayManage(project, AcademicActor.of(user));
        ProjectLifecycle.next(project.getStatus(), ProjectAction.LINKS_UPDATED);

        List<String> changes = new ArrayList<>();
        if (request.submissionLink() != null) {
            project.setSubmissionLink(ProjectLinks.normalize(request.submissionLink()));
            changes.add(project.getSubmissionLink() == null ? "submission link removed" : "submission link posted");
        }
        if (request.submittedListLink() != null) {
            project.setSubmittedListLink(ProjectLinks.normalize(request.submittedListLink()));
            changes.add(project.getSubmittedListLink() == null ? "submitted list removed" : "submitted list posted");
        }
        if (request.linkedPlaygroundId() != null) {
            requirePlaygroundTeammate(request.linkedPlaygroundId(), actorId);
            project.setLinkedPlaygroundId(request.linkedPlaygroundId());
            changes.add("Kanban playground linked");
        } else if (request.shouldUnlinkPlayground()) {
            project.setLinkedPlaygroundId(null);
            changes.add("Kanban playground unlinked");
        }
        AcademicProject saved = projectRepository.saveAndFlush(project);

        String summary = capitalize(String.join(", ", changes));
        record(saved, ProjectAction.LINKS_UPDATED, saved.getStatus(), saved.getDueAt(), summary, user);
        publish(saved, PROJECT_LINKS_UPDATED, user, summary, audienceOf(saved, actorId));
        return ProjectSummaryDto.from(saved);
    }

    // ---------------------------------------------------------------- rules

    /** Reschedule, cancel and links: staff, the assigned teacher, or a CR of the targeted department. */
    private void requireMayManage(AcademicProject project, AcademicActor actor) {
        if (actor.elevated() || isAssignedTeacher(project, actor.id())) {
            return;
        }
        if (actor.crOnly()) {
            actor.requireMayTarget(project.getTargetDepartment(), "project changes");
            return;
        }
        throw new ForbiddenException(actor.teacher()
                ? "Only the assigned course teacher can change this project"
                : "Only CRs, the course teacher or moderators can change this project");
    }

    private static boolean isAssignedTeacher(AcademicProject project, Long userId) {
        return project.getAssignedTeacher() != null && project.getAssignedTeacher().getId().equals(userId);
    }

    /** Only someone who works on the board may link it (also keeps PRIVATE playgrounds from leaking). */
    private void requirePlaygroundTeammate(Long playgroundId, Long userId) {
        if (!playgroundRepository.existsById(playgroundId)) {
            throw new ResourceNotFoundException("Playground not found");
        }
        boolean canWork = playgroundMemberRepository.findRole(playgroundId, userId)
                .map(role -> role.grants(PlaygroundPermission.EDIT_BOARD))
                .orElse(false);
        if (!canWork) {
            throw new ForbiddenException("You can only link a Kanban playground you are a LEAD or CONTRIBUTOR of");
        }
    }

    private static void assertVersion(AcademicProject project, Long expectedVersion) {
        if (project.getVersion() == null || !project.getVersion().equals(expectedVersion)) {
            throw new OptimisticLockException("Project was updated by someone else (expected version "
                    + expectedVersion + ", current " + project.getVersion() + "). Reload and try again.");
        }
    }

    private User requireActiveTeacher(Long teacherId) {
        User teacher = userRepository.findById(teacherId)
                .orElseThrow(() -> new ResourceNotFoundException("Teacher not found"));
        boolean isTeacher = teacher.getRoles().stream().anyMatch(r -> r.getName() == RoleName.ROLE_TEACHER);
        if (!teacher.isActive() || !isTeacher) {
            throw new BadRequestException("Selected user is not an active KUET course teacher");
        }
        return teacher;
    }

    private User requireUser(Long userId) {
        return userRepository.findById(userId).orElseThrow(() -> new ResourceNotFoundException("User not found"));
    }

    private AcademicProject requireProject(Long projectId) {
        return projectRepository.findWithDetailsById(projectId)
                .orElseThrow(() -> new ResourceNotFoundException("Project not found"));
    }

    // ---------------------------------------------------------------- audit and outbox

    private void record(AcademicProject project, ProjectAction action, ProjectStatus previous, Instant previousDue,
                        String reason, User actor) {
        historyRepository.save(AcademicProjectHistory.builder()
                .projectId(project.getId())
                .action(action)
                .previousStatus(previous)
                .newStatus(project.getStatus())
                .previousDueAt(previousDue)
                .newDueAt(project.getDueAt())
                .reason(reason)
                .changedBy(actor.getId())
                .build());
    }

    /** Course followers, the linked team, the proposer and the teacher: everyone who cares, minus the actor. */
    private Set<Long> audienceOf(AcademicProject project, Long actorId) {
        Set<Long> recipients = new LinkedHashSet<>(
                courseFollowRepository.findFollowerUserIdsByCourseOfferingId(project.getCourseOffering().getId()));
        if (project.getLinkedPlaygroundId() != null) {
            recipients.addAll(playgroundMemberRepository.findUserIds(project.getLinkedPlaygroundId()));
        }
        recipients.add(project.getSubmittedBy().getId());
        if (project.getAssignedTeacher() != null) {
            recipients.add(project.getAssignedTeacher().getId());
        }
        recipients.remove(actorId);
        return recipients;
    }

    private void publish(AcademicProject project, String eventType, User actor, String reason, Set<Long> recipients) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("projectId", project.getId());
        payload.put("title", project.getTitle());
        payload.put("courseCode", project.getCourseOffering().getCourseCode());
        payload.put("targetDepartment", project.getTargetDepartment());
        payload.put("targetYearTerm", project.getTargetYearTerm());
        payload.put("status", project.getStatus().name());
        payload.put("dueAt", project.getDueAt().toString());
        if (project.getDemoRoom() != null) {
            payload.put("demoRoom", project.getDemoRoom());
        }
        if (reason != null) {
            payload.put("reason", reason);
        }
        payload.put("actorId", actor.getId());
        payload.put("actorName", actor.getDisplayName());
        payload.put("recipientIds", List.copyOf(recipients));
        outboxEventPublisher.publish(AGGREGATE_TYPE, String.valueOf(project.getId()), eventType, payload);
    }

    private static String capitalize(String text) {
        return text.isEmpty() ? text : Character.toUpperCase(text.charAt(0)) + text.substring(1);
    }
}
