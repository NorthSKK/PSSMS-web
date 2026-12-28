# ฐานข้อมูล

กลับไป [สารบัญ](README.md) · โครงเต็มอยู่ที่ [`db/schema.sql`](../../db/schema.sql) · migration อยู่ใน [operations.md](operations.md)

## ตารางทั้งหมด

| ตาราง | เก็บอะไร | ข้อควรรู้ |
|---|---|---|
| `system_settings` | ค่าของโรงเรียน เทอมปัจจุบัน ช่วงวันของเทอม วันหมดอายุ | คู่ `key` + `subkey` เช่น `Active/Term`, `TermData/1_2569` |
| `users` | บัญชีทุกบทบาท | PK คือ `username` ซึ่งเป็นรหัสนักเรียนด้วย |
| `user_history` | ภาพเดิมของทะเบียนก่อนเลื่อนชั้นหรือย้ายห้อง | ใช้สร้างรายชื่อปีก่อน |
| `timetable` | คาบสอน และครูที่ปรึกษา (`HR`) | ลบบัญชีครูแล้วคาบหายทุกเทอม จึงห้ามลบครูที่มีคาบ |
| `attendance` | ผลเช็คชื่อรายคาบรายคน | ห้องเก็บแบบ `ม.X/Y` |
| `academic_records` | สรุปการสอนต่อคาบ | |
| `detailed_lesson_records` | บันทึกหลังสอน | |
| `morning_activity` | หน้าเสาธงและโฮมรูม | |
| `subject_config` | สัดส่วนคะแนนและตัวชี้วัดของวิชา × ห้อง | |
| `score_database` | คะแนนรายช่อง | `score` เป็นข้อความ เพราะเก็บ `ร` `มส` ด้วย ไม่มีคอลัมน์ห้อง |
| `score_history` | ประวัติการแก้คะแนน | |
| `qualitative_assess` | คุณลักษณะ การอ่าน และสมรรถนะ | |
| `grade_summary` | เกรดที่ตัดสินได้แล้ว | `ms_source` บอกว่าใครเขียน ดู [scores.md](scores.md) |
| `print_config` | หัวกระดาษ ปพ.5 | บันทึกทับทั้งก้อน ไม่ได้รวมกับของเดิม |
| `curriculum` | คลังตัวชี้วัด | ไม่มีเทอมหรือปี ใช้ร่วมกันทุกปี |
| `leave_records` | ใบลา | |
| `substitute_assignments` | คาบสอนแทน | ไม่มีคอลัมน์เทอมหรือปี |
| `calendar_events` | ปฏิทิน | สีแดง `#dc3545` หมายถึงวันหยุด |
| `clubs` `club_advisors` `club_members` | ชุมนุม ครู และสมาชิก แยกตามเทอม | |
| `savings_transactions` | ฝากและถอนเงินออม | รหัสนักเรียนในตารางนี้ถูกตัด 0 นำหน้า |
| `budgets` | โครงการงบประมาณ | มี backend แต่หน้าเว็บยังไม่เปิดใช้ |
| `sarabun` | ทะเบียนหนังสือราชการ | |
| `project_documents` `project_files` | เอกสารโครงการและไฟล์ | |
| `media_cards` `media_files` | การ์ดสื่อการสอนและไฟล์ | |
| `professional_development_activities` `professional_development_participants` `professional_development_attachments` `professional_development_notifications` | พัฒนาวิชาชีพ | |
| `problem_reports` `problem_report_attachments` | หลักฐานว่าส่งคำแจ้งปัญหาแล้ว | ตัวภาพไม่ได้เก็บที่โรงเรียน |
| `notifications` | การแจ้งเตือนในแอปของบุคลากร | `user_id` เป็นตัวพิมพ์เล็ก เก็บ 90 วัน |
| `usage_analytics_daily` | ยอดการใช้งานรวมรายวัน | ไม่มีข้อมูลบุคคล |
| `maintenance` | แจ้งซ่อม | ยังไม่มีหน้าใช้งาน |

`schema_migrations` สร้างโดย `db/migrate.js` เพื่อจำว่ารันไฟล์ไหนไปแล้ว

## กติกาของข้อมูล

- ปีเป็น พ.ศ. และเทอมเป็น `"1"` หรือ `"2"` เก็บเป็นข้อความทั้งคู่
- รหัสนักเรียนมี 0 นำหน้า ใช้รหัสดิบเป็น key เสมอ ยกเว้นเงินออมตามตารางข้างบน
- ตารางสอนแยก `level` กับ `room` แต่การเช็คชื่อเก็บรวมเป็น `ม.1/2` จึงต้อง normalize ก่อนเทียบ
- `users.department` ของนักเรียนคือห้อง แต่ของครูคือวิชาเอก ไม่ใช่กลุ่มสาระ
- "วันนี้" ต้องมาจาก `lib/schoolDate.js` เพราะเซิร์ฟเวอร์จริงรันเป็นเวลา UTC
- การเขียนหลายตารางที่ต้องสำเร็จพร้อมกันให้อยู่ใน transaction เดียว
