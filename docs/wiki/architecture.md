# สถาปัตยกรรมของแอป

กลับไป [สารบัญ](README.md) · เกี่ยวข้อง [permissions.md](permissions.md) [frontend.md](frontend.md)

Node.js 20 ขึ้นไป + Express ตัวเดียวเสิร์ฟทั้งหน้าเว็บและ API ต่อ PostgreSQL ผ่าน `lib/db.js`
หน้าเว็บย้ายมาจาก Google Apps Script โค้ดฝั่งหน้าจึงยังเรียก `google.script.run`
แต่ `public/gas-shim.js` แปลงเป็นคำขอ HTTP ให้

## เส้นทางของคำขอหนึ่งครั้ง

```
google.script.run.withSuccessHandler(cb).fn(a, b)
  → POST /api/gas/fn   body {"args":[a,b]}   Authorization: Bearer <jwt>
  → routes/gas.js
  → functions/<เรื่อง>.js   async function fn([a, b], user)
  → {"__result": ...}  หรือ  {"__error": "ข้อความไทย"}
```

ลำดับด่านใน `routes/gas.js`

1. ฟังก์ชันสาธารณะ (`checkLogin` `getSystemConfig` `getDemoAccounts`) ผ่านได้เลย
2. ตรวจ JWT อายุ 90 วัน
3. บัญชีบุคลากรที่ `ย้าย/ลาออก` ถูกปฏิเสธ แม้ token ยังไม่หมดอายุ (`lib/staffStatus.js`)
4. ฟีเจอร์พัฒนาวิชาชีพต้องเปิดไว้สำหรับโรงเรียนนั้น (`lib/featureFlags.js`)
5. ตรวจบทบาทตามเซ็ตของชื่อฟังก์ชัน ([permissions.md](permissions.md))
6. ถ้าอยู่โหมดอ่านอย่างเดียว ให้ผ่านเฉพาะชื่อใน `READONLY_ALLOWED`
7. เรียก handler จากนั้นล้าง cache นับสถิติ และออก JWT ถ้าเป็นการล็อกอิน

ลำดับ arg ต้องตรงกันทั้งสองฝั่ง ถ้าไม่ตรงค่าจะเลื่อนตำแหน่งโดยไม่มี error
ตัวตนของผู้เรียกใช้จาก `user` (JWT) เท่านั้น ไม่ใช้ค่าที่หน้าเว็บส่งมา

## เส้นทางอื่นของเซิร์ฟเวอร์

| เส้นทาง | หน้าที่ | ไฟล์ |
|---|---|---|
| `/api/assets/*` | ส่ง script และ style จาก `src/` | `routes/assets.js` |
| `/api/media/*` | รับและส่งไฟล์ (เฉพาะข้อมูล binary) | `routes/media.js` |
| `/api/app-info` | เวอร์ชันและ build | `lib/appInfo.js` `lib/buildId.js` |
| `/api/service-status` | สถานะอ่านอย่างเดียวและกำหนดปิด | `lib/serviceArchiveState.js` |
| `/manual` | คู่มือโรงเรียน เรนเดอร์จาก [`school-onboarding.md`](../school-onboarding.md) | `lib/manual.js` |
| `/teaching-media/:lesson` | สื่อฟิสิกส์ที่ตรวจแล้ว ดู [เอกสาร](../physics-interactive-media.md) | `server.js` |

## ตอนเปิดเครื่อง

`server.js` ทำตามลำดับ: รัน migration → สร้าง admin ถ้ายังไม่มีผู้ใช้ → รีเซ็ตรหัส admin ถ้าสั่งไว้
→ ตั้งวันหมดอายุ → ลบสื่อที่พ้นถังขยะ 30 วัน → งานของเดโม → เริ่มรับคำขอ → เริ่มส่งสถิติ
ถ้า migration ล้ม เซิร์ฟเวอร์จะไม่ขึ้น ซึ่งตั้งใจไว้แบบนั้น

## Cache

`lib/cache.js` เก็บในหน่วยความจำของ process หายเมื่อ restart และไม่แชร์ข้ามเครื่อง
ตารางสอนและรายชื่อถูกล้างอัตโนมัติเมื่อฟังก์ชันอยู่ใน `TIMETABLE_WRITE_FNS` หรือ `USER_WRITE_FNS`
**เพิ่มฟังก์ชันเขียนใหม่ต้องเติมชื่อในเซ็ตนี้ด้วย** ห้าม cache ผลที่ต่างกันตามบทบาทไว้ใน key เดียว
รายการ key อยู่ในหัวข้อ Caching ของ [`CLAUDE.md`](../../CLAUDE.md)

## เพิ่มฟังก์ชันใหม่

1. เขียนใน `functions/<เรื่อง>.js` รับ `([args], user)` คืน `{status:'success', message}` ถ้าเป็นการเขียน
2. ลงทะเบียนใน `handlers` ของ `routes/gas.js` แล้วใส่เซ็ตสิทธิ์
3. ถ้าอ่านอย่างเดียว เติมใน `READONLY_ALLOWED`
4. `UPDATE` หรือ `DELETE` ที่ไม่โดนแถวไหนต้อง throw ไม่ใช่คืนสำเร็จ
5. เขียนเทสผ่าน HTTP แล้วแก้ wiki
