-- ข้อความ/ลิงก์ต้นเรื่องของกิจกรรมพัฒนาวิชาชีพ (เช่นหนังสือเชิญที่ส่งมาทาง LINE)
ALTER TABLE professional_development_activities ADD COLUMN IF NOT EXISTS source_note TEXT NOT NULL DEFAULT '';
