package com.kuetcord.coursework.dto;

import com.kuetcord.coursework.model.CourseworkType;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/**
 * Propose an assignment or a presentation for teacher approval. Target department / Year-Term default to the
 * proposer's department (CR) or the course's; a CR may pick any department's course but only target their own.
 */
public record CreateCourseworkRequest(
        @NotNull(message = "workType is required: ASSIGNMENT or PRESENTATION")
        CourseworkType workType,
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
        @Size(max = 100, message = "Location or room must be at most 100 characters")
        String locationOrRoom,
        @Size(max = 500, message = "Submission link must be at most 500 characters")
        @Pattern(regexp = CourseworkLinks.OPTIONAL_HTTP_URL, message = "Submission link must be a valid http(s) link")
        String submissionLink,
        @Size(max = 500, message = "Submitted list link must be at most 500 characters")
        @Pattern(regexp = CourseworkLinks.OPTIONAL_HTTP_URL, message = "Submitted list link must be a valid http(s) link")
        String submittedListLink,
        @Size(max = 16, message = "Department must be at most 16 characters")
        String targetDepartment,
        @Size(max = 10, message = "yearTerm must be one of 1-1 .. 4-2")
        String targetYearTerm,
        @Size(max = 20, message = "Batch must be at most 20 characters")
        String targetBatch
) {
}
