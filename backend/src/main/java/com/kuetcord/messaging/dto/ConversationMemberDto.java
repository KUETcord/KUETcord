package com.kuetcord.messaging.dto;

import com.kuetcord.messaging.model.GroupRole;

import java.time.Instant;

public record ConversationMemberDto(
        Long userId,
        String displayName,
        String username,
        String avatarUrl,
        GroupRole groupRole,
        Instant joinedAt
) {
    /** Backward-compatible 5-arg constructor without {@code avatarUrl}. */
    public ConversationMemberDto(
            Long userId,
            String displayName,
            String username,
            GroupRole groupRole,
            Instant joinedAt
    ) {
        this(userId, displayName, username, null, groupRole, joinedAt);
    }
}
