package com.kuetcord.messaging.service;

import com.kuetcord.auth.model.User;
import com.kuetcord.common.exception.BadRequestException;
import com.kuetcord.messaging.dto.UserSearchResultDto;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;

/**
 * People search for the messaging pickers. Only active, e-mail-verified accounts are returned,
 * because only they can be added to a DM or group; the caller is never in their own results.
 * <p>
 * Matching is a case-insensitive prefix on display name, username or roll number, plus a prefix on
 * any word of the display name ("islam" finds "Sadia Islam"). LIKE wildcards in the query are escaped.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class UserDirectoryService {

    public static final int MIN_QUERY_LENGTH = 2;
    public static final int MAX_QUERY_LENGTH = 50;
    public static final int DEFAULT_LIMIT = 10;
    public static final int MAX_LIMIT = 20;

    private final EntityManager entityManager;

    public List<UserSearchResultDto> search(Long callerId, String query, Integer limit) {
        String q = query == null ? "" : query.strip();
        if (q.length() < MIN_QUERY_LENGTH) {
            throw new BadRequestException("Type at least " + MIN_QUERY_LENGTH + " characters to search");
        }
        if (q.length() > MAX_QUERY_LENGTH) {
            throw new BadRequestException("Search text must be at most " + MAX_QUERY_LENGTH + " characters");
        }
        int pageSize = limit == null ? DEFAULT_LIMIT : Math.min(Math.max(limit, 1), MAX_LIMIT);
        String prefix = escapeLike(q.toLowerCase(Locale.ROOT)) + "%";

        return entityManager.createQuery("""
                        SELECT u FROM User u
                         WHERE u.status = com.kuetcord.auth.model.UserStatus.ACTIVE
                           AND u.emailVerifiedAt IS NOT NULL
                           AND u.id <> :callerId
                           AND (LOWER(u.displayName) LIKE :prefix ESCAPE '\\'
                             OR LOWER(u.displayName) LIKE :wordPrefix ESCAPE '\\'
                             OR LOWER(COALESCE(u.username, '')) LIKE :prefix ESCAPE '\\'
                             OR LOWER(COALESCE(u.rollNumber, '')) LIKE :prefix ESCAPE '\\')
                         ORDER BY LOWER(u.displayName) ASC, u.id ASC
                        """, User.class)
                .setParameter("callerId", callerId)
                .setParameter("prefix", prefix)
                .setParameter("wordPrefix", "% " + prefix)
                .setMaxResults(pageSize)
                .getResultList()
                .stream()
                .map(u -> new UserSearchResultDto(u.getId(), u.getDisplayName(), u.getUsername(),
                        u.getDepartment(), u.getBatch(), u.getAvatarUrl()))
                .toList();
    }

    static String escapeLike(String value) {
        return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
