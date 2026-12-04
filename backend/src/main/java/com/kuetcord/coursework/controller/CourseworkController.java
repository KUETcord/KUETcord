package com.kuetcord.coursework.controller;

import com.kuetcord.auth.security.AuthenticatedUser;
import com.kuetcord.common.dto.ApiResponse;
import com.kuetcord.coursework.dto.CourseworkDetailDto;
import com.kuetcord.coursework.dto.CourseworkLifecycleRequests;
import com.kuetcord.coursework.dto.CourseworkSummaryDto;
import com.kuetcord.coursework.dto.CreateCourseworkRequest;
import com.kuetcord.coursework.model.CourseworkStatus;
import com.kuetcord.coursework.model.CourseworkType;
import com.kuetcord.coursework.service.CourseworkService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.Set;

/**
 * Assignment Hub ({@code type=ASSIGNMENT}) and Presentation Hub ({@code type=PRESENTATION}).
 * Lists filter by the item's target batch: {@code ?department=CSE&yearTerm=1-1} also returns EEE 1107 work.
 */
@RestController
@RequestMapping("/api/v1/coursework")
@RequiredArgsConstructor
public class CourseworkController {

    private final CourseworkService courseworkService;

    @GetMapping
    public ResponseEntity<ApiResponse<List<CourseworkSummaryDto>>> list(
            @RequestParam(required = false) CourseworkType type,
            @RequestParam(required = false) String department,
            @RequestParam(required = false) String yearTerm,
            @RequestParam(required = false) String batch,
            @RequestParam(required = false) Long courseId,
            @RequestParam(required = false) CourseworkStatus status,
            @RequestParam(required = false) Long teacherId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to) {
        return ResponseEntity.ok(ApiResponse.ok(courseworkService.list(
                type == null ? Set.of() : Set.of(type), department, yearTerm, batch, courseId, status, teacherId, from, to)));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ApiResponse<CourseworkDetailDto>> detail(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.ok(courseworkService.detail(id)));
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('CR','TEACHER','MODERATOR','ADMIN')")
    public ResponseEntity<ApiResponse<CourseworkSummaryDto>> propose(
            @AuthenticationPrincipal AuthenticatedUser principal,
            @Valid @RequestBody CreateCourseworkRequest request) {
        CourseworkSummaryDto created = courseworkService.propose(principal.id(), request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.ok(created.workType().label() + " proposed for teacher approval", created));
    }

    @PostMapping("/{id}/verify")
    @PreAuthorize("hasAnyRole('TEACHER','MODERATOR','ADMIN')")
    public ResponseEntity<ApiResponse<CourseworkSummaryDto>> verify(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser principal,
            @Valid @RequestBody CourseworkLifecycleRequests.Verify request) {
        return ResponseEntity.ok(ApiResponse.ok("Approved", courseworkService.verify(id, principal.id(), request)));
    }

    @PostMapping("/{id}/reschedule")
    @PreAuthorize("hasAnyRole('CR','TEACHER','MODERATOR','ADMIN')")
    public ResponseEntity<ApiResponse<CourseworkSummaryDto>> reschedule(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser principal,
            @Valid @RequestBody CourseworkLifecycleRequests.Reschedule request) {
        return ResponseEntity.ok(ApiResponse.ok("Rescheduled", courseworkService.reschedule(id, principal.id(), request)));
    }

    @PostMapping("/{id}/cancel")
    @PreAuthorize("hasAnyRole('CR','TEACHER','MODERATOR','ADMIN')")
    public ResponseEntity<ApiResponse<CourseworkSummaryDto>> cancel(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser principal,
            @Valid @RequestBody CourseworkLifecycleRequests.Cancel request) {
        return ResponseEntity.ok(ApiResponse.ok("Cancelled", courseworkService.cancel(id, principal.id(), request)));
    }

    @PatchMapping("/{id}/links")
    @PreAuthorize("hasAnyRole('CR','TEACHER','MODERATOR','ADMIN')")
    public ResponseEntity<ApiResponse<CourseworkSummaryDto>> updateLinks(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser principal,
            @Valid @RequestBody CourseworkLifecycleRequests.UpdateLinks request) {
        return ResponseEntity.ok(ApiResponse.ok("Links updated", courseworkService.updateLinks(id, principal.id(), request)));
    }
}
