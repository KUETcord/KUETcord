package com.kuetcord.coursework.repository;

import com.kuetcord.coursework.dto.CourseworkHistoryDto;
import com.kuetcord.coursework.model.CourseworkHistory;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface CourseworkHistoryRepository extends JpaRepository<CourseworkHistory, Long> {

    /** Newest first with the actor's name joined in; served by {@code idx_coursework_history_item}. */
    @Query("""
            SELECT new com.kuetcord.coursework.dto.CourseworkHistoryDto(
                h.id, h.action, h.previousStatus, h.newStatus, h.previousDueAt, h.newDueAt, h.reason,
                u.id, u.displayName, h.changedAt)
            FROM CourseworkHistory h
            LEFT JOIN User u ON u.id = h.changedBy
            WHERE h.courseworkId = :courseworkId
            ORDER BY h.changedAt DESC, h.id DESC
            """)
    List<CourseworkHistoryDto> findHistory(@Param("courseworkId") Long courseworkId);
}
