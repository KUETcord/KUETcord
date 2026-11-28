package com.kuetcord.messaging.dto;

/**
 * One hit in the people picker (open DM, create or extend a group DM).
 * E-mail is deliberately not exposed; {@code username} is what {@code @mentions} use.
 */
public record UserSearchResultDto(
        Long id,
        String displayName,
        String username,
        String department,
        String batch,
        String avatarUrl) {
}
