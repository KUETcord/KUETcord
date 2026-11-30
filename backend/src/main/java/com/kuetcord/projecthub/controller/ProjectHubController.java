package com.kuetcord.projecthub.controller;

import com.kuetcord.auth.security.AuthenticatedUser;
import com.kuetcord.common.dto.ApiResponse;
import com.kuetcord.projecthub.dto.CreateProjectRequest;
import com.kuetcord.projecthub.dto.ProjectDetailDto;
import com.kuetcord.projecthub.dto.ProjectLifecycleRequests;
import com.kuetcord.projecthub.dto.ProjectSummaryDto;
import com.kuetcord.projecthub.model.ProjectStatus;
import com.kuetcord.projecthub.service.ProjectHubService;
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

/** Academic Project Hub: {@code /api/v1/course-projects}. Writes are for CRs and staff; reads for everyone. */
@RestController
@RequestMapping("/api/v1/course-projects")
@RequiredArgsConstructor
public class ProjectHubController {

    private final ProjectHubService projectHubService;

    /** Filters by the project's target batch: {@code ?department=CSE&yearTerm=1-1} also returns EEE 1108 projects. */
    @GetMapping
    public ResponseEntity<ApiResponse<List<ProjectSummaryDto>>> list(
            @RequestParam(required = false) String department,
            @RequestParam(required = false) String yearTerm,
            @RequestParam(required = false) String batch,
            @RequestParam(required = false) Long courseId,
            @RequestParam(required = false) ProjectStatus status,
            @RequestParam(required = false) Long teacherId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to) {
        return ResponseEntity.ok(ApiResponse.ok(
                projectHubService.list(department, yearTerm, batch, courseId, status, teacherId, from, to)));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ApiResponse<ProjectDetailDto>> detail(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.ok(projectHubService.detail(id)));
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('CR','TEACHER','MODERATOR','ADMIN')")
    public ResponseEntity<ApiResponse<ProjectSummaryDto>> propose(
            @AuthenticationPrincipal AuthenticatedUser principal,
            @Valid @RequestBody CreateProjectRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.ok("Project proposed for teacher approval", projectHubService.propose(principal.id(), request)));
    }

    @PostMapping("/{id}/verify")
    @PreAuthorize("hasAnyRole('TEACHER','MODERATOR','ADMIN')")
    public ResponseEntity<ApiResponse<ProjectSummaryDto>> verify(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser principal,
            @Valid @RequestBody ProjectLifecycleRequests.Verify request) {
        return ResponseEntity.ok(ApiResponse.ok("Project approved", projectHubService.verify(id, principal.id(), request)));
    }

    @PostMapping("/{id}/reschedule")
    @PreAuthorize("hasAnyRole('CR','TEACHER','MODERATOR','ADMIN')")
    public ResponseEntity<ApiResponse<ProjectSummaryDto>> reschedule(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser principal,
            @Valid @RequestBody ProjectLifecycleRequests.Reschedule request) {
        return ResponseEntity.ok(ApiResponse.ok("Project rescheduled", projectHubService.reschedule(id, principal.id(), request)));
    }

    @PostMapping("/{id}/cancel")
    @PreAuthorize("hasAnyRole('CR','TEACHER','MODERATOR','ADMIN')")
    public ResponseEntity<ApiResponse<ProjectSummaryDto>> cancel(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser principal,
            @Valid @RequestBody ProjectLifecycleRequests.Cancel request) {
        return ResponseEntity.ok(ApiResponse.ok("Project cancelled", projectHubService.cancel(id, principal.id(), request)));
    }

    @PatchMapping("/{id}/links")
    @PreAuthorize("hasAnyRole('CR','TEACHER','MODERATOR','ADMIN')")
    public ResponseEntity<ApiResponse<ProjectSummaryDto>> updateLinks(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser principal,
            @Valid @RequestBody ProjectLifecycleRequests.UpdateLinks request) {
        return ResponseEntity.ok(ApiResponse.ok("Project links updated", projectHubService.updateLinks(id, principal.id(), request)));
    }
}
