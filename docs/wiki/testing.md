# การทดสอบ

กลับไป [สารบัญ](README.md)

ใช้ `node:test` ที่มากับ Node ต้องเป็น Node 21 ขึ้นไป เทสส่วนใหญ่ยิงผ่าน HTTP จริงกับ PostgreSQL ในเครื่อง

```bash
npm test                                    # ล้างและใส่ข้อมูลปลอมใหม่ แล้วรันทั้งหมด
TZ=UTC npm test                             # เลียนแบบเวลาของเซิร์ฟเวอร์จริง
npm run test:only test/scores.test.js       # ไฟล์เดียว
node --test test/wiki.test.js               # ตรวจ wiki อย่างเดียว ไม่ต้องมีฐานข้อมูล
```

`npm test` ล้างฐานข้อมูลพัฒนาทุกครั้ง และรันได้ทีละ process ต่อฐาน (`lib/devLock.js`)
GitHub Actions รันสองเขตเวลาทุก PR (`.github/workflows/test.yml`)

## เทสคุมเรื่องอะไร

| เรื่อง | ไฟล์ |
|---|---|
| สิทธิ์ | `test/permissions.test.js` `test/student_access.test.js` |
| เช็คชื่อและ มส. | `test/attendance.test.js` `test/auto_ms.test.js` |
| คะแนนและเกรด | `test/scores.test.js` `test/final_grades.test.js` `test/risk_watch.test.js` |
| ตารางสอนและโอนคาบ | `test/timetable_admin.test.js` `test/teacher_transfer.test.js` |
| สอนแทน | `test/substituteAuto.test.js` `test/substitute_timetable.test.js` |
| แจ้งเตือนในแอป | `test/notifications.test.js` |
| นำเข้าไฟล์ | `test/import.test.js` `test/import_client.test.js` |
| เลขที่และรายชื่อ | `test/student_numbers.test.js` `test/student_roster.test.js` |
| ไฟล์และสื่อ | `test/media_cards.test.js` `test/media_upload.test.js` `test/storage.test.js` |
| พัฒนาวิชาชีพ | `test/professional_development.test.js` |
| วันหมดอายุและพักบริการ | `test/license.test.js` `test/service_suspend.test.js` |
| โครงฐานข้อมูลตรงกับ migration | `test/migrate.test.js` |
| กติกาหน้าเว็บที่ไม่มีตัวจับตอน build | `test/client_guards.test.js` |
| วันที่ตามเวลาไทย | `test/school_date.test.js` |

## สิ่งที่เทสไม่ครอบ

ที่เก็บไฟล์ R2 จริง การอ่านเอกสารด้วย AI จริง และหน้าตาบนอุปกรณ์จริง โดยเฉพาะ Safari บน iPad
การทดสอบโหลดอยู่ใน [ขั้นตอนทดสอบโหลด](../staging-load-test-workflow.md)
