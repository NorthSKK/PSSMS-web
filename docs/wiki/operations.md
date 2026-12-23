# การขึ้นระบบและดูแล

กลับไป [สารบัญ](README.md) · เกี่ยวข้อง [testing.md](testing.md)

## จากโค้ดถึงโรงเรียน

```
สาขางาน → PR → main → (คนอนุมัติ) → production → Railway build ให้ทุกโรงเรียน
```

- push `production` เท่ากับขึ้นทุกโรงเรียนพร้อมกัน ต้องได้รับคำยืนยันก่อน
- เทสต้องเขียวทั้งเวลาไทยและ UTC ก่อน merge
- ดูผลจากสถานะ commit บน GitHub ซึ่ง Railway รายงานกลับมา หรือ `/api/app-info` ของแต่ละโรงเรียน
- ย้อนกลับด้วย `git revert` บน `production` แล้ว push แต่ migration ที่รันแล้วไม่ย้อนตาม

## Migration

`db/migrate.js` รันเองทุกครั้งที่เปิดเครื่อง ไฟล์อยู่ใน `db/migrations/` เรียงตามวันที่

- เขียนให้รันซ้ำได้ และให้โค้ดรุ่นเก่ายังทำงานได้ระหว่างสลับเครื่อง
- **แก้ `db/schema.sql` ให้ตรงกันทุกครั้ง** เพราะโรงเรียนใหม่สร้างจากไฟล์นั้น
- migration ล้ม แอปจะไม่ขึ้น

## ตัวแปร env

คำอธิบายอยู่ใน [`.env.example`](../../.env.example) และ [คู่มือติดตั้ง](../setup-new-school.md) กลุ่มหลักคือ

| กลุ่ม | ตัวแปร |
|---|---|
| จำเป็น | `DATABASE_URL` `JWT_SECRET` `PORT` |
| เปิดโรงเรียนครั้งแรก | `INITIAL_ADMIN_PASSWORD` `LICENSE_UNTIL` |
| กู้บัญชี admin | `RESET_ADMIN_PASSWORD` |
| ไฟล์ | `STORAGE_DRIVER` `S3_*` `MEDIA_QUOTA_GB` |
| ฟีเจอร์รายโรงเรียน | `PROFESSIONAL_DEVELOPMENT_ENABLED` `OPENAI_API_KEY` `PD_AI_*` |
| ส่งข้อมูลกลับผู้ขาย | `PSSMS_SUPPORT_*` `PSSMS_ANALYTICS_*` |
| สถานะบริการ | `PSSMS_SERVICE_*` `PSSMS_ARCHIVE_FREEZE_ID` |

## วันหมดอายุ

`lib/license.js` อ่านจาก `system_settings` ของโรงเรียนนั้นเอง ไม่มีค่า = ไม่จำกัด

| ช่วง | ผล |
|---|---|
| เหลือไม่เกิน 30 วัน | Admin เห็นแถบเตือน |
| เลยกำหนดไม่เกิน 14 วัน | ทุกคนเห็นแถบ ยังบันทึกได้ |
| เลย 14 วัน | อ่าน พิมพ์ และ export ได้ แต่บันทึกไม่ได้ |

สถานะส่งให้หน้าเว็บผ่าน `functions/getLicenseStatus.js` และรายละเอียดของ Admin ผ่าน `functions/getLicenseInfo.js`

## พักและปิดบริการ

ผู้ให้บริการตั้ง `PSSMS_SERVICE_READONLY=1` ทำให้ทั้งแอปบันทึกไม่ได้ ถ้าตั้ง `PSSMS_SERVICE_SUSPENDED=1`
คู่กันหน้าเว็บจะบอกว่าพักชั่วคราว ตัวสั่งงานอยู่ใน repo `pssms-site`

ตอนปิดถาวร เครื่องสำรองใน `tools/school-archive/` จะเก็บฐานข้อมูลและไฟล์แบบเข้ารหัส
ทดลองกู้คืนก่อนยืนยัน แล้วหลังบ้านจึงลบเครื่องได้
รูปแบบไฟล์ต้องตรงกับฝั่ง `pssms-site` แก้ฝั่งเดียวแล้วระบบจะปฏิเสธชุดสำรอง
image ถูกตรึงด้วย digest สร้างใหม่แล้วต้องเปลี่ยนค่าที่หลังบ้านด้วย

## เดโมและเครื่องพัฒนา

- เดโมคือฐานข้อมูลที่มีเครื่องหมายใน `system_settings` (`lib/instance.js`) ล้างข้อมูลทุกคืน
  ฐานที่ไม่มีเครื่องหมายล้างไม่ได้
- เครื่องพัฒนาใช้ Postgres ในเครื่องและข้อมูลปลอมจาก `db/seed-dev.js`
- เริ่มต้นใช้งานเครื่องพัฒนาดูที่ [`WEB_DEV.md`](../../WEB_DEV.md)
