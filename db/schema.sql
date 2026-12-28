-- PSSMS PostgreSQL Schema
-- Migrated from Google Sheets structure
-- Generated: 2026-05-18

-- ============================================================
-- EXTENSIONS
-- ============================================================
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- CORE TABLES
-- ============================================================

CREATE TABLE IF NOT EXISTS system_settings (
  key         TEXT NOT NULL,
  subkey      TEXT NOT NULL DEFAULT '',
  value1      TEXT,
  value2      TEXT,
  PRIMARY KEY (key, subkey)
);

CREATE TABLE IF NOT EXISTS users (
  username    TEXT PRIMARY KEY,
  password    TEXT NOT NULL,
  full_name   TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('Admin','ADMIN','Teacher','TEACHER','Student','STUDENT','Executive','EXECUTIVE')),
  department  TEXT,
  email       TEXT,
  year        TEXT,
  status      TEXT DEFAULT 'ปกติ',
  student_no  INTEGER CONSTRAINT users_student_no_positive CHECK (student_no > 0),
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_student_no_unique
  ON users (BTRIM(year), (regexp_replace(lower(department), '[^a-zA-Z0-9ก-๙]', '', 'g')), student_no)
  WHERE UPPER(role)='STUDENT' AND student_no IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_history (
  id          SERIAL PRIMARY KEY,
  username    TEXT NOT NULL,
  action      TEXT,
  changed_by  TEXT,
  old_data    JSONB,
  new_data    JSONB,
  timestamp   TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- TIMETABLE
-- ============================================================

CREATE TABLE IF NOT EXISTS timetable (
  id          SERIAL PRIMARY KEY,
  subject_code TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  level       TEXT NOT NULL,
  room        TEXT NOT NULL,
  location    TEXT,
  teacher_id  TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  day         TEXT NOT NULL,
  period      TEXT NOT NULL,
  term        TEXT NOT NULL,
  year        TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_timetable_teacher ON timetable(teacher_id, term, year);
CREATE INDEX IF NOT EXISTS idx_timetable_day ON timetable(day, term, year);

-- ============================================================
-- ATTENDANCE
-- ============================================================

CREATE TABLE IF NOT EXISTS attendance (
  id          SERIAL PRIMARY KEY,
  timestamp   TIMESTAMPTZ DEFAULT NOW(),
  date        DATE NOT NULL,
  term        TEXT NOT NULL,
  year        TEXT NOT NULL,
  subject_code TEXT,
  subject_name TEXT,
  class       TEXT,
  period      TEXT,
  student_id  TEXT NOT NULL,
  student_name TEXT,
  status      TEXT NOT NULL,
  teacher_id  TEXT,
  session_id  TEXT
);

CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date, term, year);
CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance(student_id, term, year);
CREATE INDEX IF NOT EXISTS idx_attendance_teacher ON attendance(teacher_id, term, year);
CREATE INDEX IF NOT EXISTS idx_attendance_session ON attendance(session_id);

CREATE TABLE IF NOT EXISTS academic_records (
  id          SERIAL PRIMARY KEY,
  timestamp   TIMESTAMPTZ DEFAULT NOW(),
  date        DATE NOT NULL,
  term        TEXT NOT NULL,
  year        TEXT NOT NULL,
  subject_code TEXT,
  subject_name TEXT,
  class       TEXT,
  period      TEXT,
  topic       TEXT,
  present     INTEGER DEFAULT 0,
  absent      INTEGER DEFAULT 0,
  leave       INTEGER DEFAULT 0,
  teacher_id  TEXT,
  signature   TEXT,
  session_id  TEXT
);

CREATE INDEX IF NOT EXISTS idx_academic_teacher ON academic_records(teacher_id, term, year);

CREATE TABLE IF NOT EXISTS morning_activity (
  id          SERIAL PRIMARY KEY,
  timestamp   TIMESTAMPTZ DEFAULT NOW(),
  date        DATE NOT NULL,
  term        TEXT NOT NULL,
  year        TEXT NOT NULL,
  class       TEXT,
  student_id  TEXT NOT NULL,
  student_name TEXT,
  area_status TEXT,
  duty_status TEXT,
  flag_status TEXT,
  teacher_id  TEXT,
  session_id  TEXT
);

-- ============================================================
-- DETAILED LESSON RECORDS
-- ============================================================

CREATE TABLE IF NOT EXISTS detailed_lesson_records (
  id              SERIAL PRIMARY KEY,
  timestamp       TIMESTAMPTZ DEFAULT NOW(),
  date            DATE,
  term            TEXT,
  year            TEXT,
  subject_code    TEXT,
  subject_name    TEXT,
  class           TEXT,
  period          TEXT,
  topic           TEXT,
  outcomes        TEXT,
  problems        TEXT,
  solutions       TEXT,
  dpa_indicators  JSONB,
  skills_3r8c     JSONB,
  student_results TEXT,
  work_file_url   TEXT,
  atmosphere_url  TEXT,
  teacher_id      TEXT,
  session_id      TEXT
);

CREATE INDEX IF NOT EXISTS idx_dlr_teacher ON detailed_lesson_records(teacher_id, term, year);

-- ============================================================
-- SCORES (ปพ.5)
-- ============================================================

CREATE TABLE IF NOT EXISTS subject_config (
  subject_id    TEXT NOT NULL,
  subject_code  TEXT NOT NULL,
  class_name    TEXT NOT NULL,
  term          TEXT NOT NULL,
  year          TEXT NOT NULL,
  score_ratio   TEXT,
  indicators_json JSONB,
  exam_indicators_json JSONB,
  teacher_id    TEXT,
  PRIMARY KEY (subject_code, class_name, term, year)
);

CREATE TABLE IF NOT EXISTS score_database (
  uid           TEXT NOT NULL,
  student_id    TEXT NOT NULL,
  subject_code  TEXT NOT NULL,
  indicator_id  TEXT NOT NULL,
  -- TEXT ไม่ใช่ NUMERIC — ปพ.5 รับ 'ร', 'มส', '-' ไม่ได้มีแต่ตัวเลข
  score         TEXT,
  term          TEXT NOT NULL,
  year          TEXT NOT NULL,
  PRIMARY KEY (student_id, subject_code, indicator_id, term, year)
);

CREATE INDEX IF NOT EXISTS idx_score_subject ON score_database(subject_code, term, year);

CREATE TABLE IF NOT EXISTS qualitative_assess (
  student_id      TEXT NOT NULL,
  subject_code    TEXT NOT NULL,
  term            TEXT NOT NULL,
  year            TEXT NOT NULL,
  reading_writing TEXT,
  char_json       JSONB,
  comp_json       JSONB,
  -- คุณลักษณะอันพึงประสงค์ 4 ข้อ และอ่านคิดวิเคราะห์ 4 ข้อ — หน้า ปพ.5 อ่านจากคอลัมน์พวกนี้
  char1           TEXT DEFAULT '',
  char2           TEXT DEFAULT '',
  char3           TEXT DEFAULT '',
  char4           TEXT DEFAULT '',
  char_total      INTEGER DEFAULT 0,
  char_grade      INTEGER DEFAULT 0,
  read1           TEXT DEFAULT '',
  read2           TEXT DEFAULT '',
  read3           TEXT DEFAULT '',
  read4           TEXT DEFAULT '',
  read_total      INTEGER DEFAULT 0,
  read_grade      INTEGER DEFAULT 0,
  comp            INTEGER DEFAULT 3,
  PRIMARY KEY (student_id, subject_code, term, year)
);

CREATE TABLE IF NOT EXISTS grade_summary (
  student_id          TEXT NOT NULL,
  subject_code        TEXT NOT NULL,
  total_score         NUMERIC,
  grade               TEXT,
  remedial_status     TEXT,
  attendance_percent  NUMERIC,
  term                TEXT NOT NULL,
  year                TEXT NOT NULL,
  -- 'auto' = ระบบเติม มส. ให้จากเวลาเรียน <80% (functions/autoMs.js) ถอนคืนเองได้
  -- 'final' = ครูกด "สรุปเกรดส่งรายงาน" (functions/finalGrades.js) — autosave ของ ปพ.5 ห้ามลบ
  -- NULL   = ครูเป็นคนเขียน — ระบบห้ามแตะทั้งเขียนทับและลบ
  ms_source           TEXT,
  PRIMARY KEY (student_id, subject_code, term, year)
);

-- ระบบเงินออม — ตารางนี้เคยหายไปจาก schema.sql ทั้งตาราง โรงเรียนใหม่จึงเปิดเมนูนี้ไม่ได้
CREATE TABLE IF NOT EXISTS savings_transactions (
  id            SERIAL PRIMARY KEY,
  student_id    TEXT NOT NULL,
  student_name  TEXT NOT NULL,
  class         TEXT NOT NULL DEFAULT '',
  type          TEXT NOT NULL CHECK (type IN ('deposit','withdraw')),
  amount        NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  recorded_by   TEXT NOT NULL,
  note          TEXT DEFAULT '',
  date          DATE NOT NULL,
  term          TEXT NOT NULL,
  year          TEXT NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_savings_student    ON savings_transactions(student_id);
CREATE INDEX IF NOT EXISTS idx_savings_class_term ON savings_transactions(class, term, year);
CREATE INDEX IF NOT EXISTS idx_savings_date       ON savings_transactions(date);

CREATE TABLE IF NOT EXISTS score_history (
  id            SERIAL PRIMARY KEY,
  timestamp     TIMESTAMPTZ DEFAULT NOW(),
  teacher_id    TEXT,
  student_id    TEXT,
  subject_code  TEXT,
  indicator_id  TEXT,
  old_score     TEXT,
  new_score     TEXT,
  term          TEXT,
  year          TEXT
);

CREATE TABLE IF NOT EXISTS print_config (
  term          TEXT NOT NULL,
  year          TEXT NOT NULL,
  sys_data      JSONB,
  homeroom_data JSONB,
  PRIMARY KEY (term, year)
);

-- ============================================================
-- CURRICULUM
-- ============================================================

CREATE TABLE IF NOT EXISTS curriculum (
  id            SERIAL PRIMARY KEY,
  subject_code  TEXT,
  subject_type  TEXT,
  standard_code TEXT,
  description   TEXT,
  eval_type     TEXT
);

CREATE INDEX IF NOT EXISTS idx_curriculum_code ON curriculum(subject_code);
-- ⚠️ ON CONFLICT (subject_code, standard_code) ใน scores.js / missing.js พึ่งตัวนี้
-- ขาดเมื่อไหร่ = โรงเรียนใหม่บันทึกโครงสร้างวิชาไม่ได้เลย (ดู migration 2026-09-08)
CREATE UNIQUE INDEX IF NOT EXISTS curriculum_subject_standard_unique
  ON curriculum (subject_code, standard_code);

-- ============================================================
-- BUDGET
-- ============================================================

CREATE TABLE IF NOT EXISTS budgets (
  project_id    TEXT PRIMARY KEY,
  project_name  TEXT NOT NULL,
  budget_amount NUMERIC DEFAULT 0,
  used_amount   NUMERIC DEFAULT 0,
  balance       NUMERIC GENERATED ALWAYS AS (budget_amount - used_amount) STORED,
  status        TEXT DEFAULT 'active',
  year          TEXT NOT NULL,
  created_by    TEXT DEFAULT ''
);

-- ============================================================
-- LEAVE & SUBSTITUTES
-- ============================================================

CREATE TABLE IF NOT EXISTS leave_records (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  teacher_id    TEXT NOT NULL,
  staff_name    TEXT,
  type          TEXT NOT NULL,
  start_date    DATE NOT NULL,
  end_date      DATE NOT NULL,
  days          NUMERIC DEFAULT 1,
  reason        TEXT,
  status        TEXT DEFAULT 'รอพิจารณา',
  year          TEXT,
  request_date  TIMESTAMPTZ DEFAULT NOW(),
  admin_comment TEXT,
  reviewed_by   TEXT
);

CREATE INDEX IF NOT EXISTS idx_leave_teacher ON leave_records(teacher_id, year);
CREATE INDEX IF NOT EXISTS idx_leave_status ON leave_records(status);

CREATE TABLE IF NOT EXISTS substitute_assignments (
  id                    TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  -- ON DELETE SET NULL: ลบใบลาที่มีคาบสอนแทนผูกอยู่เคยพังทั้งคำสั่ง
  -- (ตรงกับ db/migrations/2026-08-17-substitute-leave-fk.sql)
  leave_id              TEXT REFERENCES leave_records(id) ON DELETE SET NULL,
  date                  DATE NOT NULL,
  period                TEXT,
  day_of_week           TEXT,
  original_teacher_id   TEXT,
  original_teacher_name TEXT,
  sub_teacher_id        TEXT,
  sub_teacher_name      TEXT,
  subject_code          TEXT,
  subject_name          TEXT,
  class                 TEXT,
  room                  TEXT,
  status                TEXT DEFAULT 'รอจัด',
  assigned_by           TEXT,
  assigned_at           TIMESTAMPTZ DEFAULT NOW(),
  note                  TEXT
);

CREATE INDEX IF NOT EXISTS idx_sub_date ON substitute_assignments(date, status);
CREATE INDEX IF NOT EXISTS idx_sub_teacher ON substitute_assignments(sub_teacher_id);

-- ============================================================
-- CALENDAR
-- ============================================================

CREATE TABLE IF NOT EXISTS calendar_events (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  title       TEXT NOT NULL,
  start_date  DATE NOT NULL,
  end_date    DATE,
  color       TEXT DEFAULT '#3b82f6',
  description TEXT,
  created_by  TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calendar_start ON calendar_events(start_date);

-- ============================================================
-- CLUBS
-- ============================================================

CREATE TABLE IF NOT EXISTS clubs (
  club_id     TEXT PRIMARY KEY,
  club_name   TEXT NOT NULL,
  description TEXT,
  capacity    INTEGER DEFAULT 0,
  term        TEXT NOT NULL,
  year        TEXT NOT NULL,
  status      TEXT DEFAULT 'open',
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clubs_term ON clubs(term, year);

CREATE TABLE IF NOT EXISTS club_advisors (
  club_id     TEXT NOT NULL REFERENCES clubs(club_id) ON DELETE CASCADE,
  teacher_id  TEXT NOT NULL,
  teacher_name TEXT,
  role        TEXT DEFAULT 'หัวหน้า',
  term        TEXT NOT NULL,
  year        TEXT NOT NULL,
  PRIMARY KEY (club_id, teacher_id, term, year)
);

CREATE TABLE IF NOT EXISTS club_members (
  club_id       TEXT NOT NULL REFERENCES clubs(club_id) ON DELETE CASCADE,
  student_id    TEXT NOT NULL,
  student_name  TEXT,
  class_name    TEXT,
  term          TEXT NOT NULL,
  year          TEXT NOT NULL,
  registered_at TIMESTAMPTZ DEFAULT NOW(),
  registered_by TEXT,
  PRIMARY KEY (student_id, term, year)
);

-- ============================================================
-- SARABUN (สารบรรณ)
-- ============================================================

CREATE TABLE IF NOT EXISTS sarabun (
  id          SERIAL PRIMARY KEY,
  timestamp   TIMESTAMPTZ DEFAULT NOW(),
  doc_type    TEXT,
  doc_number  TEXT,
  subject     TEXT,
  requester   TEXT,                  -- ชื่อที่แสดงเท่านั้น ไม่ใช่ตัวตัดสินสิทธิ์
  requester_id TEXT,                 -- users.username ของเจ้าของ — ตัวตัดสินสิทธิ์เขียน
  target_date DATE,
  status      TEXT DEFAULT 'รอดำเนินการ',
  file_url    TEXT,                  -- legacy: ไม่ได้ใช้แล้ว (uploadSarabunFile เคยเป็น stub)
  -- ไฟล์แนบ: key ในที่เก็บที่เลือกด้วย STORAGE_DRIVER — ดู lib/storage/
  file_key    TEXT,
  file_name   TEXT,
  file_size   BIGINT,
  year        TEXT
);

CREATE INDEX IF NOT EXISTS idx_sarabun_file_key
  ON sarabun (file_key) WHERE file_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sarabun_year ON sarabun(year);

-- ============================================================
-- PROJECT DOCUMENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS project_documents (
  id SERIAL PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'โครงการ', description TEXT NOT NULL DEFAULT '',
  owner_id TEXT NOT NULL, owner_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS project_files (
  id SERIAL PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES project_documents(id) ON DELETE CASCADE,
  file_key TEXT NOT NULL, file_name TEXT NOT NULL DEFAULT '', file_size BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_project_documents_updated ON project_documents(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_documents_category ON project_documents(category, updated_at DESC);

-- ============================================================
-- SUPPORT REPORT OUTBOX (central back office only)
-- ============================================================

CREATE TABLE IF NOT EXISTS problem_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id TEXT NOT NULL,
  reporter_name TEXT NOT NULL DEFAULT '',
  reporter_role TEXT NOT NULL DEFAULT '',
  school_name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  page_key TEXT NOT NULL DEFAULT '',
  page_label TEXT NOT NULL DEFAULT '',
  app_version TEXT NOT NULL,
  app_build TEXT NOT NULL,
  deployed_at TIMESTAMPTZ,
  client_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  remote_id TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','delivered')),
  delivery_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_problem_reports_delivery ON problem_reports(delivery_status, created_at DESC);

CREATE TABLE IF NOT EXISTS problem_report_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES problem_reports(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL DEFAULT '',
  file_ext TEXT NOT NULL CHECK (file_ext IN ('jpg','png','webp')),
  file_size BIGINT NOT NULL DEFAULT 0 CHECK (file_size >= 0),
  remote_file_id TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'delivered' CHECK (delivery_status IN ('delivered')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_problem_report_attachments_report ON problem_report_attachments(report_id, created_at);
CREATE INDEX IF NOT EXISTS idx_project_files_project ON project_files(project_id,id);

-- ============================================================
-- MAINTENANCE
-- ============================================================

CREATE TABLE IF NOT EXISTS maintenance (
  id          SERIAL PRIMARY KEY,
  timestamp   TIMESTAMPTZ DEFAULT NOW(),
  location    TEXT,
  issue       TEXT,
  reporter    TEXT,
  status      TEXT DEFAULT 'รอดำเนินการ',
  technician  TEXT
);

-- ============================================================
-- TEACHING MEDIA CARDS
-- ============================================================

-- การ์ดสื่อการสอนบนหน้า Page_Teaching_Media — ครูเพิ่ม/แก้/ลบเองได้
-- created_by ไม่มี FK ไป users โดยตั้งใจ: การ์ดต้องอยู่รอดเมื่อครูย้ายออกจากระบบ
-- (เหมือน attendance.teacher_id / sarabun.requester)
-- visible_levels ว่าง = ครูและ Admin เท่านั้นที่เห็น — เป็นค่า default เจตนา
CREATE TABLE IF NOT EXISTS media_cards (
  id             SERIAL PRIMARY KEY,
  title          TEXT NOT NULL,
  subject_group  TEXT NOT NULL DEFAULT '',
  icon           TEXT NOT NULL DEFAULT 'fa-book-open-reader',
  color          TEXT NOT NULL DEFAULT '#00897b',
  meta           TEXT NOT NULL DEFAULT '',
  description    TEXT NOT NULL DEFAULT '',
  url            TEXT NOT NULL DEFAULT '',
  -- 'files' = การ์ดที่ถือไฟล์ · ไฟล์เองอยู่ใน media_files ข้างล่าง ไม่ใช่บนแถวนี้
  card_type      TEXT NOT NULL DEFAULT 'link'
                 CONSTRAINT media_cards_card_type_check CHECK (card_type IN ('link', 'files')),
  visible_levels TEXT[] NOT NULL DEFAULT '{}',
  is_featured    BOOLEAN NOT NULL DEFAULT FALSE,
  created_by     TEXT NOT NULL DEFAULT '',
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW(),
  deleted_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_media_cards_live
  ON media_cards (is_featured DESC, created_at DESC) WHERE deleted_at IS NULL;

-- ไฟล์ของการ์ดแบบ 'files' — หลายไฟล์ต่อการ์ด อ่านเรียงตาม sort_order
-- ไฟล์จริงอยู่ในที่เก็บที่เลือกด้วย STORAGE_DRIVER (ดู lib/storage/) ตารางนี้เก็บแค่ key
CREATE TABLE IF NOT EXISTS media_files (
  id         SERIAL PRIMARY KEY,
  -- CASCADE เป็นตาข่ายกันแถวกำพร้า **ไม่ใช่ตัวลบไฟล์** — ต้องลบ object ก่อนเสมอ
  card_id    INTEGER NOT NULL REFERENCES media_cards(id) ON DELETE CASCADE,
  file_key   TEXT NOT NULL,
  file_name  TEXT NOT NULL DEFAULT '',   -- ชื่อไฟล์เดิมที่ครูอัปมา
  label      TEXT NOT NULL DEFAULT '',   -- ชื่อในสารบัญ · ว่าง = ใช้ file_name
  file_size  BIGINT NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_media_files_card ON media_files (card_id, sort_order, id);
-- หาไฟล์กำพร้าตอนสอบสวนปัญหาพื้นที่เต็ม
CREATE INDEX IF NOT EXISTS idx_media_files_key  ON media_files (file_key);

-- ============================================================
-- PROFESSIONAL DEVELOPMENT (personal teacher records)
-- ============================================================
CREATE TABLE IF NOT EXISTS professional_development_activities (
  id SERIAL PRIMARY KEY, owner_id TEXT NOT NULL, owner_name TEXT NOT NULL DEFAULT '', title TEXT NOT NULL,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('อบรม','สัมมนา','ประชุม','ไปราชการ','ศึกษาดูงาน','กิจกรรม')),
  starts_at TIMESTAMPTZ NOT NULL, ends_at TIMESTAMPTZ, location TEXT NOT NULL DEFAULT '', organizer TEXT NOT NULL DEFAULT '',
  objective TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '', source_note TEXT NOT NULL DEFAULT '',
  evidence_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'ร่าง' CHECK (status IN ('ร่าง','เสร็จสิ้น','ยกเลิก')),
  hours NUMERIC(6,2), expenses NUMERIC(12,2), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_pd_owner_live ON professional_development_activities(owner_id, starts_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_pd_owner_trash ON professional_development_activities(owner_id, deleted_at DESC) WHERE deleted_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS professional_development_participants (
  id SERIAL PRIMARY KEY, activity_id INTEGER NOT NULL REFERENCES professional_development_activities(id) ON DELETE CASCADE,
  participant_kind TEXT NOT NULL CHECK (participant_kind IN ('teacher','student','external')), reference_id TEXT,
  label TEXT NOT NULL, role_label TEXT NOT NULL DEFAULT '', class_name TEXT NOT NULL DEFAULT '',
  UNIQUE(activity_id, participant_kind, reference_id, label)
);
CREATE INDEX IF NOT EXISTS idx_pd_participants_activity ON professional_development_participants(activity_id,id);
CREATE TABLE IF NOT EXISTS professional_development_attachments (
  id SERIAL PRIMARY KEY, activity_id INTEGER NOT NULL REFERENCES professional_development_activities(id) ON DELETE CASCADE,
  file_key TEXT NOT NULL, file_name TEXT NOT NULL DEFAULT '', file_size BIGINT NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pd_attachments_activity ON professional_development_attachments(activity_id,id);
CREATE TABLE IF NOT EXISTS professional_development_notifications (
  id SERIAL PRIMARY KEY, activity_id INTEGER NOT NULL REFERENCES professional_development_activities(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'follow_up', message TEXT NOT NULL,
  read_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(activity_id,kind)
);
CREATE INDEX IF NOT EXISTS idx_pd_notifications_owner ON professional_development_notifications(owner_id,read_at,created_at DESC);

-- การแจ้งเตือนในแอปของบุคลากร (functions/notifications.js)
-- user_id = users.username ตัวพิมพ์เล็กเสมอ ไม่มี FK เพื่อไม่ให้ปลายทางที่ไม่มีบัญชีทำให้งานหลักสะดุด
CREATE TABLE IF NOT EXISTS notifications (
  id         SERIAL PRIMARY KEY,
  user_id    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  page       TEXT NOT NULL DEFAULT '',
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id) WHERE read_at IS NULL;

-- สถิติการใช้งานรวมรายวัน — ไม่มีชื่อ/รหัสผู้ใช้ วิชา ห้อง คะแนน path หรือข้อความอิสระ
CREATE TABLE IF NOT EXISTS usage_analytics_daily (
  activity_date DATE PRIMARY KEY,
  app_version TEXT NOT NULL,
  last_activity_at TIMESTAMPTZ NOT NULL,
  login_success BIGINT NOT NULL DEFAULT 0 CHECK (login_success >= 0),
  login_admin BIGINT NOT NULL DEFAULT 0 CHECK (login_admin >= 0),
  login_teacher BIGINT NOT NULL DEFAULT 0 CHECK (login_teacher >= 0),
  login_student BIGINT NOT NULL DEFAULT 0 CHECK (login_student >= 0),
  login_executive BIGINT NOT NULL DEFAULT 0 CHECK (login_executive >= 0),
  attendance_saved BIGINT NOT NULL DEFAULT 0 CHECK (attendance_saved >= 0),
  scores_saved BIGINT NOT NULL DEFAULT 0 CHECK (scores_saved >= 0),
  timetable_changed BIGINT NOT NULL DEFAULT 0 CHECK (timetable_changed >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_sent_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_usage_analytics_pending
  ON usage_analytics_daily(updated_at, last_sent_at);
