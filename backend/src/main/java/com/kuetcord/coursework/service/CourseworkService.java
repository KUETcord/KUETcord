package com.kuetcord.coursework.service;

import com.kuetcord.auth.model.RoleName;
import com.kuetcord.auth.model.User;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.common.academic.AcademicActor;
import com.kuetcord.common.academic.YearTerm;
import com.kuetcord.common.exception.BadRequestException;
import com.kuetcord.common.exception.ForbiddenException;
import com.kuetcord.common.exception.ResourceNotFoundException;
import com.kuetcord.common.outbox.OutboxEventPublisher;
import com.kuetcord.coursework.dto.CourseworkDetailDto;
import com.kuetcord.coursework.dto.CourseworkLifecycleRequests;
import com.kuetcord.coursework.dto.CourseworkLinks;
import com.kuetcord.coursework.dto.CourseworkSummaryDto;
import com.kuetcord.coursework.dto.CreateCourseworkRequest;
import com.kuetcord.coursework.model.CourseworkAction;
import com.kuetcord.coursework.model.CourseworkHistory;
import com.kuetcord.coursework.model.CourseworkItem;
import com.kuetcord.coursework.model.CourseworkLifecycle;
import com.kuetcord.coursework.model.CourseworkStatus;
import com.kuetcord.coursework.model.CourseworkType;
import com.kuetcord.coursework.repository.CourseworkHistoryRepository;
import com.kuetcord.coursework.repository.CourseworkItemRepository;
import com.kuetcord.cthub.model.CourseOffering;
import com.kuetcord.cthub.repository.CourseFollowRepository;
import com.kuetcord.cthub.repository.CourseOfferingRepository;
import jakarta.persistence.OptimisticLockException;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Assignment Hub and Presentation Hub (Phase 7): one service for both, same lifecycle as CT Hub.
 * <ul>
 *   <li>A CR or teacher proposes an item for a course and names the course teacher who approves it.</li>
 *   <li>That teacher (or a moderator / admin) verifies it; CRs, the teacher and staff can reschedule, cancel
 *       or post the submission links. Every change carries {@code expectedVersion} (409 when stale) and
 *       leaves a history row.</li>
 *   <li>CRs may choose a course from any department but only target their own (403 otherwise).</li>
 *   <li>Each change writes an outbox event in the same transaction; the notification worker turns it into
 *       inbox entries and live pushes ({@code CourseworkEventHandler}).</li>
 * </ul>
 */
@Service
@RequiredArgsConstructor
@Transactional
public class CourseworkService {

    public static final String AGGREGATE_TYPE = "COURSEWORK";
    public static final String COURSEWORK_APPROVAL_REQUESTED = "COURSEWORK_APPROVAL_REQUESTED";
    public static final String COURSEWORK_VERIFIED = "COURSEWORK_VERIFIED";
    public static final String COURSEWORK_RESCHEDULED = "COURSEWORK_RESCHEDULED";
    public static final String COURSEWORK_CANCELLED = "COURSEWORK_CANCELLED";
    public static final String COURSEWORK_LINKS_UPDATED = "COURSEWORK_LINKS_UPDATED";

    private final CourseworkItemRepository itemRepository;
    private final CourseworkHistoryRepository historyRepository;
    private final CourseOfferingRepository courseRepository;
    private final CourseFollowRepository courseFollowRepository;
    private final UserRepository userRepository;
    private final OutboxEventPublisher outboxEventPublisher;

    @Transactional(readOnly = true)
    public List<CourseworkSummaryDto> list(Collection<CourseworkType> types, String department, String yearTerm,
                                           String batch, Long courseId, CourseworkStatus status, Long teacherId,
                                           Instant from, Instant to) {
        String normalizedYearTerm = YearTerm.normalizeNullable(yearTerm);
        return itemRepository.findAll(
                        CourseworkItemRepository.matching(types, department, normalizedYearTerm, batch, courseId,
                                status, teacherId, from, to),
                        Sort.by(Sort.Order.asc("dueAt"), Sort.Order.asc("id")))
                .stream()
                .map(CourseworkSummaryDto::from)
                .toList();
    }

    @Transactional(readOnly = true)
    public CourseworkDetailDto detail(Long id) {
        return new CourseworkDetailDto(CourseworkSummaryDto.from(requireItem(id)), historyRepository.findHistory(id));
    }

