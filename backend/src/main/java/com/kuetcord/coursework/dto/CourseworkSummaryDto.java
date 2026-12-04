package com.kuetcord.coursework.dto;

import com.kuetcord.auth.model.User;
import com.kuetcord.common.dto.UserRefDto;
import com.kuetcord.coursework.model.CourseworkItem;
import com.kuetcord.coursework.model.CourseworkStatus;
import com.kuetcord.coursework.model.CourseworkType;

import java.time.Instant;

/**
 * Hub card. {@code targetYearTerm} is the effective one (the item's own target, or the course's Year-Term
 * when none was set). {@code crossDepartment} drives the "Cross-Dept" badge.
 */
public record CourseworkSummaryDto(
        Long id,
        CourseworkType workType,
        Long courseOfferingId,
        String courseCode,
        String courseTitle,
        String courseDepartment,
        String title,
        String description,
        Instant dueAt,
        String locationOrRoom,
        String submissionLink,
        String submittedListLink,
        String targetDepartment,
        String targetYearTerm,
        String targetBatch,
        boolean crossDepartment,
        CourseworkStatus status,
        UserRefDto submittedBy,
        UserRefDto assignedTeacher,
        UserRefDto verifiedBy,
        Long version,
        Instant createdAt,
        Instant updatedAt
) {

    public static CourseworkSummaryDto from(CourseworkItem c) {
        var course = c.getCourseOffering();
        return new CourseworkSummaryDto(
                c.getId(),
                c.getWorkType(),
                course.getId(),
                course.getCourseCode(),
                course.getCourseTitle(),
                course.getDepartment(),
                c.getTitle(),
                c.getDescription(),
                c.getDueAt(),
                c.getLocationOrRoom(),
                c.getSubmissionLink(),
                c.getSubmittedListLink(),
                c.getTargetDepartment(),
                c.getTargetYearTerm() != null ? c.getTargetYearTerm() : course.getYearTerm(),
                c.getTargetBatch(),
                c.isCrossDepartment(),
                c.getStatus(),
                ref(c.getSubmittedBy()),
                ref(c.getAssignedTeacher()),
                ref(c.getVerifiedBy()),
                c.getVersion(),
                c.getCreatedAt(),
                c.getUpdatedAt());
    }

    private static UserRefDto ref(User user) {
        return user == null ? null : new UserRefDto(user.getId(), user.getDisplayName());
    }
}
