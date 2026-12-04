package com.kuetcord.notifications.outbox;

import com.kuetcord.coursework.service.CourseworkService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CourseworkEventHandlerTest {

    private final CourseworkEventHandler handler = new CourseworkEventHandler();

    private static ClaimedOutboxEvent event(String type, Map<String, Object> extra) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("courseworkId", 42);
        payload.put("workType", "PRESENTATION");
        payload.put("title", "Compiler design talk");
        payload.put("courseCode", "CSE 3201");
        payload.put("locationOrRoom", "Room 304");
        payload.put("dueAt", "2026-12-10T04:00:00Z");
        payload.put("actorId", 5);
        payload.put("actorName", "Karim Rahman");
        payload.put("recipientIds", List.of(7, 5, 7, 9));
        payload.putAll(extra);
        return new ClaimedOutboxEvent(1L, type, "42", payload, Instant.now(), 0);
    }

    @Test
    @DisplayName("Rescheduled presentation: titled by hub, preview has course, room and reason; actor and duplicates dropped")
    void formatsAndFiltersRecipients() {
        List<NotificationDraft> drafts = handler.toNotifications(
                event(CourseworkService.COURSEWORK_RESCHEDULED, Map.of("reason", "Projector broken")));

        assertEquals(List.of(7L, 9L), drafts.stream().map(NotificationDraft::recipientId).toList());
        NotificationDraft draft = drafts.get(0);
        assertEquals("Presentation rescheduled: Compiler design talk", draft.title());
        assertEquals("CSE 3201 · Room 304 · Projector broken", draft.preview());
        assertEquals("PRESENTATION", draft.targetType(), "the bell opens the Presentation Hub");
        assertEquals(42L, draft.targetId());
    }

    @Test
    @DisplayName("Approval request names the proposer and due date; a payload without recipients is retried")
    void approvalRequestAndBadPayload() {
        NotificationDraft draft = handler.toNotifications(event(CourseworkService.COURSEWORK_APPROVAL_REQUESTED,
                Map.of("workType", "ASSIGNMENT"))).get(0);
        assertEquals("Assignment approval requested: Compiler design talk", draft.title());
        assertTrue(draft.preview().contains("Proposed by Karim Rahman"));
        assertEquals("ASSIGNMENT", draft.targetType());

        Map<String, Object> noRecipients = new LinkedHashMap<>(event(CourseworkService.COURSEWORK_VERIFIED, Map.of()).payload());
        noRecipients.remove("recipientIds");
        ClaimedOutboxEvent broken = new ClaimedOutboxEvent(2L, CourseworkService.COURSEWORK_VERIFIED, "42", noRecipients, Instant.now(), 0);
        assertThrows(IllegalArgumentException.class, () -> handler.toNotifications(broken));
    }
}