    public CourseworkSummaryDto propose(Long actorId, CreateCourseworkRequest request) {
        User submitter = requireUser(actorId);
        AcademicActor actor = AcademicActor.of(submitter);
        CourseOffering course = courseRepository.findById(request.courseOfferingId())
                .orElseThrow(() -> new ResourceNotFoundException("Course offering not found"));
        User teacher = requireActiveTeacher(request.teacherId());
        String noun = request.workType().label().toLowerCase(Locale.ROOT) + "s";

        // Target the student batch: what was asked for, else a CR's own department, else the course's.
        String requested = CourseworkLinks.normalize(request.targetDepartment());
        String targetDepartment = requested != null ? requested.toUpperCase(Locale.ROOT)
                : actor.crOnly() && actor.department() != null ? actor.department()
                : course.getDepartment().strip().toUpperCase(Locale.ROOT);
        actor.requireMayTarget(targetDepartment, noun);

        String targetYearTerm = YearTerm.normalizeNullable(request.targetYearTerm());
        String targetBatch = CourseworkLinks.normalize(request.targetBatch());

        CourseworkItem saved = itemRepository.saveAndFlush(CourseworkItem.builder()
                .workType(request.workType())
                .courseOffering(course)
                .title(request.title().strip())
                .description(CourseworkLinks.normalize(request.description()))
                .dueAt(request.dueAt())
                .locationOrRoom(CourseworkLinks.normalize(request.locationOrRoom()))
                .submissionLink(CourseworkLinks.normalize(request.submissionLink()))
                .submittedListLink(CourseworkLinks.normalize(request.submittedListLink()))
                .targetDepartment(targetDepartment)
                .targetYearTerm(targetYearTerm != null ? targetYearTerm : course.getYearTerm())
                .targetBatch(targetBatch != null ? targetBatch : course.getTargetBatch())
                .status(CourseworkStatus.UNVERIFIED)
                .submittedBy(submitter)
                .assignedTeacher(teacher)
                .build());

        record(saved, CourseworkAction.PROPOSED, null, null,
                "Proposed by " + submitter.getDisplayName() + " for approval by " + teacher.getDisplayName(), submitter);
        Set<Long> recipients = new LinkedHashSet<>();
        if (!teacher.getId().equals(actorId)) {
            recipients.add(teacher.getId());
        }
        publish(saved, COURSEWORK_APPROVAL_REQUESTED, submitter, null, recipients);
        return CourseworkSummaryDto.from(saved);
    }

    public CourseworkSummaryDto verify(Long id, Long actorId, CourseworkLifecycleRequests.Verify request) {
        CourseworkItem item = requireItem(id);
        assertVersion(item, request.expectedVersion());
        User user = requireUser(actorId);
        if (!AcademicActor.of(user).elevated() && !isAssignedTeacher(item, actorId)) {
            throw new ForbiddenException("Only the assigned course teacher can approve this "
                    + item.getWorkType().label().toLowerCase(Locale.ROOT));
        }
        CourseworkStatus previous = item.getStatus();
        item.setStatus(CourseworkLifecycle.next(previous, CourseworkAction.VERIFIED, item.getWorkType()));
        item.setVerifiedBy(user);
        CourseworkItem saved = itemRepository.saveAndFlush(item);

        String note = request.note() == null || request.note().isBlank() ? "Approved by the course teacher" : request.note().strip();
        record(saved, CourseworkAction.VERIFIED, previous, saved.getDueAt(), note, user);
        publish(saved, COURSEWORK_VERIFIED, user, note, audienceOf(saved, actorId));
        return CourseworkSummaryDto.from(saved);
    }

    /** Moves the due date (and optionally the room). A CR moving it notifies the assigned teacher too. */
    public CourseworkSummaryDto reschedule(Long id, Long actorId, CourseworkLifecycleRequests.Reschedule request) {
        CourseworkItem item = requireItem(id);
        assertVersion(item, request.expectedVersion());
        User user = requireUser(actorId);
        requireMayManage(item, AcademicActor.of(user));

        CourseworkStatus previous = item.getStatus();
        Instant previousDue = item.getDueAt();
        item.setStatus(CourseworkLifecycle.next(previous, CourseworkAction.RESCHEDULED, item.getWorkType()));
        item.setDueAt(request.newDueAt());
        if (request.locationOrRoom() != null) {
            item.setLocationOrRoom(CourseworkLinks.normalize(request.locationOrRoom()));
        }
        CourseworkItem saved = itemRepository.saveAndFlush(item);

        String reason = request.reason().strip();
        record(saved, CourseworkAction.RESCHEDULED, previous, previousDue, reason, user);
        publish(saved, COURSEWORK_RESCHEDULED, user, reason, audienceOf(saved, actorId));
        return CourseworkSummaryDto.from(saved);
    }

    public CourseworkSummaryDto cancel(Long id, Long actorId, CourseworkLifecycleRequests.Cancel request) {
        CourseworkItem item = requireItem(id);
        assertVersion(item, request.expectedVersion());
        User user = requireUser(actorId);
        requireMayManage(item, AcademicActor.of(user));

        CourseworkStatus previous = item.getStatus();
        item.setStatus(CourseworkLifecycle.next(previous, CourseworkAction.CANCELLED, item.getWorkType()));
        CourseworkItem saved = itemRepository.saveAndFlush(item);

        String reason = request.reason().strip();
        record(saved, CourseworkAction.CANCELLED, previous, saved.getDueAt(), reason, user);
        publish(saved, COURSEWORK_CANCELLED, user, reason, audienceOf(saved, actorId));
        return CourseworkSummaryDto.from(saved);
    }

