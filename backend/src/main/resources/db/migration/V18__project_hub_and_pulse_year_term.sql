-- V18: Academic Project Hub and Campus Pulse Year-Term / CR notices (Member C, Phase 7)
-- Member C owns V3, V6, V9, V12, V15, V18. Member A owns V16, V19, V20, V21; Member B owns V17.
--
-- Cross-department rule (aligned with Member A's V19): a project targets the student batch that takes it
-- (target_department + target_year_term), which may differ from the offering department of its course,
-- e.g. CSE 1-1 students doing an EEE 1108 lab project. Queries filter by the target, never by the course.

-- 1. Academic Project Hub: sessional / course projects with a CT-Hub-style approval lifecycle.
CREATE TABLE academic_projects (
    id                   BIGSERIAL PRIMARY KEY,
    course_offering_id   BIGINT       NOT NULL REFERENCES course_offerings (id) ON DELETE CASCADE,
    title                VARCHAR(150) NOT NULL,
    description          TEXT,
    due_at               TIMESTAMP WITH TIME ZONE NOT NULL,
    demo_room            VARCHAR(100),
    team_size_min        INT          NOT NULL DEFAULT 1,
    team_size_max        INT          NOT NULL DEFAULT 4,
    submission_link      VARCHAR(500),
    submitted_list_link  VARCHAR(500),
    target_department    VARCHAR(16)  NOT NULL,
    target_year_term     VARCHAR(10),
    target_batch         VARCHAR(20),
    status               VARCHAR(30)  NOT NULL DEFAULT 'UNVERIFIED',
    submitted_by         BIGINT       NOT NULL REFERENCES users (id),
    verified_by          BIGINT       REFERENCES users (id) ON DELETE SET NULL,
    assigned_teacher_id  BIGINT       REFERENCES users (id) ON DELETE SET NULL,
    linked_playground_id BIGINT       REFERENCES playgrounds (id) ON DELETE SET NULL,
    version              BIGINT       NOT NULL DEFAULT 0,
    created_at           TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_project_status CHECK (status IN ('UNVERIFIED', 'VERIFIED', 'RESCHEDULED', 'CANCELLED')),
    CONSTRAINT chk_project_team_size CHECK (team_size_min >= 1 AND team_size_max >= team_size_min),
    CONSTRAINT chk_project_year_term
        CHECK (target_year_term IS NULL OR target_year_term IN ('1-1','1-2','2-1','2-2','3-1','3-2','4-1','4-2')),
    CONSTRAINT chk_project_submission_link
        CHECK (submission_link IS NULL OR submission_link ~* '^https?://'),
    CONSTRAINT chk_project_submitted_list_link
        CHECK (submitted_list_link IS NULL OR submitted_list_link ~* '^https?://'),
    CONSTRAINT chk_project_target_department CHECK (target_department = UPPER(target_department))
);

-- Hub and calendar filter: a batch's projects in due order.
CREATE INDEX idx_projects_target_due ON academic_projects (target_department, target_year_term, due_at);
-- "Pending my approval" for assigned teachers.
CREATE INDEX idx_projects_teacher_status ON academic_projects (assigned_teacher_id, status)
    WHERE assigned_teacher_id IS NOT NULL;
CREATE INDEX idx_projects_course ON academic_projects (course_offering_id);
CREATE INDEX idx_projects_playground ON academic_projects (linked_playground_id)
    WHERE linked_playground_id IS NOT NULL;

-- 2. Audit trail of every lifecycle change (who, when, why, old and new due date).
CREATE TABLE academic_project_history (
    id                BIGSERIAL PRIMARY KEY,
    project_id        BIGINT      NOT NULL REFERENCES academic_projects (id) ON DELETE CASCADE,
    action            VARCHAR(30) NOT NULL,
    previous_status   VARCHAR(30),
    new_status        VARCHAR(30) NOT NULL,
    previous_due_at   TIMESTAMP WITH TIME ZONE,
    new_due_at        TIMESTAMP WITH TIME ZONE,
    reason            TEXT,
    changed_by        BIGINT      NOT NULL REFERENCES users (id),
    changed_at        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_project_history_action
        CHECK (action IN ('PROPOSED', 'VERIFIED', 'RESCHEDULED', 'CANCELLED', 'LINKS_UPDATED'))
);

CREATE INDEX idx_project_history_project ON academic_project_history (project_id, changed_at DESC, id DESC);

-- 3. Campus Pulse: Year-Term / Department / Batch targeting and CR batch notices.
--    NULL target = everyone (all departments / all Year-Terms / all batches).
ALTER TABLE announcements
    ADD COLUMN target_year_term  VARCHAR(10),
    ADD COLUMN target_department VARCHAR(50),
    ADD COLUMN target_batch      VARCHAR(20),
    ADD COLUMN author_role       VARCHAR(30) NOT NULL DEFAULT 'STAFF';

ALTER TABLE announcements
    ADD CONSTRAINT chk_announcement_year_term
        CHECK (target_year_term IS NULL OR target_year_term IN ('1-1','1-2','2-1','2-2','3-1','3-2','4-1','4-2')),
    ADD CONSTRAINT chk_announcement_author_role CHECK (author_role IN ('STAFF', 'CR')),
    -- A CR notice is always batch-scoped: it names both a department and a Year-Term.
    ADD CONSTRAINT chk_announcement_cr_scope
        CHECK (author_role <> 'CR' OR (target_department IS NOT NULL AND target_year_term IS NOT NULL));

CREATE INDEX idx_announcements_scope ON announcements (target_department, target_year_term, published_at DESC);
