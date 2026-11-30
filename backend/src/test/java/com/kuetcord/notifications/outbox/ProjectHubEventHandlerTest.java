package com.kuetcord.notifications.outbox;

import com.kuetcord.projecthub.service.ProjectHubService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ProjectHubEventHandlerTest {

    private final ProjectHubEventHandler handler = new ProjectHubEventHandler();

    private static ClaimedOutboxEvent event(String type, Map<String, Object> payload) {
        return new ClaimedOutboxEvent(1L, type, "77", payload, Instant.parse("2026-11-30T08:00:00Z"), 0);
    }

    @Test
    @DisplayName("Approval request goes to the teacher with course, proposer and due date; target is the project")
    void approvalRequestedGoesToTeacher() {
        List<NotificationDraft> drafts = handler.toNotifications(event(ProjectHubService.PROJECT_APPROVAL_REQUESTED, Map.of(
                "projectId", 77, "title", "Logic trainer", "courseCode", "EEE 1108", "actorId", 5,
                "actorName", "Karim Rahman", "dueAt", "2026-12-09T18:00:00Z", "recipientIds", List.of(9))));

        assertEquals(1, drafts.size());
        NotificationDraft draft = drafts.get(0);
        assertEquals(9L, draft.recipientId());
        assertEquals("Project approval requested: Logic trainer", draft.title());
        assertEquals("EEE 1108 · Proposed by Karim Rahman · due 2026-12-09T18:00:00Z", draft.preview());
        assertEquals(ProjectHubEventHandler.TARGET_PROJECT, draft.targetType());
        assertEquals(77L, draft.targetId());
    }

    @Test
    @DisplayName("Lifecycle updates fan out to every recipient once, never to the actor, with the reason as preview")
    void lifecycleUpdateSkipsActorAndDuplicates() {
        List<NotificationDraft> drafts = handler.toNotifications(event(ProjectHubService.PROJECT_RESCHEDULED, Map.of(
                "projectId", 77, "title", "Logic trainer", "courseCode", "EEE 1108", "actorId", 5,
                "reason", "Lab closed", "recipientIds", List.of(3, 5, 3, 8))));

        assertEquals(List.of(3L, 8L), drafts.stream().map(NotificationDraft::recipientId).toList());
        assertTrue(drafts.stream().allMatch(d -> d.title().equals("Project rescheduled: Logic trainer")));
        assertEquals("EEE 1108 · Lab closed", drafts.get(0).preview());
    }
}
