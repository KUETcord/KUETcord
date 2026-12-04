package com.kuetcord.coursework.model;

import com.kuetcord.common.exception.ConflictException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Every cell of the transition table, without a database. */
class CourseworkLifecycleTest {

    @Test
    @DisplayName("Verify only from UNVERIFIED or RESCHEDULED; approving twice is a 409")
    void verifyTransitions() {
        assertEquals(CourseworkStatus.VERIFIED,
                CourseworkLifecycle.next(CourseworkStatus.UNVERIFIED, CourseworkAction.VERIFIED, CourseworkType.ASSIGNMENT));
        assertEquals(CourseworkStatus.VERIFIED,
                CourseworkLifecycle.next(CourseworkStatus.RESCHEDULED, CourseworkAction.VERIFIED, CourseworkType.PRESENTATION));
        ConflictException twice = assertThrows(ConflictException.class,
                () -> CourseworkLifecycle.next(CourseworkStatus.VERIFIED, CourseworkAction.VERIFIED, CourseworkType.ASSIGNMENT));
        assertEquals("A VERIFIED assignment cannot be approved again", twice.getMessage());
    }

    @Test
    @DisplayName("Reschedule, cancel and link edits work on any live item; links keep the status")
    void liveTransitions() {
        for (CourseworkStatus live : new CourseworkStatus[]{CourseworkStatus.UNVERIFIED, CourseworkStatus.VERIFIED, CourseworkStatus.RESCHEDULED}) {
            assertEquals(CourseworkStatus.RESCHEDULED, CourseworkLifecycle.next(live, CourseworkAction.RESCHEDULED, CourseworkType.ASSIGNMENT));
            assertEquals(CourseworkStatus.CANCELLED, CourseworkLifecycle.next(live, CourseworkAction.CANCELLED, CourseworkType.ASSIGNMENT));
            assertEquals(live, CourseworkLifecycle.next(live, CourseworkAction.LINKS_UPDATED, CourseworkType.ASSIGNMENT));
        }
    }

    @Test
    @DisplayName("CANCELLED is final, with a message that names the hub")
    void cancelledIsFinal() {
        for (CourseworkAction action : new CourseworkAction[]{CourseworkAction.VERIFIED, CourseworkAction.RESCHEDULED,
                CourseworkAction.CANCELLED, CourseworkAction.LINKS_UPDATED}) {
            assertFalse(CourseworkLifecycle.allows(CourseworkStatus.CANCELLED, action), action.name());
        }
        ConflictException ex = assertThrows(ConflictException.class,
                () -> CourseworkLifecycle.next(CourseworkStatus.CANCELLED, CourseworkAction.RESCHEDULED, CourseworkType.PRESENTATION));
        assertEquals("This presentation was cancelled; it cannot be rescheduled", ex.getMessage());
        assertTrue(CourseworkLifecycle.allows(CourseworkStatus.UNVERIFIED, CourseworkAction.CANCELLED));
        assertFalse(CourseworkLifecycle.allows(CourseworkStatus.UNVERIFIED, CourseworkAction.PROPOSED));
    }
}
