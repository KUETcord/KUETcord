package com.kuetcord.coursework.model;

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
 * An assignment or a presentation (V17 {@code coursework_items}). {@code @Version} makes every lifecycle
 * write optimistic: two people acting on the same stale card get one success and one 409.
 */
@Entity
@Table(name = "coursework_items")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CourseworkItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Enumerated(EnumType.STRING)
    @Column(name = "work_type", nullable = false, length = 20, updatable = false)
    private CourseworkType workType;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "course_offering_id", nullable = false, updatable = false)
    private CourseOffering courseOffering;

    @Column(name = "title", nullable = false, length = 150)
    private String title;

    @Column(name = "description", columnDefinition = "TEXT")
    private String description;

    @Column(name = "due_at", nullable = false)
    private Instant dueAt;

    /** Presentation room or lab; optional for assignments (e.g. "Submit in Lab 3"). */
    @Column(name = "location_or_room", length = 100)
    private String locationOrRoom;

    @Column(name = "submission_link", length = 500)
    private String submissionLink;

    @Column(name = "submitted_list_link", length = 500)
    private String submittedListLink;

    /** The student batch's department (may differ from the course's, e.g. CSE students in EEE 1107). */
    @Column(name = "target_department", nullable = false, length = 16, updatable = false)
    private String targetDepartment;

    @Column(name = "target_year_term", length = 10, updatable = false)
    private String targetYearTerm;

    @Column(name = "target_batch", length = 20, updatable = false)
    private String targetBatch;

    @Builder.Default
    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 30)
    private CourseworkStatus status = CourseworkStatus.UNVERIFIED;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "submitted_by", nullable = false, updatable = false)
    private User submittedBy;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "verified_by")
    private User verifiedBy;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "assigned_teacher_id")
    private User assignedTeacher;

    @Version
    @Column(name = "version", nullable = false)
    private Long version;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    /** The course is offered by another department than the batch it targets ("Cross-Dept" badge). */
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
