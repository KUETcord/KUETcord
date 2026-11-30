package com.kuetcord.projecthub.model;

/** What a history row records. Mirrors {@code chk_project_history_action} in V18. */
public enum ProjectAction {
    PROPOSED,
    VERIFIED,
    RESCHEDULED,
    CANCELLED,
    LINKS_UPDATED
}
