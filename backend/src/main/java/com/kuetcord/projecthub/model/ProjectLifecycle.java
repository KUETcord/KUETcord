package com.kuetcord.projecthub.model;

import com.kuetcord.common.exception.ConflictException;

import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

/**
 * Legal status transitions for an academic project, as one table instead of a class per state.
 * The rules match CT Hub's State Pattern: a proposal or a moved project can be approved, anything live can
 * be moved or cancelled, and a cancelled project is final.
 *
 * <pre>
 *   UNVERIFIED  --verify-->     VERIFIED
 *   RESCHEDULED --verify-->     VERIFIED
 *   UNVERIFIED | VERIFIED | RESCHEDULED --reschedule--> RESCHEDULED
 *   UNVERIFIED | VERIFIED | RESCHEDULED --cancel-->     CANCELLED
 * </pre>
 * An illegal move is a 409: the request conflicts with the project's current state.
 */
public final class ProjectLifecycle {

    private static final Map<ProjectAction, Set<ProjectStatus>> ALLOWED_FROM = Map.of(
            ProjectAction.VERIFIED, EnumSet.of(ProjectStatus.UNVERIFIED, ProjectStatus.RESCHEDULED),
            ProjectAction.RESCHEDULED, EnumSet.of(ProjectStatus.UNVERIFIED, ProjectStatus.VERIFIED, ProjectStatus.RESCHEDULED),
            ProjectAction.CANCELLED, EnumSet.of(ProjectStatus.UNVERIFIED, ProjectStatus.VERIFIED, ProjectStatus.RESCHEDULED),
            ProjectAction.LINKS_UPDATED, EnumSet.of(ProjectStatus.UNVERIFIED, ProjectStatus.VERIFIED, ProjectStatus.RESCHEDULED));

    private ProjectLifecycle() {
    }

    public static boolean allows(ProjectStatus from, ProjectAction action) {
        Set<ProjectStatus> allowed = ALLOWED_FROM.get(action);
        return allowed != null && allowed.contains(from);
    }

    /** @return the status after {@code action}; throws 409 if the move is not allowed from {@code from} */
    public static ProjectStatus next(ProjectStatus from, ProjectAction action) {
        if (!allows(from, action)) {
            throw new ConflictException(describe(from, action));
        }
        return switch (action) {
            case VERIFIED -> ProjectStatus.VERIFIED;
            case RESCHEDULED -> ProjectStatus.RESCHEDULED;
            case CANCELLED -> ProjectStatus.CANCELLED;
            case LINKS_UPDATED -> from;
            case PROPOSED -> throw new IllegalArgumentException("PROPOSED is not a transition");
        };
    }

    private static String describe(ProjectStatus from, ProjectAction action) {
        if (from == ProjectStatus.CANCELLED) {
            return "This project was cancelled; it cannot be " + verb(action);
        }
        return "A " + from.name() + " project cannot be " + verb(action);
    }

    private static String verb(ProjectAction action) {
        return switch (action) {
            case VERIFIED -> "approved again";
            case RESCHEDULED -> "rescheduled";
            case CANCELLED -> "cancelled";
            case LINKS_UPDATED -> "edited";
            case PROPOSED -> "proposed";
        };
    }
}
