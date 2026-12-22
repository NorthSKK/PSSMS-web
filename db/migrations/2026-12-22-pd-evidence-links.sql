-- ลิงก์หลักฐาน (Google Drive, เกียรติบัตรออนไลน์ ฯลฯ) ของกิจกรรมพัฒนาวิชาชีพ: [{ "url": "...", "label": "..." }]
ALTER TABLE professional_development_activities ADD COLUMN IF NOT EXISTS evidence_links JSONB NOT NULL DEFAULT '[]'::jsonb;
