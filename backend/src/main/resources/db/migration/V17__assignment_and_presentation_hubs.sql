-- V17: Assignment Hub and Presentation Hub on one coursework table (Member B, Phase 7)
-- Member B owns V2, V5, V8, V11, V14, V17. Member A owns V16, V19, V20, V21; Member C owns V18.
--
-- One table, two hubs: work_type = 'ASSIGNMENT' powers /assignments, 'PRESENTATION' powers /presentations.
-- Cross-department rule (aligned with Member A's V19 and Member C's V18): an item targets the student batch
-- that does the work (target_department + target_year_term), which may differ from the department that offers
-- the course, e.g. CSE 1-1 students submitting an EEE 1107 assignment. Queries filter by the target, never by
-- the course.

CREATE TABLE coursework_items (
    id                   BIGSERIAL PRIMARY KEY,
    work_type            VARCHAR(20)  NOT NULL,
    course_offering_id   BIGINT       NOT NULL REFERENCES course_offerings (id) ON DELETE CASCADE,
    title                VARCHAR(150) NOT NULL,
    description          TEXT,
    due_at               TIMESTAMP WITH TIME ZONE NOT NULL,
    location_or_room     VARCHAR(100),
    submission_link      VARCHAR(500),
    submitted_list_link  VARCHAR(500),
    target_department    VARCHAR(16)  NOT NULL,
    target_year_term     VARCHAR(10),
    target_batch         VARCHAR(20),
    status               VARCHAR(30)  NOT NULL DEFAULT 'UNVERIFIED',
    submitted_by         BIGINT       NOT NULL REFERENCES users (id),
    verified_by          BIGINT       REFERENCES users (id) ON DELETE SET NULL,
    assigned_teacher_id  BIGINT       REFERENCES users (id) ON DELETE SET NULL,
    version              BIGINT       NOT NULL DEFAULT 0,
    created_at           TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_coursework_type CHECK (work_type IN ('ASSIGNMENT', 'PRESENTATION')),
    CONSTRAINT chk_coursework_status CHECK (status IN ('UNVERIFIED', 'VERIFIED', 'RESCHEDULED', 'CANCELLED')),
    CONSTRAINT chk_coursework_year_term
        CHECK (target_year_term IS NULL OR target_year_term IN ('1-1','1-2','2-1','2-2','3-1','3-2','4-1','4-2')),
    CONSTRAINT chk_coursework_submission_link
        CHECK (submission_link IS NULL OR submission_link ~* '^https?://'),
    CONSTRAINT chk_coursework_submitted_list_link
        CHECK (submitted_list_link IS NULL OR submitted_list_link ~* '^https?://'),
    CONSTRAINT chk_coursework_target_department CHECK (target_department = UPPER(target_department))
);

-- Hub and calendar: one batch's items of one type, in due order.
CREATE INDEX idx_coursework_type_target_due ON coursework_items (work_type, target_department, target_year_term, due_at);
-- Per-course listing (plan: idx_coursework_type_course_due).
CREATE INDEX idx_coursework_type_course_due ON coursework_items (work_type, course_offering_id, due_at);
-- "Pending my approval" for assigned teachers.
CREATE INDEX idx_coursework_teacher ON coursework_items (assigned_teacher_id, status)
    WHERE assigned_teacher_id IS NOT NULL;

-- Audit trail of every lifecycle change (who, when, why, old and new due date).
CREATE TABLE coursework_history (
    id                BIGSERIAL PRIMARY KEY,
    coursework_id     BIGINT      NOT NULL REFERENCES coursework_items (id) ON DELETE CASCADE,
    action            VARCHAR(30) NOT NULL,
    previous_status   VARCHAR(30),
    new_status        VARCHAR(30) NOT NULL,
    previous_due_at   TIMESTAMP WITH TIME ZONE,
    new_due_at        TIMESTAMP WITH TIME ZONE,
    reason            TEXT,
    changed_by        BIGINT      NOT NULL REFERENCES users (id),
    changed_at        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_coursework_history_action
        CHECK (action IN ('PROPOSED', 'VERIFIED', 'RESCHEDULED', 'CANCELLED', 'LINKS_UPDATED'))
);

CREATE INDEX idx_coursework_history_item ON coursework_history (coursework_id, changed_at DESC, id DESC);