    /** Submission link and submitted-list link. Null = unchanged, "" = clear. */
    public CourseworkSummaryDto updateLinks(Long id, Long actorId, CourseworkLifecycleRequests.UpdateLinks request) {
        CourseworkItem item = requireItem(id);
        assertVersion(item, request.expectedVersion());
        User user = requireUser(actorId);
        requireMayManage(item, AcademicActor.of(user));
        CourseworkLifecycle.next(item.getStatus(), CourseworkAction.LINKS_UPDATED, item.getWorkType());

        List<String> changes = new ArrayList<>();
        if (request.submissionLink() != null) {
            item.setSubmissionLink(CourseworkLinks.normalize(request.submissionLink()));
            changes.add(item.getSubmissionLink() == null ? "submission link removed" : "submission link posted");
        }
        if (request.submittedListLink() != null) {
            item.setSubmittedListLink(CourseworkLinks.normalize(request.submittedListLink()));
            changes.add(item.getSubmittedListLink() == null ? "submitted list removed" : "submitted list posted");
        }
        CourseworkItem saved = itemRepository.saveAndFlush(item);

        String summary = capitalize(String.join(", ", changes));
        record(saved, CourseworkAction.LINKS_UPDATED, saved.getStatus(), saved.getDueAt(), summary, user);
        publish(saved, COURSEWORK_LINKS_UPDATED, user, summary, audienceOf(saved, actorId));
        return CourseworkSummaryDto.from(saved);
    }

    // ---------------------------------------------------------------- rules

    /** Reschedule, cancel and links: staff, the assigned teacher, or a CR of the targeted department. */
    private void requireMayManage(CourseworkItem item, AcademicActor actor) {
        if (actor.elevated() || isAssignedTeacher(item, actor.id())) {
            return;
        }
        String noun = item.getWorkType().label().toLowerCase(Locale.ROOT);
        if (actor.crOnly()) {
            actor.requireMayTarget(item.getTargetDepartment(), noun + " changes");
            return;
        }
        throw new ForbiddenException(actor.teacher()
                ? "Only the assigned course teacher can change this " + noun
                : "Only CRs, the course teacher or moderators can change this " + noun);
    }

    private static boolean isAssignedTeacher(CourseworkItem item, Long userId) {
        return item.getAssignedTeacher() != null && item.getAssignedTeacher().getId().equals(userId);
    }

    private static void assertVersion(CourseworkItem item, Long expectedVersion) {
        if (item.getVersion() == null || !item.getVersion().equals(expectedVersion)) {
            throw new OptimisticLockException(item.getWorkType().label() + " was updated by someone else (expected version "
                    + expectedVersion + ", current " + item.getVersion() + "). Reload and try again.");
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

    private CourseworkItem requireItem(Long id) {
        return itemRepository.findWithDetailsById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Assignment or presentation not found"));
    }

    // ---------------------------------------------------------------- audit and outbox

    private void record(CourseworkItem item, CourseworkAction action, CourseworkStatus previous, Instant previousDue,
                        String reason, User actor) {
        historyRepository.save(CourseworkHistory.builder()
                .courseworkId(item.getId())
                .action(action)
                .previousStatus(previous)
                .newStatus(item.getStatus())
                .previousDueAt(previousDue)
                .newDueAt(item.getDueAt())
                .reason(reason)
                .changedBy(actor.getId())
                .build());
    }

    /** Course followers, the proposer and the assigned teacher, minus whoever acted. */
    private Set<Long> audienceOf(CourseworkItem item, Long actorId) {
        Set<Long> recipients = new LinkedHashSet<>(
                courseFollowRepository.findFollowerUserIdsByCourseOfferingId(item.getCourseOffering().getId()));
        recipients.add(item.getSubmittedBy().getId());
        if (item.getAssignedTeacher() != null) {
            recipients.add(item.getAssignedTeacher().getId());
        }
        recipients.remove(actorId);
        return recipients;
    }

    private void publish(CourseworkItem item, String eventType, User actor, String reason, Set<Long> recipients) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("courseworkId", item.getId());
        payload.put("workType", item.getWorkType().name());
        payload.put("title", item.getTitle());
        payload.put("courseCode", item.getCourseOffering().getCourseCode());
        payload.put("targetDepartment", item.getTargetDepartment());
        payload.put("targetYearTerm", item.getTargetYearTerm());
        payload.put("status", item.getStatus().name());
        payload.put("dueAt", item.getDueAt().toString());
        if (item.getLocationOrRoom() != null) {
            payload.put("locationOrRoom", item.getLocationOrRoom());
        }
        if (reason != null) {
            payload.put("reason", reason);
        }
        payload.put("actorId", actor.getId());
        payload.put("actorName", actor.getDisplayName());
        payload.put("recipientIds", List.copyOf(recipients));
        outboxEventPublisher.publish(AGGREGATE_TYPE, String.valueOf(item.getId()), eventType, payload);
    }

    private static String capitalize(String text) {
        return text.isEmpty() ? text : Character.toUpperCase(text.charAt(0)) + text.substring(1);
    }
}
