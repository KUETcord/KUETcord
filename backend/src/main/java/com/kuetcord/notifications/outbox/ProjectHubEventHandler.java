package com.kuetcord.notifications.outbox;

import com.kuetcord.projecthub.service.ProjectHubService;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Set;

/**
 * Member C's Project Hub events for Member B's SKIP LOCKED outbox worker. Recipients are computed inside
 * the emitting transaction ({@code recipientIds}: the assigned teacher for a proposal; course followers,
 * the linked team, the proposer and the teacher for later changes, never the actor), so this handler only
 * formats the inbox entry. The target opens the project in the hub.
 */
@Component
public class ProjectHubEventHandler implements OutboxEventHandler {

    public static final String TARGET_PROJECT = "PROJECT";

    @Override
    public Set<String> eventTypes() {
        return Set.of(
                ProjectHubService.PROJECT_APPROVAL_REQUESTED,
                ProjectHubService.PROJECT_VERIFIED,
                ProjectHubService.PROJECT_RESCHEDULED,
                ProjectHubService.PROJECT_CANCELLED,
                ProjectHubService.PROJECT_LINKS_UPDATED);
    }

    @Override
    public List<NotificationDraft> toNotifications(ClaimedOutboxEvent event) {
        Long projectId = event.requireLong("projectId");
        String project = event.text("title") == null ? "Course project" : event.text("title");
        String title = switch (event.eventType()) {
            case ProjectHubService.PROJECT_APPROVAL_REQUESTED -> "Project approval requested: " + project;
            case ProjectHubService.PROJECT_VERIFIED -> "Project approved: " + project;
            case ProjectHubService.PROJECT_RESCHEDULED -> "Project rescheduled: " + project;
            case ProjectHubService.PROJECT_CANCELLED -> "Project cancelled: " + project;
            case ProjectHubService.PROJECT_LINKS_UPDATED -> "Project links updated: " + project;
            default -> throw new IllegalArgumentException("Unsupported Project Hub event type " + event.eventType());
        };
        String detail = event.eventType().equals(ProjectHubService.PROJECT_APPROVAL_REQUESTED)
                ? joinNonBlank("Proposed by " + event.text("actorName"), "due " + event.text("dueAt"))
                : event.text("reason");
        String preview = joinNonBlank(event.text("courseCode"), detail);

        Long actorId = event.optionalLong("actorId");
        return event.requireLongList("recipientIds").stream()
                .distinct()
                .filter(id -> !id.equals(actorId))
                .map(recipientId -> new NotificationDraft(recipientId, event.eventType(), title, preview,
                        TARGET_PROJECT, projectId))
                .toList();
    }

    private static String joinNonBlank(String first, String second) {
        boolean hasFirst = first != null && !first.isBlank();
        boolean hasSecond = second != null && !second.isBlank();
        if (hasFirst && hasSecond) {
            return first + " · " + second;
        }
        return hasFirst ? first : hasSecond ? second : null;
    }
}
