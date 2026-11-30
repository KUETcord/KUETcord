package com.kuetcord.coursework.model;

import com.kuetcord.common.exception.ConflictException;

import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

/**
 * Legal status transitions for assignments and presentations, as one table (same rules as CT Hub's State
 * Pattern and the Project Hub): a proposal or a moved item can be approved, anything live can be moved,
 * cancelled or have its links edited, and a cancelled item is final.
 * <pre>
 *   UNVERIFIED | RESCHEDULED                --verify-->     VERIFIED
 *   UNVERIFIED | VERIFIED | RESCHEDULED     --reschedule--> RESCHEDULED
 *   UNVERIFIED | VERIFIED | RESCHEDULED     --cancel-->     CANCELLED
 *   UNVERIFIED | VERIFIED | RESCHEDULED     --links-->      (unchanged)
 * </pre>
 * An illegal move is a 409: the request conflicts with the item's current state.
 */
public final class CourseworkLifecycle {

    private static final Set<CourseworkStatus> LIVE =
            EnumSet.of(CourseworkStatus.UNVERIFIED, CourseworkStatus.VERIFIED, CourseworkStatus.RESCHEDULED);

    private static final Map<CourseworkAction, Set<CourseworkStatus>> ALLOWED_FROM = new EnumMap<>(Map.of(
            CourseworkAction.VERIFIED, EnumSet.of(CourseworkStatus.UNVERIFIED, CourseworkStatus.RESCHEDULED),
            CourseworkAction.RESCHEDULED, LIVE,
            CourseworkAction.CANCELLED, LIVE,
            CourseworkAction.LINKS_UPDATED, LIVE));

    private CourseworkLifecycle() {
    }

    public static boolean allows(CourseworkStatus from, CourseworkAction action) {
        Set<CourseworkStatus> allowed = ALLOWED_FROM.get(action);
        return allowed != null && allowed.contains(from);
    }

    /** @return the status after {@code action}; throws 409 if the move is not allowed from {@code from} */
    public static CourseworkStatus next(CourseworkStatus from, CourseworkAction action, CourseworkType type) {
        if (!allows(from, action)) {
            String noun = type.label().toLowerCase();
            throw new ConflictException(from == CourseworkStatus.CANCELLED
                    ? "This " + noun + " was cancelled; it cannot be " + verb(action)
                    : "A " + from.name() + " " + noun + " cannot be " + verb(action));
        }
        return switch (action) {
            case VERIFIED -> CourseworkStatus.VERIFIED;
            case RESCHEDULED -> CourseworkStatus.RESCHEDULED;
            case CANCELLED -> CourseworkStatus.CANCELLED;
            case LINKS_UPDATED -> from;
            case PROPOSED -> throw new IllegalArgumentException("PROPOSED is not a transition");
        };
    }

    private static String verb(CourseworkAction action) {
        return switch (action) {
            case VERIFIED -> "approved again";
            case RESCHEDULED -> "rescheduled";
            case CANCELLED -> "cancelled";
            case LINKS_UPDATED -> "edited";
            case PROPOSED -> "proposed";
        };
    }
}
