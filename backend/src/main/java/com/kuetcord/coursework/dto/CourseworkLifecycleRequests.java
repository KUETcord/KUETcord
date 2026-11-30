package com.kuetcord.coursework.dto;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/**
 * Lifecycle requests. Every one carries {@code expectedVersion}: the version the client last saw. A mismatch
 * is a 409, so a teacher approving and a CR rescheduling the same card at once never overwrite each other.
 */
public final class CourseworkLifecycleRequests {

    private CourseworkLifecycleRequests() {
    }

    public record Verify(
            @NotNull(message = "expectedVersion is required")
            Long expectedVersion,
            @Size(max = 500, message = "Note must be at most 500 characters")
            String note
    ) {
    }

    public record Reschedule(
            @NotNull(message = "newDueAt is required")
            @Future(message = "The new due date must be in the future")
            Instant newDueAt,
            @NotBlank(message = "A reason is required")
            @Size(max = 500, message = "Reason must be at most 500 characters")
            String reason,
            @Size(max = 100, message = "Location or room must be at most 100 characters")
            String locationOrRoom,
            @NotNull(message = "expectedVersion is required")
            Long expectedVersion
    ) {
    }

    public record Cancel(
            @NotBlank(message = "A reason is required")
            @Size(max = 500, message = "Reason must be at most 500 characters")
            String reason,
            @NotNull(message = "expectedVersion is required")
            Long expectedVersion
    ) {
    }

    /** PATCH links: a field left out (null) is unchanged, an empty string clears it. */
    public record UpdateLinks(
            @Size(max = 500, message = "Submission link must be at most 500 characters")
            @Pattern(regexp = CourseworkLinks.OPTIONAL_HTTP_URL, message = "Submission link must be a valid http(s) link")
            String submissionLink,
            @Size(max = 500, message = "Submitted list link must be at most 500 characters")
            @Pattern(regexp = CourseworkLinks.OPTIONAL_HTTP_URL, message = "Submitted list link must be a valid http(s) link")
            String submittedListLink,
            @NotNull(message = "expectedVersion is required")
            Long expectedVersion
    ) {
        @AssertTrue(message = "Nothing to update: send submissionLink and/or submittedListLink")
        public boolean isNotEmpty() {
            return submissionLink != null || submittedListLink != null;
        }
    }
}
