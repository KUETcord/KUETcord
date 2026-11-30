package com.kuetcord.coursework.dto;

/** Shared link validation. Empty is allowed where a link is optional (or being cleared). */
public final class CourseworkLinks {

    /** Blank, or an http(s) URL without whitespace. {@code javascript:} and other schemes are refused. */
    public static final String OPTIONAL_HTTP_URL = "^$|^https?://[^\\s/$.?#][^\\s]*$";

    private CourseworkLinks() {
    }

    /** {@code null} stays null; blank becomes null; anything else is trimmed. */
    public static String normalize(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.strip();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
