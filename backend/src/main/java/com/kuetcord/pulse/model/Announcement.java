package com.kuetcord.pulse.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;

/**
 * A verified campus notice (Campus Pulse): department seminars, club events, academic and career notices.
 * Staff publish official notices to anyone; a CR publishes only batch notices for their own department
 * (see AnnouncementService). Each notice carries its author role, so readers can tell the two apart.
 */
@Entity
@Table(name = "announcements")
@Getter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class Announcement {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Publishing body, e.g. {@code CSE_DEPT}, {@code ROBOTICS_CLUB}. */
    @Column(name = "organization", nullable = false, length = 100)
    private String organization;

    @Enumerated(EnumType.STRING)
    @Column(name = "category", nullable = false, length = 50)
    private AnnouncementCategory category;

    @Column(name = "title", nullable = false, length = 200)
    private String title;

    @Column(name = "body", nullable = false)
    private String body;

    @Column(name = "source_url", length = 500)
    private String sourceUrl;

    @Column(name = "published_at", nullable = false, updatable = false)
    private Instant publishedAt;

    @Column(name = "author_id", nullable = false, updatable = false)
    private Long authorId;

    /** STAFF (teacher, moderator, admin) or CR. A CR notice is always scoped to one department and Year-Term. */
    @Builder.Default
    @Enumerated(EnumType.STRING)
    @Column(name = "author_role", nullable = false, length = 30, updatable = false)
    private AnnouncementAuthorRole authorRole = AnnouncementAuthorRole.STAFF;

    /** Null = every department. */
    @Column(name = "target_department", length = 50, updatable = false)
    private String targetDepartment;

    /** Null = every Year-Term ({@code 1-1} .. {@code 4-2}). */
    @Column(name = "target_year_term", length = 10, updatable = false)
    private String targetYearTerm;

    /** Null = every batch. */
    @Column(name = "target_batch", length = 20, updatable = false)
    private String targetBatch;

    @PrePersist
    protected void onCreate() {
        if (publishedAt == null) {
            publishedAt = Instant.now();
        }
    }
}
