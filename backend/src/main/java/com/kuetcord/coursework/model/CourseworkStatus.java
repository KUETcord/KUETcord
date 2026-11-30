package com.kuetcord.coursework.model;

/** Same lifecycle as a CT: proposed (UNVERIFIED), approved by the course teacher, moved, or called off. */
public enum CourseworkStatus {
    UNVERIFIED,
    VERIFIED,
    RESCHEDULED,
    CANCELLED
}
