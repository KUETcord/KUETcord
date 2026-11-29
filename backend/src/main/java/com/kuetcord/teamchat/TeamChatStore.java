package com.kuetcord.teamchat;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Optional;

/**
 * SQL for linking a playground or study circle to its conversation in Member B's engine.
 *
 * <p>Plain JDBC on purpose: setting {@code conversation_id} must not bump the playground's {@code @Version}
 * (that would turn every teammate's next metadata edit into a 409), and the owner row is locked with
 * {@code SELECT ... FOR UPDATE} so concurrent "open chat" calls create exactly one conversation.
 */
@Component
@RequiredArgsConstructor
class TeamChatStore {

    /** Table and member-table pair for each kind of team. Identifiers are constants, never user input. */
    enum Owner {
        PLAYGROUND("playgrounds", "playground_members", "playground_id"),
        STUDY_CIRCLE("study_circles", "study_circle_members", "study_circle_id");

        final String table;
        final String memberTable;
        final String memberKey;

        Owner(String table, String memberTable, String memberKey) {
            this.table = table;
            this.memberTable = memberTable;
            this.memberKey = memberKey;
        }
    }

    private final JdbcTemplate jdbc;

    /** Locks the owner row until the transaction ends and returns its current conversation, if any. */
    Optional<Long> lockConversationId(Owner owner, long ownerId) {
        List<Long> rows = jdbc.query("SELECT conversation_id FROM " + owner.table + " WHERE id = ? FOR UPDATE",
                (rs, i) -> (Long) rs.getObject(1), ownerId);
        return rows.isEmpty() ? Optional.empty() : Optional.ofNullable(rows.get(0));
    }

    Optional<Long> conversationId(Owner owner, long ownerId) {
        List<Long> rows = jdbc.query("SELECT conversation_id FROM " + owner.table + " WHERE id = ?",
                (rs, i) -> (Long) rs.getObject(1), ownerId);
        return rows.isEmpty() ? Optional.empty() : Optional.ofNullable(rows.get(0));
    }

    void linkConversation(Owner owner, long ownerId, long conversationId) {
        jdbc.update("UPDATE " + owner.table + " SET conversation_id = ? WHERE id = ?", conversationId, ownerId);
    }

    /** The team that owns a conversation, if it is a team chat. */
    Optional<Long> ownerOf(Owner owner, long conversationId) {
        List<Long> rows = jdbc.queryForList("SELECT id FROM " + owner.table + " WHERE conversation_id = ?",
                Long.class, conversationId);
        return rows.stream().findFirst();
    }

    /**
     * Mirrors team membership into {@code conversation_members}, which Member B's conversation list and
     * message notifications read. Access itself is decided by team membership (see TeamChatAccessResolver),
     * so these rows are a projection: new members are added, re-joined members reactivated, and people who
     * left the team marked REMOVED.
     *
     * @return the number of ACTIVE chat members afterwards
     */
    int syncMembers(Owner owner, long ownerId, long conversationId) {
        jdbc.update("""
                INSERT INTO conversation_members (conversation_id, user_id, group_role, active_status, joined_at)
                SELECT ?, m.user_id, 'GROUP_MEMBER', 'ACTIVE', NOW()
                FROM %s m WHERE m.%s = ?
                ON CONFLICT (conversation_id, user_id) DO UPDATE
                    SET active_status = 'ACTIVE', left_at = NULL
                    WHERE conversation_members.active_status <> 'ACTIVE'
                """.formatted(owner.memberTable, owner.memberKey), conversationId, ownerId);
        jdbc.update("""
                UPDATE conversation_members SET active_status = 'REMOVED', left_at = NOW()
                WHERE conversation_id = ? AND active_status = 'ACTIVE'
                  AND user_id NOT IN (SELECT m.user_id FROM %s m WHERE m.%s = ?)
                """.formatted(owner.memberTable, owner.memberKey), conversationId, ownerId);
        Integer active = jdbc.queryForObject(
                "SELECT COUNT(*) FROM conversation_members WHERE conversation_id = ? AND active_status = 'ACTIVE'",
                Integer.class, conversationId);
        return active == null ? 0 : active;
    }

    void renameConversation(long conversationId, String title) {
        jdbc.update("UPDATE conversations SET title = ? WHERE id = ?", title, conversationId);
    }
}
