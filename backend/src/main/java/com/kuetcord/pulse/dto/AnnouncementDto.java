package com.kuetcord.pulse.dto;

import com.kuetcord.common.dto.UserRefDto;
import com.kuetcord.pulse.model.AnnouncementAuthorRole;
import com.kuetcord.pulse.model.AnnouncementCategory;

import java.time.Instant;

/** A Campus Pulse notice. A null target means "everyone" (all Year-Terms / departments / batches). */
public record AnnouncementDto(
        Long id,
        String organization,
        AnnouncementCategory category,
        String title,
        String body,
        String sourceUrl,
        Instant publishedAt,
        UserRefDto author,
        AnnouncementAuthorRole authorRole,
        String targetDepartment,
        String targetYearTerm,
        String targetBatch
) {
}
