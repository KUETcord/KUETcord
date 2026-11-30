package com.kuetcord.notifications.outbox;

import com.kuetcord.coursework.model.CourseworkType;
import com.kuetcord.coursework.service.CourseworkService;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Set;

/**
 * Assignment Hub and Presentation Hub lifecycle events. The service computes {@code recipientIds} inside
 * the emitting transaction (course followers, proposer, assigned teacher, minus the actor), so this handler
 * only formats the inbox entry. The target type is the work type, so the bell opens the right hub.
 */
@Component
public class CourseworkEventHandler implements OutboxEventHandler {

    @Override
    public Set<String> eventTypes() {
        return Set.of(
                CourseworkService.COURSEWORK_APPROVAL_REQUESTED,
                CourseworkService.COURSEWORK_VERIFIED,
                CourseworkService.COURSEWORK_RESCHEDULED,
                CourseworkService.COURSEWORK_CANCELLED,
                CourseworkService.COURSEWORK_LINKS_UPDATED);
    }

    @Override
    public List<NotificationDraft> toNotifications(ClaimedOutboxEvent event) {
        Long courseworkId = event.requireLong("courseworkId");
        CourseworkType type = CourseworkType.valueOf(event.text("workType"));
        String item = event.text("title") == null ? type.label() : event.text("title");
        String title = switch (event.eventType()) {
            case CourseworkService.COURSEWORK_APPROVAL_REQUESTED -> type.label() + " approval requested: " + item;
            case CourseworkService.COURSEWORK_VERIFIED -> type.label() + " approved: " + item;
            case CourseworkService.COURSEWORK_RESCHEDULED -> type.label() + " rescheduled: " + item;
            case CourseworkService.COURSEWORK_CANCELLED -> type.label() + " cancelled: " + item;
            case CourseworkService.COURSEWORK_LINKS_UPDATED -> type.label() + " links updated: " + item;
            default -> throw new IllegalArgumentException("Unsupported coursework event type " + event.eventType());
        };
        String detail = event.eventType().equals(CourseworkService.COURSEWORK_APPROVAL_REQUESTED)
                ? joinNonBlank("Proposed by " + event.text("actorName"), "due " + event.text("dueAt"))
                : event.text("reason");
        String preview = joinNonBlank(joinNonBlank(event.text("courseCode"), event.text("locationOrRoom")), detail);

        Long actorId = event.optionalLong("actorId");
        return event.requireLongList("recipientIds").stream()
                .distinct()
                .filter(id -> !id.equals(actorId))
                .map(recipientId -> new NotificationDraft(recipientId, event.eventType(), title, preview,
                        type.name(), courseworkId))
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
