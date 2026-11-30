package com.kuetcord.messaging.dto;

import java.util.List;

/**
 * Public user profile exposed to authenticated campus members.
 * Excludes credentials, email address, and internal status metadata.
 */
public record PublicUserProfileDto(
        Long id,
        String displayName,
        String username,
        String department,
        String batch,
        String yearTerm,
        String rollNumber,
        String bio,
        String avatarUrl,
        List<String> roles) {
}
