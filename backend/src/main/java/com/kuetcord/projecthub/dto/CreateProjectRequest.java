package com.kuetcord.projecthub.dto;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/**
 * Propose a course project for teacher approval. Target department / Year-Term default to the proposer's
 * batch (CR) or the course's; a CR may only target their own department (403 otherwise).
 */
public record CreateProjectRequest(
        @NotNull(message = "courseOfferingId is required")
        Long courseOfferingId,

        @NotNull(message = "teacherId is required: choose the course teacher who approves it")
        Long teacherId,

        @NotBlank(message = "Title is required")
        @Size(max = 150, message = "Title must be at most 150 characters")
        String title,

        @Size(max = 5000, message = "Description must be at most 5000 characters")
        String description,

        @NotNull(message = "dueAt is required")
        @Future(message = "The due date must be in the future")
        Instant dueAt,

        @Size(max = 100, message = "Demo room must be at most 100 characters")
        String demoRoom,

        @Min(value = 1, message = "A team has at least 1 member")
        @Max(value = 20, message = "A team has at most 20 members")
        Integer teamSizeMin,

        @Min(value = 1, message = "A team has at least 1 member")
        @Max(value = 20, message = "A team has at most 20 members")
        Integer teamSizeMax,

        @Size(max = 500, message = "Submission link must be at most 500 characters")
        @Pattern(regexp = ProjectLinks.OPTIONAL_HTTP_URL, message = "Submission link must be a valid http(s) link")
        String submissionLink,

        @Size(max = 500, message = "Submitted list link must be at most 500 characters")
        @Pattern(regexp = ProjectLinks.OPTIONAL_HTTP_URL, message = "Submitted list link must be a valid http(s) link")
        String submittedListLink,

        @Size(max = 16, message = "Department must be at most 16 characters")
        String targetDepartment,

        @Size(max = 10, message = "yearTerm must be one of 1-1 .. 4-2")
        String targetYearTerm,

        @Size(max = 20, message = "Batch must be at most 20 characters")
        String targetBatch,

        Long linkedPlaygroundId
) {
    public int resolvedTeamSizeMin() {
        return teamSizeMin == null ? 1 : teamSizeMin;
    }

    public int resolvedTeamSizeMax() {
        return teamSizeMax == null ? Math.max(4, resolvedTeamSizeMin()) : teamSizeMax;
    }

    @AssertTrue(message = "teamSizeMax must be at least teamSizeMin")
    public boolean isTeamSizeOrdered() {
        return resolvedTeamSizeMax() >= resolvedTeamSizeMin();
    }
}
