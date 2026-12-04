package com.kuetcord.projecthub.dto;

import com.kuetcord.common.dto.UserRefDto;
import com.kuetcord.projecthub.model.ProjectAction;
import com.kuetcord.projecthub.model.ProjectStatus;

import java.time.Instant;

public record ProjectHistoryDto(
        Long id,
        ProjectAction action,
        ProjectStatus previousStatus,
        ProjectStatus newStatus,
        Instant previousDueAt,
        Instant newDueAt,
        String reason,
        UserRefDto changedBy,
        Instant changedAt
) {
    public ProjectHistoryDto(Long id, ProjectAction action, ProjectStatus previousStatus, ProjectStatus newStatus,
                             Instant previousDueAt, Instant newDueAt, String reason,
                             Long changedById, String changedByName, Instant changedAt) {
        this(id, action, previousStatus, newStatus, previousDueAt, newDueAt, reason,
                UserRefDto.of(changedById, changedByName), changedAt);
    }
}
