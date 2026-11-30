package com.kuetcord.common.academic;

import com.kuetcord.auth.model.RoleName;
import com.kuetcord.auth.model.User;
import com.kuetcord.common.exception.ForbiddenException;

import java.util.Locale;

/**
 * Who is acting on an academic hub entry, reduced to what the rules need: staff (teacher, moderator,
 * admin), a CR acting only as a CR, and the department they belong to.
 *
 * <p>CR own-department rule (Phase 7, aligned with Member A's V19): a CR may pick a course from any
 * department, but may only create or change entries <em>targeted</em> at their own department. Teachers,
 * moderators and admins may target any department.
 */
public record AcademicActor(Long id, String displayName, String department, boolean teacher, boolean elevated,
                            boolean cr) {

    public static AcademicActor of(User user) {
        boolean teacher = has(user, RoleName.ROLE_TEACHER);
        boolean elevated = has(user, RoleName.ROLE_ADMIN) || has(user, RoleName.ROLE_MODERATOR);
        boolean cr = has(user, RoleName.ROLE_CR);
        String department = user.getDepartment() == null || user.getDepartment().isBlank()
                ? null : user.getDepartment().strip().toUpperCase(Locale.ROOT);
        return new AcademicActor(user.getId(), user.getDisplayName(), department, teacher, elevated, cr);
    }

    /** A CR with no staff role: the one actor bound to their own department. */
    public boolean crOnly() {
        return cr && !teacher && !elevated;
    }

    public boolean staff() {
        return teacher || elevated;
    }

    /** 403 unless this actor may target {@code targetDepartment} (CRs: their own department only). */
    public void requireMayTarget(String targetDepartment, String what) {
        if (!crOnly()) {
            return;
        }
        if (department == null) {
            throw new ForbiddenException("Set your department in your account before posting " + what + " as a CR");
        }
        if (targetDepartment == null || !department.equalsIgnoreCase(targetDepartment.strip())) {
            throw new ForbiddenException("CRs can only post " + what + " for their own department (" + department + ")");
        }
    }

    private static boolean has(User user, RoleName role) {
        return user.getRoles().stream().anyMatch(r -> r.getName() == role);
    }
}
