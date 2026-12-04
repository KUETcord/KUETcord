package com.kuetcord.projecthub.calendar;

import com.kuetcord.calendar.dto.CalendarEventDto;
import com.kuetcord.calendar.model.CalendarEventType;
import com.kuetcord.calendar.spi.CalendarEventProvider;
import com.kuetcord.projecthub.dto.ProjectSummaryDto;
import com.kuetcord.projecthub.service.ProjectHubService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.List;
import java.util.Set;

/**
 * Member C's plug-in for Member A's Academic Calendar ({@code /calendar}): every Project Hub deadline as a
 * {@code PROJECT} item, filtered by the same target department / Year-Term / batch rules as the hub, so the
 * calendar stays in step with no copy of the data. A project is a deadline, so it starts and ends at
 * {@code dueAt}; the demo room, both links and the hub path ride along for the event panel.
 */
@Component
@RequiredArgsConstructor
public class ProjectHubCalendarEventProvider implements CalendarEventProvider {

    private final ProjectHubService projectHubService;

    @Override
    public Set<CalendarEventType> supportedTypes() {
        return Set.of(CalendarEventType.PROJECT);
    }

    @Override
    public List<CalendarEventDto> findEvents(Set<CalendarEventType> requestedTypes, Instant from, Instant to,
                                             String department, String yearTerm, String batch) {
        if (!requestedTypes.contains(CalendarEventType.PROJECT)) {
            return List.of();
        }
        return projectHubService.list(department, yearTerm, batch, null, null, null, from, to).stream()
                .map(ProjectHubCalendarEventProvider::toEvent)
                .toList();
    }

    static CalendarEventDto toEvent(ProjectSummaryDto p) {
        return new CalendarEventDto(
                "project:" + p.id(),
                p.id(),
                CalendarEventType.PROJECT,
                p.title(),
                p.courseOfferingId(),
                p.courseCode(),
                p.courseTitle(),
                p.targetDepartment(),
                p.targetYearTerm(),
                p.targetBatch(),
                p.dueAt(),
                p.dueAt(),
                null,
                p.demoRoom(),
                p.status().name(),
                p.assignedTeacher() == null ? null : p.assignedTeacher().displayName(),
                p.submissionLink(),
                p.submittedListLink(),
                p.linkedPlaygroundId() == null ? "/course-projects?focus=" + p.id() : "/playgrounds/" + p.linkedPlaygroundId());
    }
}
