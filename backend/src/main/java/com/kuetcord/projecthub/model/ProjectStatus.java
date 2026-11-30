package com.kuetcord.projecthub.model;

/** Same lifecycle as a CT: proposed (UNVERIFIED), approved by the course teacher, moved, or called off. */
public enum ProjectStatus {
    UNVERIFIED,
    VERIFIED,
    RESCHEDULED,
    CANCELLED
}
