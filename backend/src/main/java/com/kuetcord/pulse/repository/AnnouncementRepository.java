package com.kuetcord.pulse.repository;

import com.kuetcord.pulse.model.Announcement;
import com.kuetcord.pulse.model.AnnouncementCategory;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public interface AnnouncementRepository extends JpaRepository<Announcement, Long>, JpaSpecificationExecutor<Announcement> {

    /**
     * Feed filters. A category filter alone is served by {@code idx_announcements_cat_date}; the unfiltered
     * feed by {@code idx_announcements_published}; a batch scope by {@code idx_announcements_scope}.
     *
     * <p>Scope ("My Batch"): a notice is shown when each of its targets is either unset (campus-wide) or
     * equal to the reader's, so a CSE 3-1 student sees CSE 3-1 notices, CSE-wide notices and campus-wide
     * notices, but not EEE or CSE 2-2 ones.
     */
    static Specification<Announcement> matching(AnnouncementCategory category, String organization,
                                                String department, String yearTerm, String batch) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (category != null) {
                predicates.add(cb.equal(root.get("category"), category));
            }
            if (organization != null && !organization.isBlank()) {
                predicates.add(cb.equal(cb.lower(root.get("organization")),
                        organization.strip().toLowerCase(Locale.ROOT)));
            }
            if (department != null && !department.isBlank()) {
                predicates.add(cb.or(
                        cb.isNull(root.get("targetDepartment")),
                        cb.equal(root.get("targetDepartment"), department.strip().toUpperCase(Locale.ROOT))));
            }
            if (yearTerm != null) {
                predicates.add(cb.or(
                        cb.isNull(root.get("targetYearTerm")),
                        cb.equal(root.get("targetYearTerm"), yearTerm)));
            }
            if (batch != null && !batch.isBlank()) {
                predicates.add(cb.or(
                        cb.isNull(root.get("targetBatch")),
                        cb.equal(cb.lower(root.get("targetBatch")), batch.strip().toLowerCase(Locale.ROOT))));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };
    }
}
