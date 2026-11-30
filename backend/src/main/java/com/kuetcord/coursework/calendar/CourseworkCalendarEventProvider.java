package com.kuetcord.coursework.calendar;

import com.kuetcord.calendar.dto.CalendarEventDto;
import com.kuetcord.calendar.model.CalendarEventType;
import com.kuetcord.calendar.spi.CalendarEventProvider;
import com.kuetcord.coursework.dto.CourseworkSummaryDto;
import com.kuetcord.coursework.model.CourseworkType;
import com.kuetcord.coursework.service.CourseworkService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

/**
 * Puts Assignment Hub and Presentation Hub deadlines on Member A's Academic Calendar ({@code /calendar}).
 * Filters by the item's target batch, like the hubs, so an EEE 1107 assignment for CSE 1-1 shows on the CSE
 * calendar and not on EEE's. One query serves both types when the calendar asks for both.
 */
@Component
@RequiredArgsConstructor
public class CourseworkCalendarEventProvider implements CalendarEventProvider {

    private final CourseworkService courseworkService;

    @Override
    public Set<CalendarEventType> supportedTypes() {
        return Set.of(CalendarEventType.ASSIGNMENT, CalendarEventType.PRESENTATION);
    }

    @Override
    public List<CalendarEventDto> findEvents(Set<CalendarEventType> requestedTypes, Instant from, Instant to,
                                             String department, String yearTerm, String batch) {
        Set<CourseworkType> types = EnumSet.noneOf(CourseworkType.class);
        for (CourseworkType type : CourseworkType.values()) {
            if (requestedTypes.contains(type.calendarType())) {
                types.add(type);
            }
        }
        if (types.isEmpty()) {
            return List.of();
        }
        return courseworkService.list(types, department, yearTerm, batch, null, null, null, from, to).stream()
                .map(CourseworkCalendarEventProvider::toEvent)
                .toList();
    }

    static CalendarEventDto toEvent(CourseworkSummaryDto c) {
        return new CalendarEventDto(
                c.workType().name().toLowerCase() + ":" + c.id(),
                c.id(),
                c.workType().calendarType(),
                c.title(),
                c.courseOfferingId(),
                c.courseCode(),
                c.courseTitle(),
                c.targetDepartment(),
                c.targetYearTerm(),
                c.targetBatch(),
                c.dueAt(),
                c.dueAt(),
                null,
                c.locationOrRoom(),
                c.status().name(),
                c.assignedTeacher() == null ? null : c.assignedTeacher().displayName(),
                c.submissionLink(),
                c.submittedListLink(),
                c.workType().hubPath() + "?focus=" + c.id());
    }
}
