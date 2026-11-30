package com.kuetcord.coursework.model;

import com.kuetcord.calendar.model.CalendarEventType;

/**
 * Which hub an item belongs to. Both hubs share one table, API and lifecycle; only wording and routes differ.
 * Mirrors {@code chk_coursework_type} in V17.
 */
public enum CourseworkType {
    ASSIGNMENT("Assignment", "/assignments", CalendarEventType.ASSIGNMENT),
    PRESENTATION("Presentation", "/presentations", CalendarEventType.PRESENTATION);

    private final String label;
    private final String hubPath;
    private final CalendarEventType calendarType;

    CourseworkType(String label, String hubPath, CalendarEventType calendarType) {
        this.label = label;
        this.hubPath = hubPath;
        this.calendarType = calendarType;
    }

    public String label() {
        return label;
    }

    public String hubPath() {
        return hubPath;
    }

    public CalendarEventType calendarType() {
        return calendarType;
    }
}
