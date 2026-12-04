package com.kuetcord.projecthub.repository;

import com.kuetcord.projecthub.model.AcademicProject;
import com.kuetcord.projecthub.model.ProjectStatus;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

public interface AcademicProjectRepository extends JpaRepository<AcademicProject, Long>, JpaSpecificationExecutor<AcademicProject> {

    /** Course and all three people fetched in the same query, so a hub page never loads them one by one. */
    @Override
    @EntityGraph(attributePaths = {"courseOffering", "submittedBy", "assignedTeacher", "verifiedBy"})
    List<AcademicProject> findAll(Specification<AcademicProject> spec, Sort sort);

    @EntityGraph(attributePaths = {"courseOffering", "submittedBy", "assignedTeacher", "verifiedBy"})
    Optional<AcademicProject> findWithDetailsById(Long id);

    /**
     * Hub and calendar filters. Department and Year-Term are matched on the project's <em>target</em> batch
     * (falling back to the course's Year-Term only when the project has none), never on the course's
     * department: CSE 1-1 students must see their EEE 1108 project. A batch filter keeps projects aimed at
     * every batch (no target_batch). Served by {@code idx_projects_target_due}.
     */
    static Specification<AcademicProject> matching(String department, String yearTerm, String batch, Long courseId,
                                                    ProjectStatus status, Long teacherId, Instant from, Instant to) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (department != null && !department.isBlank()) {
                predicates.add(cb.equal(root.get("targetDepartment"), department.strip().toUpperCase(Locale.ROOT)));
            }
            if (yearTerm != null) {
                predicates.add(cb.or(
                        cb.equal(root.get("targetYearTerm"), yearTerm),
                        cb.and(cb.isNull(root.get("targetYearTerm")),
                                cb.equal(root.get("courseOffering").get("yearTerm"), yearTerm))));
            }
            if (batch != null && !batch.isBlank()) {
                predicates.add(cb.or(
                        cb.isNull(root.get("targetBatch")),
                        cb.equal(cb.lower(root.get("targetBatch")), batch.strip().toLowerCase(Locale.ROOT))));
            }
            if (courseId != null) {
                predicates.add(cb.equal(root.get("courseOffering").get("id"), courseId));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            if (teacherId != null) {
                predicates.add(cb.equal(root.get("assignedTeacher").get("id"), teacherId));
            }
            if (from != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.get("dueAt"), from));
            }
            if (to != null) {
                predicates.add(cb.lessThanOrEqualTo(root.get("dueAt"), to));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };
    }
}
