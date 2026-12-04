package com.kuetcord.teamchat;

import com.kuetcord.common.exception.ForbiddenException;
import com.kuetcord.messaging.model.Conversation;
import com.kuetcord.messaging.model.ConversationType;
import com.kuetcord.messaging.repository.ConversationRepository;
import com.kuetcord.playgrounds.access.PlaygroundAccess;
import com.kuetcord.playgrounds.access.PlaygroundAccessPolicy;
import com.kuetcord.playgrounds.model.PlaygroundPermission;
import com.kuetcord.studycircles.access.StudyCircleAccessPolicy;
import com.kuetcord.studycircles.model.StudyCircle;
import com.kuetcord.teamchat.TeamChatStore.Owner;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Connects playgrounds and study circles to Member B's shared conversation engine (ADR-004): one
 * PLAYGROUND or STUDY_CIRCLE conversation per team, created on first use and linked through the team's
 * {@code conversation_id}. Messages, history, read state, typing and notifications are then Member B's.
 */
@Service
@RequiredArgsConstructor
@Transactional
public class TeamChatService {

    private final TeamChatStore store;
    private final ConversationRepository conversationRepository;
    private final PlaygroundAccessPolicy playgroundAccess;
    private final StudyCircleAccessPolicy circleAccess;

    /** Any member (VIEWERs included, read-only) may open it; outsiders of a PUBLIC playground may not. */
    public TeamChatDto openPlaygroundChat(Long playgroundId, Long userId) {
        PlaygroundAccess access = playgroundAccess.require(playgroundId, userId, PlaygroundPermission.VIEW);
        if (!access.isMember()) {
            throw new ForbiddenException("Only members of this playground can use its team chat");
        }
        return open(Owner.PLAYGROUND, playgroundId, ConversationType.PLAYGROUND, access.playground().getTitle(), userId);
    }

    public TeamChatDto openCircleChat(Long circleId, Long userId) {
        StudyCircle circle = circleAccess.requireMember(circleId, userId);
        return open(Owner.STUDY_CIRCLE, circleId, ConversationType.STUDY_CIRCLE, circle.getName(), userId);
    }

    /** Called when someone joins a team, so they see the chat and get its notifications straight away. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void syncPlaygroundMembers(Long playgroundId) {
        store.conversationId(Owner.PLAYGROUND, playgroundId)
                .ifPresent(cid -> store.syncMembers(Owner.PLAYGROUND, playgroundId, cid));
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void syncCircleMembers(Long circleId) {
        store.conversationId(Owner.STUDY_CIRCLE, circleId)
                .ifPresent(cid -> store.syncMembers(Owner.STUDY_CIRCLE, circleId, cid));
    }

    /** Keeps the chat's name in the conversation list in step with a renamed playground. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void renamePlaygroundChat(Long playgroundId, String title) {
        store.conversationId(Owner.PLAYGROUND, playgroundId).ifPresent(cid -> store.renameConversation(cid, title));
    }

    private TeamChatDto open(Owner owner, long ownerId, ConversationType type, String title, Long userId) {
        // The row lock makes "check, create, link" atomic: concurrent first opens wait here and then see
        // the conversation the first caller linked, so a team never ends up with two chats.
        Long existing = store.lockConversationId(owner, ownerId).orElse(null);
        boolean created = existing == null;
        long conversationId;
        if (created) {
            Conversation conversation = conversationRepository.saveAndFlush(Conversation.builder()
                    .type(type)
                    .title(title)
                    .creatorId(userId)
                    .build());
            conversationId = conversation.getId();
            store.linkConversation(owner, ownerId, conversationId);
        } else {
            conversationId = existing;
        }
        int members = store.syncMembers(owner, ownerId, conversationId);
        return new TeamChatDto(conversationId, type, title, members, created);
    }
}
