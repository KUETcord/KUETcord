package com.kuetcord.messaging.controller;

import com.kuetcord.auth.security.AuthenticatedUser;
import com.kuetcord.common.dto.ApiResponse;
import com.kuetcord.messaging.dto.PublicUserProfileDto;
import com.kuetcord.messaging.dto.UserSearchResultDto;
import com.kuetcord.messaging.service.UserDirectoryService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** People picker and public user profiles under {@code /api/v1/users}. */
@RestController
@RequestMapping("/api/v1/users")
@RequiredArgsConstructor
public class UserDirectoryController {

    private final UserDirectoryService userDirectoryService;

    @GetMapping("/search")
    public ResponseEntity<ApiResponse<List<UserSearchResultDto>>> search(
            @AuthenticationPrincipal AuthenticatedUser principal,
            @RequestParam(name = "q", required = false) String query,
            @RequestParam(required = false) Integer limit) {
        return ResponseEntity.ok(ApiResponse.ok(userDirectoryService.search(principal.id(), query, limit)));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ApiResponse<PublicUserProfileDto>> getProfileById(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.ok(userDirectoryService.getProfileById(id)));
    }

    @GetMapping("/by-username/{username}")
    public ResponseEntity<ApiResponse<PublicUserProfileDto>> getProfileByUsername(@PathVariable String username) {
        return ResponseEntity.ok(ApiResponse.ok(userDirectoryService.getProfileByUsername(username)));
    }
}
