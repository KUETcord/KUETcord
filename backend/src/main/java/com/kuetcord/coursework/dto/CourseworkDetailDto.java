package com.kuetcord.coursework.dto;

import java.util.List;

/** A card plus its audit trail, newest first. */
public record CourseworkDetailDto(CourseworkSummaryDto item, List<CourseworkHistoryDto> history) {
}
