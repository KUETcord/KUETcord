package com.kuetcord.projecthub.repository;

import com.kuetcord.projecthub.dto.ProjectHistoryDto;
import com.kuetcord.projecthub.model.AcademicProjectHistory;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface AcademicProjectHistoryRepository extends JpaRepository<AcademicProjectHistory, Long> {

    /** Newest first with the actor's name joined in; served by {@code idx_project_history_project}. */
    @Query("""
            SELECT new com.kuetcord.projecthub.dto.ProjectHistoryDto(
                h.id, h.action, h.previousStatus, h.newStatus, h.previousDueAt, h.newDueAt, h.reason,
                u.id, u.displayName, h.changedAt)
            FROM AcademicProjectHistory h
            LEFT JOIN User u ON u.id = h.changedBy
            WHERE h.projectId = :projectId
            ORDER BY h.changedAt DESC, h.id DESC
            """)
    List<ProjectHistoryDto> findHistory(@Param("projectId") Long projectId);
}
