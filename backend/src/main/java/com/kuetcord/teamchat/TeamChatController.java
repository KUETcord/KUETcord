package com.kuetcord.teamchat;

import com.kuetcord.auth.security.AuthenticatedUser;
import com.kuetcord.common.dto.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/** "Open team chat": 201 when this call created the conversation, 200 when it already existed. */
@RestController
@RequiredArgsConstructor
public class TeamChatController {

    private final TeamChatService teamChatService;

    @PostMapping("/api/v1/playgrounds/{id}/chat")
    public ResponseEntity<ApiResponse<TeamChatDto>> openPlaygroundChat(
            @PathVariable Long id, @AuthenticationPrincipal AuthenticatedUser principal) {
        return respond(teamChatService.openPlaygroundChat(id, principal.id()));
    }

    @PostMapping("/api/v1/study-circles/{id}/chat")
    public ResponseEntity<ApiResponse<TeamChatDto>> openCircleChat(
            @PathVariable Long id, @AuthenticationPrincipal AuthenticatedUser principal) {
        return respond(teamChatService.openCircleChat(id, principal.id()));
    }

    private static ResponseEntity<ApiResponse<TeamChatDto>> respond(TeamChatDto chat) {
        return ResponseEntity.status(chat.created() ? HttpStatus.CREATED : HttpStatus.OK)
                .body(ApiResponse.ok(chat.created() ? "Team chat created" : "Team chat", chat));
    }
}
