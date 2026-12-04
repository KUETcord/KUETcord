package com.kuetcord.coursework.model;

/** What a history row records. Mirrors {@code chk_coursework_history_action} in V17. */
public enum CourseworkAction {
    PROPOSED,
    VERIFIED,
    RESCHEDULED,
    CANCELLED,
    LINKS_UPDATED
}
