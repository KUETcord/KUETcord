package com.kuetcord.teamchat;

import com.kuetcord.messaging.model.ConversationType;

/**
 * A team's chat in the shared message engine. The client opens it at {@code /messaging?c={conversationId}}
 * and talks to it through Member B's REST history and STOMP endpoints like any other conversation.
 */
public record TeamChatDto(
        Long conversationId,
        ConversationType type,
        String title,
        int memberCount,
        boolean created
) {
}
