package com.kuetcord.projecthub.dto;

import java.util.List;

/** A project card plus its audit trail (newest first) and the linked playground's title, if any. */
public record ProjectDetailDto(
        ProjectSummaryDto project,
        String linkedPlaygroundTitle,
        List<ProjectHistoryDto> history
) {
}
