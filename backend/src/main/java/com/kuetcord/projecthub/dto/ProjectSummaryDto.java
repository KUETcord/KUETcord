package com.kuetcord.projecthub.dto;

import com.kuetcord.common.dto.UserRefDto;
import com.kuetcord.projecthub.model.AcademicProject;
import com.kuetcord.projecthub.model.ProjectStatus;

import java.time.Instant;

/**
 * Project Hub card. {@code targetYearTerm} is the effective one: the project's own target, or the course's
 * Year-Term when the project did not set one. {@code crossDepartment} drives the "Cross-Dept" badge.
 */
public record ProjectSummaryDto(
        Long id,
        Long courseOfferingId,
        String courseCode,
        String courseTitle,
        String courseDepartment,
        String title,
        String description,
        Instant dueAt,
        String demoRoom,
        int teamSizeMin,
        int teamSizeMax,
        String submissionLink,
        String submittedListLink,
        String targetDepartment,
        String targetYearTerm,
        String targetBatch,
        boolean crossDepartment,
        ProjectStatus status,
        UserRefDto submittedBy,
        UserRefDto assignedTeacher,
        UserRefDto verifiedBy,
        Long linkedPlaygroundId,
        Long version,
        Instant createdAt,
        Instant updatedAt
) {
    public static ProjectSummaryDto from(AcademicProject p) {
        var course = p.getCourseOffering();
        return new ProjectSummaryDto(
                p.getId(),
                course.getId(),
                course.getCourseCode(),
                course.getCourseTitle(),
                course.getDepartment(),
                p.getTitle(),
                p.getDescription(),
                p.getDueAt(),
                p.getDemoRoom(),
                p.getTeamSizeMin(),
                p.getTeamSizeMax(),
                p.getSubmissionLink(),
                p.getSubmittedListLink(),
                p.getTargetDepartment(),
                p.getTargetYearTerm() != null ? p.getTargetYearTerm() : course.getYearTerm(),
                p.getTargetBatch(),
                p.isCrossDepartment(),
                p.getStatus(),
                ref(p.getSubmittedBy()),
                ref(p.getAssignedTeacher()),
                ref(p.getVerifiedBy()),
                p.getLinkedPlaygroundId(),
                p.getVersion(),
                p.getCreatedAt(),
                p.getUpdatedAt());
    }

    private static UserRefDto ref(com.kuetcord.auth.model.User user) {
        return user == null ? null : new UserRefDto(user.getId(), user.getDisplayName());
    }
}
