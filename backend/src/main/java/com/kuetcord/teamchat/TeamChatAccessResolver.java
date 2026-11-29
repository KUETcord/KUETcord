package com.kuetcord.teamchat;

import com.kuetcord.messaging.access.ConversationAccessResolver;
import com.kuetcord.messaging.model.Conversation;
import com.kuetcord.messaging.model.ConversationType;
import com.kuetcord.playgrounds.model.PlaygroundPermission;
import com.kuetcord.playgrounds.model.PlaygroundRole;
import com.kuetcord.playgrounds.repository.PlaygroundMemberRepository;
import com.kuetcord.playgrounds.repository.PlaygroundRepository;
import com.kuetcord.studycircles.repository.StudyCircleMemberRepository;
import com.kuetcord.teamchat.TeamChatStore.Owner;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.EnumSet;
import java.util.Set;

/**
 * Member C's plug-in for Member B's {@code ConversationAccessPolicy}: who may read and post in a team chat
 * is decided by team membership, not by {@code conversation_members}, so it can never drift from the board.
 * <ul>
 *   <li>PLAYGROUND: every member reads; LEAD and CONTRIBUTOR post; VIEWERs are read-only; an ARCHIVED
 *       playground's chat is read-only for everyone, like its board.</li>
 *   <li>STUDY_CIRCLE: every member reads and posts.</li>
 * </ul>
 * A conversation that no team owns is denied (fail closed).
 */
@Component
@RequiredArgsConstructor
public class TeamChatAccessResolver implements ConversationAccessResolver {

    private final TeamChatStore store;
    private final PlaygroundRepository playgroundRepository;
    private final PlaygroundMemberRepository playgroundMemberRepository;
    private final StudyCircleMemberRepository circleMemberRepository;

    @Override
    public Set<ConversationType> supportedTypes() {
        return EnumSet.of(ConversationType.PLAYGROUND, ConversationType.STUDY_CIRCLE);
    }

    @Override
    public boolean canAccess(Conversation conversation, Long userId) {
        if (conversation.getType() == ConversationType.PLAYGROUND) {
            return playgroundRole(conversation, userId) != null;
        }
        return store.ownerOf(Owner.STUDY_CIRCLE, conversation.getId())
                .flatMap(circleId -> circleMemberRepository.findRole(circleId, userId))
                .isPresent();
    }

    @Override
    public boolean canSend(Conversation conversation, Long userId) {
        if (conversation.getType() != ConversationType.PLAYGROUND) {
            return canAccess(conversation, userId);
        }
        return store.ownerOf(Owner.PLAYGROUND, conversation.getId())
                .flatMap(playgroundRepository::findById)
                .filter(playground -> !playground.isArchived())
                .flatMap(playground -> playgroundMemberRepository.findRole(playground.getId(), userId))
                .map(role -> role.grants(PlaygroundPermission.EDIT_BOARD))
                .orElse(false);
    }

    private PlaygroundRole playgroundRole(Conversation conversation, Long userId) {
        return store.ownerOf(Owner.PLAYGROUND, conversation.getId())
                .flatMap(playgroundId -> playgroundMemberRepository.findRole(playgroundId, userId))
                .orElse(null);
    }
}
