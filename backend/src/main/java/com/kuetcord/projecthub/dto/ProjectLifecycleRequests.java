package com.kuetcord.projecthub.dto;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/**
 * Lifecycle requests. Every one carries {@code expectedVersion} (mandatory, as on Kanban cards): the version
 * the client last saw. A mismatch is a 409, so two people editing the same project never overwrite each other.
 */
public final class ProjectLifecycleRequests {

    private ProjectLifecycleRequests() {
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

            @Size(max = 100, message = "Demo room must be at most 100 characters")
            String demoRoom,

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

    /**
     * PATCH links: a field left out (null) is unchanged, an empty string clears it. {@code linkedPlaygroundId}
     * links a Kanban playground the caller belongs to; {@code unlinkPlayground} removes the link.
     */
    public record UpdateLinks(
            @Size(max = 500, message = "Submission link must be at most 500 characters")
            @Pattern(regexp = ProjectLinks.OPTIONAL_HTTP_URL, message = "Submission link must be a valid http(s) link")
            String submissionLink,

            @Size(max = 500, message = "Submitted list link must be at most 500 characters")
            @Pattern(regexp = ProjectLinks.OPTIONAL_HTTP_URL, message = "Submitted list link must be a valid http(s) link")
            String submittedListLink,

            Long linkedPlaygroundId,

            Boolean unlinkPlayground,

            @NotNull(message = "expectedVersion is required")
            Long expectedVersion
    ) {
        public boolean shouldUnlinkPlayground() {
            return Boolean.TRUE.equals(unlinkPlayground);
        }

        @AssertTrue(message = "Send either linkedPlaygroundId or unlinkPlayground, not both")
        public boolean isPlaygroundChangeUnambiguous() {
            return !(shouldUnlinkPlayground() && linkedPlaygroundId != null);
        }

        @AssertTrue(message = "Nothing to update")
        public boolean isNotEmpty() {
            return submissionLink != null || submittedListLink != null || linkedPlaygroundId != null || shouldUnlinkPlayground();
        }
    }
}
