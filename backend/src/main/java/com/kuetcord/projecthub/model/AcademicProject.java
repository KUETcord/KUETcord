package com.kuetcord.projecthub.model;

import com.kuetcord.auth.model.User;
import com.kuetcord.cthub.model.CourseOffering;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/**
 * A sessional or course project (Project Hub). Distinct from an open hackathon Playground, but a team can
 * link one for its Kanban board. Status changes and edits are guarded by {@code @Version}: every write
 * carries the version the client last saw and a stale one is a 409.
 */
@Entity
@Table(name = "academic_projects")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AcademicProject {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "course_offering_id", nullable = false, updatable = false)
    private CourseOffering courseOffering;

    @Column(name = "title", nullable = false, length = 150)
    private String title;

    @Column(name = "description", columnDefinition = "TEXT")
    private String description;

    @Column(name = "due_at", nullable = false)
    private Instant dueAt;

    @Column(name = "demo_room", length = 100)
    private String demoRoom;

    @Builder.Default
    @Column(name = "team_size_min", nullable = false)
    private int teamSizeMin = 1;

    @Builder.Default
    @Column(name = "team_size_max", nullable = false)
    private int teamSizeMax = 4;

    @Column(name = "submission_link", length = 500)
    private String submissionLink;

    @Column(name = "submitted_list_link", length = 500)
    private String submittedListLink;

    /** The student batch's department (may differ from the course's, e.g. CSE students in EEE 1108). */
    @Column(name = "target_department", nullable = false, length = 16, updatable = false)
    private String targetDepartment;

    @Column(name = "target_year_term", length = 10, updatable = false)
    private String targetYearTerm;

    @Column(name = "target_batch", length = 20, updatable = false)
    private String targetBatch;

    @Builder.Default
    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 30)
    private ProjectStatus status = ProjectStatus.UNVERIFIED;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "submitted_by", nullable = false, updatable = false)
    private User submittedBy;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "verified_by")
    private User verifiedBy;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "assigned_teacher_id")
    private User assignedTeacher;

    @Column(name = "linked_playground_id")
    private Long linkedPlaygroundId;

    @Version
    @Column(name = "version", nullable = false)
    private Long version;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    /** Department of the course itself; differs from {@link #targetDepartment} for a cross-department project. */
    public boolean isCrossDepartment() {
        return courseOffering != null && courseOffering.getDepartment() != null
                && !courseOffering.getDepartment().trim().equalsIgnoreCase(targetDepartment);
    }

    @PrePersist
    protected void onCreate() {
        Instant now = Instant.now();
        if (createdAt == null) {
            createdAt = now;
        }
        updatedAt = now;
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = Instant.now();
    }
}
