-- เพิ่มประเภท "กิจกรรม" ในพัฒนาวิชาชีพ (ผู้ใช้ขอ 2026-12-25)
-- ค่าเดิมยังอยู่ครบ ไม่แตะข้อมูลที่บันทึกแล้ว · รันซ้ำได้
ALTER TABLE professional_development_activities DROP CONSTRAINT IF EXISTS professional_development_activities_activity_type_check;
ALTER TABLE professional_development_activities ADD CONSTRAINT professional_development_activities_activity_type_check
  CHECK (activity_type IN ('อบรม','สัมมนา','ประชุม','ไปราชการ','ศึกษาดูงาน','กิจกรรม'));
