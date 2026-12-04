package com.kuetcord.coursework.dto;

import com.kuetcord.common.dto.UserRefDto;
import com.kuetcord.coursework.model.CourseworkAction;
import com.kuetcord.coursework.model.CourseworkStatus;

import java.time.Instant;

public record CourseworkHistoryDto(
        Long id,
        CourseworkAction action,
        CourseworkStatus previousStatus,
        CourseworkStatus newStatus,
        Instant previousDueAt,
        Instant newDueAt,
        String reason,
        UserRefDto changedBy,
        Instant changedAt
) {

    /** JPQL constructor projection (actor's name joined in one query). */
    public CourseworkHistoryDto(Long id, CourseworkAction action, CourseworkStatus previousStatus,
                                CourseworkStatus newStatus, Instant previousDueAt, Instant newDueAt, String reason,
                                Long changedById, String changedByName, Instant changedAt) {
        this(id, action, previousStatus, newStatus, previousDueAt, newDueAt, reason,
                UserRefDto.of(changedById, changedByName), changedAt);
    }
}
