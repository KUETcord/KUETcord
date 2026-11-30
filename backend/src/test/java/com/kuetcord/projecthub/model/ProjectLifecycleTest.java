package com.kuetcord.projecthub.model;

import com.kuetcord.common.exception.ConflictException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ProjectLifecycleTest {

    @ParameterizedTest(name = "{0} + {1} -> {2}")
    @CsvSource({
            "UNVERIFIED,  VERIFIED,      VERIFIED",
            "RESCHEDULED, VERIFIED,      VERIFIED",
            "UNVERIFIED,  RESCHEDULED,   RESCHEDULED",
            "VERIFIED,    RESCHEDULED,   RESCHEDULED",
            "RESCHEDULED, RESCHEDULED,   RESCHEDULED",
            "UNVERIFIED,  CANCELLED,     CANCELLED",
            "VERIFIED,    CANCELLED,     CANCELLED",
            "RESCHEDULED, CANCELLED,     CANCELLED",
            "VERIFIED,    LINKS_UPDATED, VERIFIED",
            "UNVERIFIED,  LINKS_UPDATED, UNVERIFIED"
    })
    @DisplayName("Legal transitions match CT Hub: approve proposals and moved projects, move or cancel anything live")
    void shouldAllowLegalTransitions(ProjectStatus from, ProjectAction action, ProjectStatus expected) {
        assertEquals(expected, ProjectLifecycle.next(from, action));
    }

    @ParameterizedTest(name = "{0} + {1} is a 409")
    @CsvSource({
            "VERIFIED,  VERIFIED",
            "CANCELLED, VERIFIED",
            "CANCELLED, RESCHEDULED",
            "CANCELLED, CANCELLED",
            "CANCELLED, LINKS_UPDATED"
    })
    @DisplayName("Illegal transitions conflict with the current state (409): approved twice, or touching a cancelled project")
    void shouldRejectIllegalTransitions(ProjectStatus from, ProjectAction action) {
        assertThrows(ConflictException.class, () -> ProjectLifecycle.next(from, action));
    }

    @Test
    @DisplayName("A cancelled project explains itself")
    void shouldExplainCancelledProject() {
        ConflictException ex = assertThrows(ConflictException.class,
                () -> ProjectLifecycle.next(ProjectStatus.CANCELLED, ProjectAction.RESCHEDULED));
        assertEquals("This project was cancelled; it cannot be rescheduled", ex.getMessage());
    }
}
