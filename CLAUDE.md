# PSSMS Web — Node + Railway PostgreSQL

สื่อฟิสิกส์ HTML ที่ตรวจทานแล้วเสิร์ฟจาก `/teaching-media/:lesson` ด้วย CSP sandbox
แยกจาก JWT ของแอป; ไม่รับ HTML upload. รายละเอียดเส้นทาง การตรวจ และสคริปต์เพิ่ม
การ์ดให้ teacher12 เฉพาะภูพระบาทวิทยาอยู่ที่ [`docs/physics-interactive-media.md`](docs/physics-interactive-media.md).

ระบบบริหารจัดการสถานศึกษา 4 ฝ่าย — **web rewrite** ของ GAS prototype เดิม
(อ่าน `../src/` เป็น reference เท่านั้น, ไม่ deploy ไป GAS แล้ว)

พัฒนาโดย: ครูน๊อต ศิกษก เดินรีบรัมย์

**แผนที่ทั้งระบบแบบสั้นอยู่ที่ [`docs/wiki/`](docs/wiki/README.md)** — เปิดหน้าของเรื่องที่จะแก้ก่อนไล่โค้ด

## โมเดลการติดตั้ง — สำคัญต่อทุกการตัดสินใจ

ระบบนี้กำลังทำเป็น**ผลิตภัณฑ์ขายให้โรงเรียนอื่น** ไม่ใช่ระบบของโรงเรียนเดียวอีกต่อไป

**1 โรงเรียน = 1 deployment + 1 database** ไม่ใช่ multi-tenant —
ตั้งใจแลกความยุ่งของการดูแลหลาย deployment กับความเสี่ยงของบั๊ก tenant isolation
ซึ่งถ้าหลุดคือข้อมูลนักเรียนโรงเรียนหนึ่งไปโผล่ที่อีกโรงเรียน

ผลที่ตามมาที่ต้องจำ:
- **ห้ามเขียนโค้ดที่สมมติว่ามีโรงเรียนเดียว** ในทางกลับกันก็ **ไม่ต้องใส่ `school_id`**
  ทุกตาราง — แต่ละ DB มีโรงเรียนเดียวอยู่แล้ว
- migration ต้องรันเองทุก deployment → `db/migrate.js` รันตอน boot
- ชื่อโรงเรียนมาจาก `system_settings.schoolName` **อย่า hardcode**
- โดเมน: `pssms.app` = เว็บขาย (repo `pssms-site`) · `<ชื่อย่อ>.pssms.app` = แอปของแต่ละโรงเรียน
  ปัจจุบัน `pw.pssms.app` = ภูพระบาทวิทยา

---

## Secretary Pipeline — MANDATORY

**ทุก request ในโปรเจคนี้ต้องผ่าน secretary skill ก่อนเสมอ ไม่มีข้อยกเว้น**

ก่อนทำอะไรทั้งนั้น ให้ invoke `.agents/skills/secretary/SKILL.md` โดย:
1. วิเคราะห์ request → เลือก pipeline (ux / frontend / backend / full-stack / read-only)
2. แจ้ง pipeline ที่วางไว้ให้ผู้ใช้รับทราบ
3. Spawn agents ตามลำดับ หรือ (กรณี read-only เช่น อธิบาย/อ่าน code) ตอบตรงโดยไม่ต้อง spawn

Read-only = request ที่ไม่มีการแก้ไข file ใดเลย → secretary วิเคราะห์แล้วตอบตรง ไม่ต้อง spawn agent

---

## Stack & Deploy

- **Runtime:** Node.js ≥ 20 (`engines` ใน package.json), Express 4
  ⚠️ ตรึงไว้ ≥20 เพราะ `aws4fetch` เซ็นด้วย WebCrypto ผ่าน `globalThis.crypto`
  ซึ่ง Node เพิ่งเปิดเป็น global ตั้งแต่ 19 — production เคยรัน 18 แล้วอัปโหลดพัง
  ด้วย "crypto is not defined" ทั้งที่ dev ผ่านหมด (มี polyfill ใน `lib/storage/s3.js` กันไว้อีกชั้น)
- **DB:** PostgreSQL (Railway), host `autorack.proxy.rlwy.net:47000` (จาก `DATABASE_URL`)
- **Auth:** JWT (HS256, 90-day exp) — store ใน `localStorage.pssms_jwt`
- **Frontend:** SPA `public/index.html` — bundle จาก GAS HTML files (Index.html + Pages + Scripts) ใช้ `gas-shim.js` เป็น polyfill ของ `google.script.run`
- **Static + API:** server เดียว port 3000
- **ที่เก็บไฟล์:** object storage ที่พูด S3 API (Cloudflare R2) ผ่าน `lib/storage/`
  เลือก driver ด้วย `STORAGE_DRIVER` — `disk` ตอน dev/เทสต์, `s3` บน production
- **Migration:** รันเองตอน boot (`db/migrate.js`) ไม่ต้องสั่งมือ

### Run dev server
```bash
node server.js          # หรือ npm run dev (nodemon)
# Kill ก่อน restart:
kill $(lsof -ti :3000) 2>/dev/null
```

## สามชั้น: dev → demo → โรงเรียนจริง

| ชั้น | อยู่ที่ | branch | ข้อมูล |
|---|---|---|---|
| dev | เครื่องตัวเอง `localhost:5432/pssms_dev` | — | สมมติ ล้างได้ตลอด |
| เดโมสาธารณะ | `demo.pssms.app` | `main` | สมมติ ล้างเองทุกคืนตี 3 |
| โรงเรียนจริง | `pw.pssms.app` | **`production`** | **ครูและนักเรียนจริง** |

เดิมทั้งเดโมและโรงเรียนจริงดึง `main` เหมือนกัน แปลว่า push ครั้งเดียวถึงเครื่องที่มี
ข้อมูลจริงทันทีโดยไม่มีขั้นตอนคั่น — แยก branch เพื่อให้มีจังหวะกดยืนยัน

### ขึ้นเดโม
```bash
npm test                        # ต้องเขียวทุกตัวก่อน (เช็ค TZ=UTC npm test ด้วย)
                                # ⚠️ อย่าเขียนจำนวนเทสลงเอกสาร มันล้าสมัยทุกครั้งที่เพิ่มเทส
git commit -m "..."
git push origin main            # ขึ้น demo.pssms.app ใน ~45 วินาที
```
แล้วเปิด `demo.pssms.app` กดจริงทุก role ก่อนไปขั้นถัดไป

### ขึ้นโรงเรียนจริง
```bash
git checkout production
git merge main                  # จุดที่ตัดสินใจ
git push origin production      # ขึ้น pw.pssms.app
git checkout main
```

> **ข้อตกลงการสั่งงาน:** เมื่อผู้ใช้สั่งว่า **“เอาขึ้นเว็บโรงเรียน”** หรือ
> **“ขึ้นเว็บจริง”** ให้หมายถึงเผยแพร่สาขา `production` ไปยัง **ทุกโรงเรียนที่เปิดใช้งาน**
> แล้วตรวจแต่ละโดเมนจากทะเบียนลูกค้า `https://pssms.app/admin/customers` ว่าตอบสนอง
> และเสิร์ฟส่วนที่แก้แล้ว ไม่ใช่ตรวจเฉพาะ `pw.pssms.app`.

### ย้อนกลับ
```bash
git checkout production
git revert <commit>
git push origin production
```

ตั้งไว้ที่ repo trigger ของ service `PSSMS-web` (project `steadfast-delight`) →
Settings → Source → branch. เปลี่ยน branch แล้ว **ต้องให้ปลายทางชี้ commit เดียวกับที่
รันอยู่ก่อน** ไม่งั้น Railway จะ deploy ทับทันทีที่สลับ

### ข้อมูลตัวอย่างบนเครื่องตัวเอง
```bash
node db/seed-dev.js                        # ชุดเล็ก — เทสต์ใช้ชุดนี้
node scripts/mark-demo.js --yes --force    # ครั้งเดียว ปลดล็อกให้ seed-demo รันได้
node db/seed-demo.js                       # ชุดใหญ่เหมือนเดโมจริง (68 นักเรียน 16 วิชา)
```
⚠️ `npm test` รัน `seed-dev` เป็น pretest ทุกครั้ง = **ล้างชุดใหญ่ทิ้ง** กำลังดูข้อมูล
เดโมอยู่แล้วรันเทสต์ ต้อง `node db/seed-demo.js` ใหม่

### สั่งให้เดโมล้างข้อมูลเดี๋ยวนี้
แก้ `db/demo-content.js` แล้ว push ขึ้น main — โค้ดขึ้นทันทีแต่**ข้อมูลเก่ายังอยู่จนถึงตี 3**
อยากเห็นเลย:
```bash
railway variables --set "DEMO_RESET_ON_BOOT=1" --service pssms-demo-app
# รอ deploy แล้วตรวจว่าข้อมูลใหม่ขึ้นจริง
railway variables delete DEMO_RESET_ON_BOOT --service pssms-demo-app
```
**ต้องถอดออกทุกครั้ง** ปล่อยไว้ = ทุก deploy ล้างข้อมูลคนที่กำลังทดลองใช้อยู่

---

### Environment (`.env`)
```
DATABASE_URL=postgresql://localhost:5432/pssms_dev
JWT_SECRET=long_random_string
PORT=3000
SPREADSHEET_ID=... (legacy — sheets.js ยังใช้สำหรับ migration ไม่ใช่ runtime)

# ที่เก็บไฟล์ — ไม่ตั้ง = ปิดฟีเจอร์อัปโหลด (การ์ดลิงก์ยังใช้ได้)
STORAGE_DRIVER=disk           # dev · production ใช้ s3
MEDIA_STORAGE_DIR=            # ใช้เมื่อ driver=disk
S3_ENDPOINT=                  # ใช้เมื่อ driver=s3 — 1 bucket + 1 token ต่อ 1 โรงเรียน
S3_BUCKET=
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=
S3_REGION=auto

# ปลายทางรับคำแจ้งปัญหา — ไม่ตั้ง = ปุ่มยังกดได้ แถวยังลง DB แต่ค้างที่ pending
PSSMS_SUPPORT_INGEST_URL=      # ต้องเป็น https (ยกเว้นตอนเทส)
PSSMS_SUPPORT_INGEST_TOKEN=

# สถิติรวมรายวัน — เว้นว่างเพื่อใช้ URL/token ชุดเดียวกับ support ข้างบน
PSSMS_ANALYTICS_INGEST_URL=
PSSMS_ANALYTICS_INGEST_TOKEN=
```
ดู `.env.example` (commit ไว้) เป็นแม่แบบ. `.gitignore` คลุม `.env.*` ทั้งหมดยกเว้น `.env.example`

---

## Dev DB แยกจาก Production

**`.env` ชี้ Postgres ในเครื่องเสมอ** — เดิมชี้ Railway ตรง ๆ ทำให้เทสทุกครั้งโดนข้อมูลครูจริง

| | dev | production |
|---|---|---|
| host | `localhost:5432/pssms_dev` | `autorack.proxy.rlwy.net:47000/railway` |
| อยู่ที่ | `.env` (default) | `.env.prod` (gitignored, chmod 600) |
| ข้อมูล | seed ปลอม 6 นักเรียน 2 ครู | ของจริง |
| SSL | ปิด (local ไม่รองรับ) | เปิด |

`lib/db.js` เลือก SSL อัตโนมัติจาก hostname — localhost → ปิด, ที่เหลือ → เปิด

### ตั้งครั้งแรก
```bash
brew install postgresql@18        # ต้องตรง major ของ prod (เช็คด้วย SELECT version())
brew services start postgresql@18
export PATH="/opt/homebrew/opt/postgresql@18/bin:$PATH"   # keg-only ต้องใส่ PATH เอง
createdb pssms_dev
pg_dump --schema-only --no-owner --no-privileges "$PROD_URL" | psql -q pssms_dev
pg_dump --data-only --no-owner --table=system_settings --table=curriculum --table=print_config "$PROD_URL" | psql -q pssms_dev
node db/seed-dev.js
```
ก๊อป `system_settings` มาด้วยเพราะไม่มี PII และ **massive grid auto-generate ตายถ้าไม่มี TermData**

### ต่อ production (opt-in ต่อคำสั่ง)
```bash
DATABASE_URL=$(node -e "require('dotenv').config({path:'.env.prod'});process.stdout.write(process.env.DATABASE_URL)") node db/backfill-grade-summary.js
```

### กติกา
- **ห้ามก๊อปข้อมูลนักเรียนจริงลง dev** — seed เป็นของปลอมทั้งหมด
- `db/seed-dev.js` ปฏิเสธรันถ้า `DATABASE_URL` ไม่ได้ชี้ localhost (parse hostname ไม่ใช่ regex)
- **seed ต้องคงรูปทรงข้อมูลจริง** — รหัสนักเรียนมี 0 นำหน้า (`'01903'`), ห้อง `ม.X/Y`,
  HR ครบ จันทร์-ศุกร์ period `'0'`, calendar event สีแดง `#dc3545` 1 อัน
  ถ้า seed ใช้ id เลขล้วน บั๊กตระกูล normID/cleanStdId จะไม่โผล่ตอนเทส
- **เทสบน dev ไม่ต้องคืนค่าเดิม** — แต่ถ้ารันด้วย `.env.prod` ยังต้องคืนเหมือนเดิม
- **seed มีครู 5 คนเพราะ scoring ต้องมีตัวเปรียบเทียบ** — `teacher3` สอน ว 5 คาบ (ถนัดวิทย์),
  `teacher4` สอน ท อย่างเดียว + มีใบลาอนุมัติคร่อมคาบทดสอบ + มีประวัติสอนแทนย้อนหลัง 4 คาบ,
  `teacher5` เป็นครูที่ปรึกษาร่วม ม.2/1 · `dept` จงใจใส่ "วิชาเอก" (`ฟิสิกส์` `พลศึกษา`)
  ไม่ใช่ชื่อกลุ่มสาระ เพื่อล้อ production
- `substitute_assignments` seed **ผูกกับสัปดาห์ปัจจุบันเสมอ** (`mondayOffset()`) เพราะหน้า
  จัดตารางสอนแทนเปิดมาด้วยตัวกรอง `_subWeekRange(0)` — ถ้า hardcode วัน พอเวลาผ่านไป
  จะเปิดหน้ามาเจอ "ไม่มีรายการ" ทุกแท็บ. ครบ 3 สถานะ (จัดแล้ว 4 / รอจัด 2 / ยกเลิก 1)
  ⚠️ สร้างวันที่ด้วย local getFullYear/getMonth/getDate **ห้ามใช้ `toISOString()`** —
  TZ ไทย +07 ทำให้เที่ยงคืนตามเครื่องกลายเป็นวันก่อนหน้าใน UTC แล้ว `date` กับ
  `day_of_week` หลุดกันคนละวัน

---

## Architecture

```
Browser (SPA: index.html)
   │
   │  fetch POST /api/gas/<fnName>
   │  body: { args: [...] }
   │  Authorization: Bearer <jwt>
   ▼
Express (server.js)
   ├─ routes/gas.js     →  handlers map { fnName: (args, user) => ... }
   │                       JWT verify (skip PUBLIC_FNS: checkLogin, getSystemConfig)
   ├─ routes/assets.js  →  static-like asset routing
   └─ functions/*.js    →  business logic (PostgreSQL via lib/db.js)
                            │
                            ▼
                       Railway PostgreSQL
```

**gas-shim.js** (`public/gas-shim.js`) — แทน `google.script.run`. ทุก call:
```js
google.script.run.withSuccessHandler(cb).fnName(a, b, c);
// → fetch('/api/gas/fnName', { method:'POST', body: JSON.stringify({args:[a,b,c]}) })
// → server response: { __result: ... }  หรือ  { __error: '...' }
// → ถ้า fnName === 'checkLogin' && status === 'success' → response มี __jwt → save
```

### ⚠️ `<script>` ในไฟล์ `Page_*.html` ไม่ทำงาน

`loadPage` → `getPage` (อ่านไฟล์จาก `src/`) → `setupPageContent` เอา HTML ยัดเข้า
`#page-content` ด้วย **`innerHTML`** และตามสเปก HTML **สคริปต์ที่ถูกแทรกด้วย innerHTML
เบราว์เซอร์จะไม่รัน** (ยืนยันแล้วด้วย `chrome --headless --dump-dom`)

- โค้ดของหน้าต้องอยู่ใน `Scripts_*.html` ซึ่งเสิร์ฟผ่าน `/api/assets/script/<ชื่อ>`
  แล้วเรียกตัวเริ่มหน้าจากรายการ `if (pageName === ...)` ใน `setupPageContent`
- เคยหลุดจริง **ทั้งฟีเจอร์**: `Page_Student_Clubs.html` เขียนโค้ดทั้งหน้าไว้ใน `<script>`
  ท้ายไฟล์ → ทุกฟังก์ชันไม่มีอยู่จริง ปุ่มทุกปุ่มเป็น ReferenceError หน้าไม่โหลดข้อมูลเลย
  · `Page_Admin_Users.html` ผูก listener ของแท็บ "ครูที่ปรึกษาประจำชั้น" ไว้ในนั้นเหมือนกัน
  แท็บที่เป็น**ที่เดียวในระบบที่ตั้งครูที่ปรึกษาได้**จึงกดแล้วตารางว่างตลอด
- `test/student_clubs.test.js` ล็อกไว้แล้วว่า `Page_*.html` ต้องไม่มี `<script>` เลย
  และทุกฟังก์ชันที่ `onclick` ในหน้าเรียก ต้องหาเจอใน `Scripts_*.html`
- ⚠️ ไฟล์หน้าต้อง**ไม่ว่างเปล่า** — `loadPage` ถือว่าเนื้อหาว่าง = โหลดไม่สำเร็จ แล้วเด้ง alert
  (`Page_Admin_Timetable_Overview.html` ที่เหลือแค่ตัวเปลี่ยนเส้นทางจึงต้องมี markup ค้างไว้)
- ⚠️ **ชื่อฟังก์ชันใน `setupPageContent` ผิดหรือไม่มีอยู่ = เปิดหน้านั้นแล้ว throw ทันที**
  แล้วบรรทัดที่เหลือในฟังก์ชันไม่ถูกรันต่อ · เคยหลุด `initGradeSummaryPage()` ที่ไม่มีใคร
  เขียนไว้เลย · `test/client_guards.test.js` ตรวจให้แล้วว่าทุกตัวเริ่มหน้ามีฟังก์ชันจริง
  และทุกหน้าที่ถูกอ้างถึงมีไฟล์อยู่จริง

### กลับไปหน้าล่าสุด — ต้องเป็นหน้าล่าสุด **ของคนเดียวกัน**

`loadPage` จด `pssms_last_page` + **`pssms_last_page_user`** คู่กันเสมอ และ `renderApp`
จะพากลับไปก็ต่อเมื่อ id ตรงกับคนที่เพิ่งล็อกอิน ไม่ตรง = ล้างคีย์แล้วไปหน้าเริ่มต้นของ role

⚠️ `logout()` ล้างคีย์ให้อยู่แล้ว **แต่คนไม่ได้กดออกจากระบบทุกครั้ง** — ปิดเบราว์เซอร์,
token หมดอายุ, สลับบัญชีจาก dropdown บัญชีที่บันทึกไว้ · เครื่องที่โรงเรียนใช้ร่วมกัน
นักเรียนที่ล็อกอินต่อจากครูจึงเคยถูกพาไปหน้างานสารบรรณของครู แล้วเจอ error สิทธิ์
เต็มหน้าจอ ทั้งที่เมนูตัวเองไม่มีหน้านั้น

### ปัดเปิด/ปิดเมนูข้างบนมือถือและ iPad

`_installSidebarSwipe()` (`Scripts_Core.html` ถัดจาก `setSidebarOpen`) — จอ ≤1024px
ปัดจากขอบซ้าย (40px แรก) ไปขวา ≥60px = เปิดเมนู · เมนูเปิดอยู่ปัดไปซ้าย = ปิด
· ⚠️ **ห้ามทำงานบน desktop** — ที่นั่น `#sidebar.active` แปลว่า *ย่อ* เมนู (กลับกับจอเล็ก)
· listener passive ทั้งหมด ไม่ preventDefault · ไม่แย่งท่าจากตารางที่เลื่อนแนวนอนไปแล้ว
(`scrollLeft > 0`) · canvas ช่องเซ็นชื่อ · ตอนมีโมดัลเปิด · iOS เอาท่าไปเอง = `touchcancel`
· เทส `test/sidebar_swipe_client.test.js`

### `safeRun` ยิงซ้ำเฉพาะตอนเชื่อมต่อไม่ได้

`gas-shim.js` ติดธง **`err.serverError = true`** ให้ทุก error ที่มาจาก `__error`
(เซิร์ฟเวอร์ตอบแล้ว) ส่วน error ระดับ transport ไม่มีธงนี้ · `safeRun` ยิงซ้ำเฉพาะตัวที่
ไม่มีธง

⚠️ ของเดิมยิงซ้ำ 3 รอบทุกชนิด error พร้อมขึ้น toast "สัญญาณขัดข้อง กำลังส่งข้อมูลใหม่…"
ให้กับ error เรื่องสิทธิ์ — ผิดสองชั้น: บอกสาเหตุผิด และ**ยิง write function ที่ล้มไปแล้ว
ซ้ำอีกสองครั้ง** · จบรอบแล้วยัง fail ก็ขึ้น `alert()` ซึ่งเป็น native dialog ที่บล็อก JS
ทั้งหน้าจนกว่าคนจะกดปิด (ตอนนี้ใช้ `showToast` พร้อมข้อความจริงจากเซิร์ฟเวอร์)

---

## โครงสร้างไฟล์

```
web/
├── server.js                    Express bootstrap + route `/manual` (คู่มือโรงเรียน)
├── .env                         secrets (gitignored)
├── lib/
│   ├── db.js                    PostgreSQL pool + query() helper (max:20, idleTimeout:30s)
│   ├── cache.js                 in-memory TTL cache (get/set/del)
│   ├── permissions.js           ตรวจสิทธิ์รายแถว/รายวิชา — ใช้ทุกที่ที่เขียนข้อมูล
│   ├── schoolDate.js            ⭐ "วันนี้" ตามเวลาไทย — ห้ามใช้ toISOString()/getDay() เอง
│   ├── sessionCalendar.js       คาบที่ควรสอน (ไม่แตะ DB) ใช้ร่วม massive grid + กระดานครู
│   ├── importSpec.js            ⭐ คอลัมน์ไฟล์นำเข้า (ไม่แตะ DB) — backend ตรวจ +
│   │                              หน้าเว็บ parse + สร้างแม่แบบ ผ่าน getImportSpec
│   ├── subjectGroup.js          subject_code → กลุ่มสาระ · isHomeroomSubject()
│   ├── appInfo.js               เวอร์ชัน/build ของ deployment (ไม่มีข้อมูลโรงเรียน)
│   ├── devLock.js               กันสอง process แตะ DB dev พร้อมกัน (seed + เทส)
│   ├── manual.js                คู่มือโรงเรียน — เรนเดอร์ docs/school-onboarding.md
│   │                              เป็นหน้าเว็บที่ GET /manual (ไม่แตะ DB · เปิดสาธารณะ)
│   ├── storage/                 ที่เก็บไฟล์ เลือก driver ด้วย STORAGE_DRIVER
│   │   ├── index.js             เลือก driver + interface ที่ทั้งสองต้องมี
│   │   ├── disk.js              เขียนดิสก์ (dev/เทสต์)
│   │   ├── s3.js                S3-compatible (production, Cloudflare R2)
│   │   └── types.js             allowlist ชนิดไฟล์ + magic bytes
│   └── sheets.js                legacy Google Sheets client (migration only)
├── middleware/                  auth + logging (loaded by routes)
├── routes/
│   ├── gas.js                   handlers map + JWT verify + dispatcher
│   ├── media.js                 ⭐ REST endpoints ตัวเดียวของ repo — อัปโหลดไฟล์
│   │                              (binary ไป REST, ที่เหลือไป /api/gas)
│   └── assets.js                non-GAS-style routes
│                                (`/manual` กับ `/api/app-info` อยู่ใน server.js ไม่ใช่ที่นี่)
├── functions/                   one file per logical domain
│   ├── autoMs.js               ⭐ มส. อัตโนมัติจากเวลาเรียน — กติกา "ใครชนะใคร"
│   │                              อยู่ที่นี่ที่เดียว (hook ตอนเช็คชื่อ + backfill ใช้ร่วมกัน)
│   ├── attendanceReport.js      ⭐ shared formula: getSemesterReport,
│   │                              getAllSubjectsReport, getTeacherAtRiskDashboard
│   ├── attendance.js            saveAttendanceBatch, lesson record, grids
│   ├── scores.js                ปพ.5: getSubjectConfig, saveAllInOneWithConfig,
│   │                              getAllInOneScoreGridData
│   ├── users.js                 addUser, editUser, deleteUser, importCSV
│   ├── students.js              getStudentsByClass (3-tier historical fallback)
│   ├── clubs_write.js           createClub, updateClub, register, unregister
│   ├── timetable.js / timetable_admin.js
│   ├── leave.js / getLeaveBundle.js
│   ├── morning.js               กิจกรรมหน้าเสาธง
│   ├── sarabun.js               สารบรรณ
│   ├── budget.js                งบประมาณ
│   ├── lesson_records.js        detailed lesson records
│   ├── config.js                system config + calendar
│   ├── getTeacherDashboardBundle.js  parallel sections
│   ├── getAdminDashboardBundle.js
│   ├── setupChecklist.js        รายการตั้งค่าเริ่มต้นของโรงเรียนใหม่ (อ่านสถานะจาก DB)
│   ├── problemReports.js        แจ้งปัญหา — ส่งต่อไปหลังบ้านกลาง ไม่เก็บไฟล์ไว้ที่โรงเรียน
│   ├── studentWatch.js          ⭐ ติดตามนักเรียน — classify() 4 อาการ อยู่ที่นี่ที่เดียว
│   ├── teacherProgressBoard.js  กระดานติดตามงานครู (**พักไว้ ติดป้ายกำลังพัฒนา**)
│   ├── substituteAuto.js        จัดสอนแทนอัตโนมัติ (preview / apply)
│   ├── mediaCards.js            สื่อการสอน
│   ├── savings.js               ระบบออมเงิน
│   ├── missing.js               catch-all สำหรับ functions เล็ก ๆ เยอะ
│   │                              (risk dashboards, club admin, promote, etc.)
│   └── ... (อื่น ๆ ตามชื่อ)
├── public/
│   ├── index.html               SPA shell (compiled from GAS HTML)
│   └── gas-shim.js              google.script.run polyfill
└── db/
    ├── schema.sql               schema เต็มปัจจุบัน — DB ใหม่สร้างจากไฟล์นี้
    │                              ⚠️ เขียน migration แล้วต้องแก้ที่นี่ให้ตรงกันเสมอ
    ├── migrate.js               ตัวรัน migration (เรียกตอน boot จาก server.js)
    ├── migrations/              ส่วนต่างเรียงตามวันที่
    ├── seed-dev.js              ข้อมูลปลอมสำหรับ dev/เทสต์ (ชื่อมีคำว่า "ทดสอบ")
    └── seed-demo.js             ข้อมูลสำหรับถ่ายภาพลงเว็บขาย (ชื่อสมจริงแต่สมมติ)
```

**repo ที่เกี่ยวข้อง**: `pssms-site` — เว็บขายที่ `pssms.app` (Cloudflare Workers + D1)
แยก repo โดยตั้งใจ เพราะ push `main` ที่นี่ = deploy production ทันที
การแก้คำโฆษณาไม่ควร restart ระบบที่ครูกำลังเช็คชื่ออยู่

---

## PostgreSQL Schema

PK ที่ระบุคือ composite/primary keys ที่สำคัญต่อ `ON CONFLICT`.

### Indexes (non-PK)

| Table | Index | Columns |
|---|---|---|
| `attendance` | `idx_attendance_date` | `date` |
| `attendance` | `idx_attendance_session` | `session_id` |
| `attendance` | `idx_attendance_student` | `student_id` |
| `attendance` | `idx_attendance_teacher` | `teacher_id` |
| `attendance` | `idx_attendance_composite` | `(teacher_id, subject_code, class, term, year)` |
| `morning_activity` | `idx_morning_teacher_class` | `(teacher_id, class, term, year)` |
| `timetable` | `idx_timetable_teacher` | `teacher_id` |
| `timetable` | `idx_timetable_day` | `day` |
| `timetable` | `idx_timetable_teacher_day` | `(teacher_id, day, term, year)` |
| `score_database` | `idx_score_subject` | `subject_code` |
| `score_database` | `idx_score_student_subject` | `(student_id, subject_code, term, year)` |
| `substitute_assignments` | `idx_sub_date` | `date` |
| `substitute_assignments` | `idx_sub_teacher` | `teacher_id` |
| `users` | `idx_users_student_year` | `(year, status)` WHERE UPPER(role)='STUDENT' |

### Auth & users

**เลขที่ประจำห้อง:** `users.student_no` เป็นจำนวนเต็มบวก (ไม่เกิน 2147483647)
ไม่ใช่รหัสนักเรียน. ผู้ที่ยังไม่กำหนดใช้ค่าเริ่มต้นจากลำดับรหัสนักเรียนแบบเดิม (ข้อความ
เช่น `'10'` ก่อน `'2'`) โดยจองเลขที่ที่กำหนดเองไว้ก่อน ไม่ให้เลขที่แสดงซ้ำกัน.
Migration `2026-10-26-student-number.sql` เติมทะเบียนเดิมแล้วเก็บไว้คงที่;
unique index `users_student_no_unique` กันซ้ำในห้องเรียน/ปีเดียวกัน (normalize ห้อง
แบบเดียวกับ `getStudentsByClass`). คอลัมน์ nullable รองรับ staff/ข้อมูลทะเบียนที่ไม่มีห้องหรือปี.

- `addUser([form])` / `editUser([form])` รับ `form.studentNo` เพิ่ม; `''`/`null` ให้ระบบ
  เลือกเลขที่ว่าง. ไม่ส่ง field = คงค่าเดิมเมื่อห้อง/ปีเดิม; เมื่อเปลี่ยนห้องหรือปีใช้ค่าเริ่มต้น
  ของทะเบียนใหม่. เพิ่มคนรหัสน้อยกว่าทีหลังไม่ทำให้เลขที่ที่บันทึกไว้เลื่อน.
  ปีของ edit ที่ไม่ส่งมาคงปีเดิม. บทบาทที่ไม่ใช่นักเรียนไม่ใช้เลขที่.
- `importStudentCSV([rows])` รับ optional `studentNo` (หัวตาราง **เลขที่**): ไม่มีคอลัมน์
  ต่างจากมีคอลัมน์แต่ช่องว่าง. `prepareRows` ต้องรักษาความต่างนี้ ไม่เติมคีย์ที่ไม่ได้ส่ง.
  normalize `'02'` เป็น `'2'` และตรวจช่วงก่อนตรวจเลขที่ซ้ำในไฟล์; ปีมาจาก active เหมือนเดิม.
  `writeRegistrations` ตรวจผลลัพธ์ทั้ง batch เทียบ DB แล้วเขียนใน transaction เดียว
  (ล็อก users); สลับเลขที่/ย้ายห้องพร้อมกันได้ ไม่มีการเขียนบางส่วนเมื่อชนเลขที่.
  ห้ามรหัสนักเรียนในไฟล์ไปทับบัญชีบุคลากร.
- `getAllUsers`, `getStudentsByClass`, `getStudentsByClub` คง array ช่อง **0–7** เดิม
  แล้วเพิ่ม **[8] = เลขที่ที่กำหนดหรือค่าเริ่มต้นตามรหัสเดิม**.
  `lib/studentRoster.js` เป็น helper ฝั่ง server สำหรับ validate/เติมค่าเริ่มต้น/เรียงรายชื่อ
  (ห้อง → เลขที่แบบตัวเลข → รหัสนักเรียน). คะแนน/การประเมินยังผูก **รหัสนักเรียนดิบ**.
- `getAllInOneScoreGridData([subjectCode,className,term,year])` ต้องส่งปีที่ขอให้ roster
  รวมถึงชุมนุม; รายชื่อ ปพ.5 ย้อนหลังห้ามยืมเลขที่ปัจจุบันมาใช้.
- ทุกการเปลี่ยนห้อง/ปีผ่าน add/edit/import เก็บแถวเดิมรวม `student_no` ใน
  `user_history` action `student_roster`; การเลื่อนชั้นใช้ action `promote` เดิมและกำหนด
  ค่าเริ่มต้นของปีใหม่ โดยเก็บเลขที่เดิมไว้ใน snapshot. อ่าน/เขียนทะเบียนภายใต้ lock เดียวกัน
  รวมถึงตอนเลื่อนชั้น เพื่อไม่ใช้ snapshot ที่เก่ากว่าการแก้ไขที่เพิ่งบันทึก.
  รายชื่อปีก่อนรวมทะเบียนที่ยังอยู่ปีเดิมกับ snapshot ล่าสุดต่อรหัสนักเรียน
  ไม่ใช่ใช้ snapshot เฉพาะเมื่อทั้งห้องว่าง. fallback จาก attendance ที่ไม่มี snapshot
  ใช้ค่าเริ่มต้นตามลำดับรหัสของรายชื่อในปีนั้น ไม่ยืมเลขที่ปัจจุบันมาใส่.
  ค่าเริ่มต้นนี้เป็นลำดับเดิมของระบบ ไม่ได้อ้างว่าโรงเรียนเคยกำหนดเลขที่นั้นเอง.
- หน้าเว็บใช้ `compareStudentRows` / `studentNoLabel` (`Scripts_Core.html`) ร่วมกันใน
  ทะเบียนนักเรียน ตารางคะแนน การประเมิน ส่งออก SGS และ payload ปพ.5 ใช้เลขที่จาก server.
  Admin กรอกช่อง **เลขที่ประจำห้อง** เฉพาะนักเรียน; เว้นว่างให้ server กำหนดเลขที่ว่าง
  อัตโนมัติ ส่วน staff ไม่ส่งค่า. ไม่มีการสร้างเลขที่ใหม่จากลำดับแถวที่แสดงหรือกรองอยู่.
- บันทึกทะเบียนแล้วล้าง cache `all_users*` และ `students_*` ทันที; อย่าล้างแค่
  `all_users_admin` เพราะ Management ใช้ key `all_users_management`.

| Table | Cols | PK / Note |
|---|---|---|
| `users` | username, password, full_name, role, department, email, year, status, student_no | PK `username`. role: Student/Teacher/Admin/Executive. Promote update in-place |
| `user_history` | id, username, action, changed_by, old_data jsonb, new_data jsonb, timestamp | audit log + snapshot ก่อน promote |
| `system_settings` | key, subkey, value, ... | active term/year, TermData rows |

`getSystemConfig` คืน `termStart`/`termEnd` ของเทอมปัจจุบัน และ
`termHistory["เทอม_ปี"] = { start, end }` จาก `TermData` ทุกแถว (วันที่ ค.ศ.).
หน้าตั้งค่าจึงดึงช่วงวันที่ที่บันทึกไว้กลับมาได้เมื่อสลับภาคเรียนหรือปีการศึกษา.

### Curriculum / Timetable
| Table | Cols | Note |
|---|---|---|
| `timetable` | id, subject_code, subject_name, level, room, location, teacher_id, day, period, term, year | level/room แยก (level เช่น `ม.4`, room=`1` → combined `ม.4/1`) |
| `curriculum` | id, subject_code, subject_type, standard_code, description, eval_type | คลังตัวชี้วัด/ผลการเรียนรู้ · **UNIQUE `(subject_code, standard_code)`** — `ON CONFLICT` ทั้ง 3 ที่พึ่งตัวนี้ |
| `substitute_assignments` | substitute teacher slots |

**HR timetable:** `setHomeroomTeacher` / `setAllHomeroomTeachers` insert **5 rows** ต่อ teacher+class (จันทร์–ศุกร์, period `'0'`) เพื่อให้ HR ขึ้น dropdown ทุกวันทำการ. ห้าม insert เฉพาะวันจันทร์ — HR จะหายไปวันอื่น.

`setAllHomeroomTeachers` ตรวจทั้งชุดก่อนเขียน: ระดับชั้น/ห้องต้องครบ มีครูอย่างน้อย 1 คน
และห้ามห้องเรียนซ้ำ (ครูร่วมอยู่ในแถวเดียวกัน) — เดิมแถวห้องซ้ำจะลบครูของแถวก่อนหน้า
แล้วแจ้งจำนวนแถวที่ส่งมาเป็นจำนวนห้องสำเร็จ ทำให้บันทึก 6 แถวแต่โหลดกลับเหลือ 3 ห้องได้.
หน้าเว็บตรวจทุกแถวก่อนส่งด้วยกติกาเดียวกัน แจ้งเลขแถว/ห้องเรียนที่ต้องแก้ และเก็บรายการ
ที่กรอกไว้เมื่อข้อมูลไม่ผ่านหรือบันทึกไม่สำเร็จ — ห้ามข้ามแถวที่กรอกไม่ครบแล้วบันทึกเฉพาะส่วนที่เหลือ.

### Attendance
| Table | Cols | Note |
|---|---|---|
| `attendance` | id, timestamp, date, term, year, subject_code, subject_name, class, period, student_id, student_name, status, teacher_id, session_id | `class` = combined `ม.X/Y` |
| `academic_records` | บันทึกการสอน (present/absent/leave counts) |
| `detailed_lesson_records` | บันทึกหลังสอนละเอียด |
| `morning_activity` | กิจกรรมหน้าเสาธง |

### Scores (ปพ.5)
| Table | Cols | PK |
|---|---|---|
| `subject_config` | subject_id, subject_code, class_name, term, year, score_ratio, indicators_json, teacher_id, **exam_indicators_json** | PK `(subject_code, class_name, term, year)` |
| `score_database` | uid, student_id, subject_code, indicator_id, **score TEXT**, term, year | PK `(student_id, subject_code, indicator_id, term, year)` — `score` เป็น TEXT เพราะ remark indicator เก็บ `'-'`/`'ร'`/`'มส'` |
| `score_history` | id, timestamp, teacher_id, student_id, subject_code, indicator_id, **old_score TEXT, new_score TEXT**, term, year | audit log, scores เป็น TEXT |
| `qualitative_assess` | student_id, subject_code, term, year, **char1-4, char_total, char_grade, read1-4, read_total, read_grade, comp** | PK `(student_id, subject_code, term, year)` |
| `grade_summary` | student_id, subject_code, total_score, grade, remedial_status, attendance_percent, term, year, **ms_source** | ใช้สำหรับ grade-based risk card (0, ร, มส.) · `ms_source='auto'` = ระบบเติม มส. ให้จากเวลาเรียน <80% (ถอนคืนเองได้) · `'final'` = ครูกด "สรุปเกรดส่งรายงาน" (`functions/finalGrades.js`) autosave ห้ามลบ · NULL = autosave ของ ปพ.5 เขียน ระบบห้ามแตะ (`db/migrations/2026-09-16-grade-summary-ms-source.sql`) |
| `print_config` | header config สำหรับพิมพ์ ปพ.5 — `sys_data` (jsonb) เก็บ `school_name` `school_address` `principal_name` `measure_head` `head_*` กรอกจากการ์ด "ส่วนจัดการของผู้ดูแลระบบ" บนหน้า `Page_Score_Entry` · ⚠️ **`savePrintConfigData` เขียน `sys_data` ทับทั้งก้อน ไม่ได้ merge** ฟิลด์ที่ฟอร์มไม่ส่งมาหายทันทีที่กดบันทึก เพิ่มฟิลด์ใหม่ต้องแตะ 3 ที่: markup, ตัวโหลด, `sysObj` ตอน save (เทส `test/print_config.test.js`) |

### Clubs

ตารางชุมนุมสร้างและอัปเดตอัตโนมัติตอนเริ่มระบบ จึงไม่มีปุ่มสร้างฐานข้อมูลบนหน้าจัดการชุมนุม.

`adminAddMember(clubId, studentId)` ตรวจสมาชิกซ้ำเฉพาะ **เทอม/ปีของชุมนุมปลายทาง**:
ประวัติเทอมก่อนต้องไม่กันลงเทอมใหม่. `already` ใช้เฉพาะอยู่ชุมนุมเดิมเทอมเดียวกัน;
ถ้าอยู่ชุมนุมอื่นในเทอมนั้นต้องแจ้งข้อผิดพลาด. เพิ่ม/ลบสมาชิกหรือลบชุมนุมต้องล้าง
cache `clubs_<term>_<year>` ไม่ใช่ `clubs_all`. สร้าง/แก้ชุมนุมและรายชื่อครูที่ปรึกษา
ต้องเขียนใน transaction เดียว เพื่อให้บันทึกไม่ครบแล้วไม่ค้างข้อมูลบางส่วน.
ตัวเลือกเพิ่มสมาชิกไม่แสดงนักเรียนสถานะ `แขวนลอย` หรือ `จบการศึกษา` และ
`adminAddMember` ต้องตรวจสถานะซ้ำก่อนเขียน เพื่อกันข้อมูลหน้าจอที่ค้างอยู่.
กติกานี้ไม่ลบสมาชิกหรือประวัติชุมนุมที่บันทึกไว้แล้ว.
| Table | Cols | PK |
|---|---|---|
| `clubs` | club_id, club_name, description, capacity, term, year, status, created_at, updated_at | PK `club_id`. clubId format `CLUB${Date.now()}` |
| `club_advisors` | club_id, teacher_id, teacher_name, role, term, year | many-to-many |
| `club_members` | 1 student : 1 club : 1 term |

หน้าจัดการชุมนุมต้องรอรายชื่อนักเรียน/ครูจาก API แล้วเติมตัวเลือกซ้ำเมื่อโหลดสำเร็จ
แม้เปิดหน้าต่างก่อน API ตอบ; โหลดล้มเหลวให้ลองใหม่ได้. บันทึกล้มเหลวต้องคืนปุ่มให้กดซ้ำ
และคงค่าที่กรอกไว้. ตัวเลือกชุมนุมของครูใช้ `_tcMyClubs` โดยตรง (ประกาศ `let`
จึงไม่มี `window._tcMyClubs`).

### Other
| Table | Note |
|---|---|
| `leave_records` | การลา (request_date, status, admin_comment) |
| `sarabun` | ทะเบียนสารบรรณ |
| `budgets` | งบประมาณ — PK `project_id`, มี `created_by` (JWT id ของคนสร้าง) |
| `calendar_events` | ปฏิทินกิจกรรม |
| `usage_analytics_daily` | ตัวนับการใช้งานรวมรายวัน ไม่มีชื่อ/รหัสผู้ใช้/นักเรียน/วิชา/ห้อง/คะแนน/IP/path/UA · ส่ง cumulative ไปส่วนกลางด้วย max-upsert |
| `maintenance` | บำรุงรักษา |
| `notifications` | การแจ้งเตือนในแอปรายบุคลากร · `user_id` = username ตัวพิมพ์เล็ก ไม่มี FK · เก็บ 90 วัน |
| `problem_reports` | คำแจ้งปัญหาที่ส่งออกไปหลังบ้านกลาง — เก็บไว้เป็น**หลักฐานการส่ง** ไม่ใช่กล่องข้อความของโรงเรียน · `delivery_status` มีแค่ `pending` / `delivered` |


การนำเข้าปฏิทิน CSV รวมรายการชื่อ รายละเอียด และสีเดียวกันที่วันต่อเนื่องหรือช่วงทับกัน
เป็นช่วงเดียวก่อนบันทึก (เรียงวันให้เอง ไม่รวมข้ามวันที่เว้นไว้) · CSV/ตัวอย่างนำเข้าใช้วันสิ้นสุด
แบบรวมวันสุดท้าย แต่ `calendar_events.end_date` ของรายการใหม่เก็บวันถัดไปตาม FullCalendar
ซึ่งไม่นับวันสิ้นสุด · `_holidayDates` ใช้ขอบเขตเดียวกัน และรองรับรายการรายวันเก่าที่ `end_date=start_date`
· helper ร่วม `public/calendarImport.js` · เทส `test/calendar_import*.test.js`

### Professional development portfolio

พอร์ตส่วนตัวของ **บุคลากรทุกคน** (ครู + Admin + Executive) — เมนูขึ้นให้ทุก role ที่ไม่ใช่นักเรียน
เมื่อ `PROFESSIONAL_DEVELOPMENT_ENABLED=true` · RPC ในเซ็ต `TEACHER_ONLY` (ชื่อเดิม) ผ่าน `staffOnly()`
· ⚠️ ทุก query กรอง `owner_id = user.id` จาก JWT Admin จึงเห็นแค่พอร์ตตัวเอง **ห้ามเพิ่มทางให้ Admin
เปิดพอร์ตของครูคนอื่น** · ข้อยกเว้นเดียว: `getProfessionalDevelopmentCalendar` (หน้าปฏิทิน) ส่งหัวข้อ/วันเวลา/สถานที่/ชื่อเจ้าของของ**ทุกคน**ให้ Admin/Executive (ผู้ใช้ตัดสิน 2026-12-08) ครูเห็นเฉพาะของตัวเอง ไม่รวม `ยกเลิก`/ถังขยะ · อ่านจากพอร์ตตรง ๆ **ไม่เขียนลง `calendar_events`** (ไม่มีสำเนาให้ค้าง) · วันเวลาแปลงเป็นเวลาไทยฝั่ง SQL · กดกิจกรรมของตัวเอง → `window._pdOpenId` แล้วหน้าพัฒนาวิชาชีพเปิดฟอร์มให้ · ปุ่ม "บันทึกกิจกรรม" ต้องผูกเป็น `function(){_pdSave();}` ไม่ใช่ `_pdSave`
ตรง ๆ (click event จะกลายเป็น `forcedStatus` แล้วทุกกิจกรรมถูกบันทึกเป็น `ร่าง`) · เปิดไฟล์/พิมพ์
ต้องเปิดหน้าต่างก่อนยิง RPC (`_pdOpenPending`) — Safari บล็อก `window.open` หลัง await
· การ์ด "ถ่ายรูปแล้วให้ AI ช่วยกรอก" (`#pdAiPanel`) **แสดงเสมอ** — เมื่อ `getProfessionalDevelopmentOptions().scanEnabled`
เป็น false (ไม่มีทั้ง `OPENAI_API_KEY` และ `PD_AI_SCAN_URL`) ซ่อนเฉพาะ `.pd-ai-only` แล้วหัวการ์ดเปลี่ยนเป็น
"หนังสือเชิญ / คำสั่ง" ช่องข้อความ LINE กับปุ่มเอกสารหลายหน้ายังใช้ได้ — ส่งแค่ true/false ห้ามส่งค่า key
· หน้ารายการเป็น **1 แถว = 1 กิจกรรม** (`_pdCard` → `.pd-item`) กดชื่อ = แก้ไข (`.pd-item-link` ยืด
`::after` คลุมทั้งแถว) ส่งออก/ลบอยู่ในเมนู ⋯ · ชิป ชม./คน/ไฟล์ ขึ้นเฉพาะค่าที่ไม่ใช่ 0 · วันเวลาผ่าน
`_pdRange()` (วันเดียว = ช่วงเวลา, หลายวัน = ช่วงวันที่) ตามเวลาไทยเสมอ · ตัวเลขสรุป `#pdStats`
(`_pdRenderStats`) คิดจากรายการที่โหลดแล้ว ชั่วโมงนับเฉพาะ `เสร็จสิ้น` · ชิปสถานะ `#pdStatusChips`
เขียนค่าลง `#pdStatusFilter` ที่ซ่อนอยู่ — ตัวกรองจริงยังอ่านจาก select ตัวนั้น · ⚠️ เมนู ⋯ ต้องมี
`.pd-item-actions:has(.dropdown-menu.show)` ยก z-index ไม่งั้นปุ่ม ⋯ ของแถวถัดไปทับเมนู
· **ถ่ายเอกสารหลายหน้า → PDF** (`pdOpenDocScan`) ทำในเบราว์เซอร์ล้วนด้วย `public/docScan.js`
(ไม่มี library: หาขอบกระดาษด้วย Otsu + ก้อนสว่างใหญ่สุด → warp homography → ปรับพื้นหลังให้ขาว
→ ประกอบ PDF จาก JPEG เอง) ได้ไฟล์ PDF เดียวต่อชุด นับเป็น 1 ไฟล์ · หาขอบไม่เจอ = ใช้ทั้งภาพ + ป้ายเตือน
ให้ครูลากมุมเอง · ⚠️ overlay `.pd-ds` ต้องต่อไว้**ใน** `#pdFormModal` ไม่ใช่ `body` ไม่งั้น focus trap
ของ bootstrap แย่งโฟกัสช่องชื่อไฟล์ · ติ๊กให้ AI อ่านด้วย → PDF ≤10MB ส่งเข้า `_pdScan` ต่อ (ใหญ่กว่านั้นสร้างใหม่ที่ 1600px)
· ส่วนไฟล์แนบมีปุ่ม **สแกนหลายหน้า → PDF** (`#pdAttachScanBtn` → `pdOpenDocScan(false)`) ตัวสแกนตัวเดียวกัน แต่ไม่มีช่องติ๊กให้ AI อ่าน (เกียรติบัตร/หลักฐาน ไม่ใช่ต้นเรื่อง) · ปิดตามกับ `uploadEnabled`
· **ข้อความ/ลิงก์จาก LINE อยู่ในการ์ด AI ใบเดียวกัน ไม่มีหัวข้อแยก** (ผู้ใช้ขอ 2026-12-09): เก็บที่ `source_note` (≤8000 ตัว) + ปุ่มถ่ายคำสั่งหลายหน้า (PDF ไปรวมกับไฟล์แนบ ตารางไฟล์ไม่มีชนิดแยก) ลิงก์ในนั้นขึ้นเป็นปุ่มกดด้วย
`createElement` ล้วน · `scanProfessionalDevelopmentText([text])` (TEACHER_ONLY, ไม่อยู่ใน READONLY_ALLOWED)
ส่งข้อความเป็น `input_text` ให้ OpenAI กรอกฟอร์ม — **AI ไม่เปิดลิงก์** · `textScanEnabled` = มี `OPENAI_API_KEY` เท่านั้น
· **ประเภทกิจกรรม** (`TYPES`): อบรม สัมมนา ประชุม ไปราชการ ศึกษาดูงาน กิจกรรม — เพิ่มต้องแก้ `TYPES`, `<option>` ของ `#pdType`/`#pdTypeFilter` และ CHECK `activity_type` (migration + `schema.sql`) พร้อมกัน
· รุ่น AI = `PD_AI_MODEL` หรือ `gpt-6.1-terra` เมื่อเว้นว่าง · `gpt-5-mini` ถูก OpenAI ปิด 11 ธ.ค. 2026 ค่าที่ยังค้างอยู่ใน env ถูกข้ามไปใช้ตัวแทน (`scanModel()`)
· **ลิงก์หลักฐาน** อยู่ในส่วนเกียรติบัตร/หลักฐานคู่กับไฟล์: `evidence_links JSONB` = `[{url,label}]` (API `evidenceLinks`) บันทึกไปกับฟอร์มทั้งก้อน ไม่ใช่ทันทีแบบไฟล์ จึงใช้ได้แม้ไม่ได้เปิดที่เก็บไฟล์
· ⚠️ **ไม่ส่ง field มา = คงค่าเดิม** (หน้าเว็บที่เปิดค้างก่อนอัปเดตต้องไม่ล้างลิงก์) ส่ง `[]` = ล้าง · รับเฉพาะ http/https ไม่มี user:pass ในลิงก์ ≤2000 ตัว ≤20 ลิงก์ ไม่มี scheme เติม `https://` ให้
· กติกาตรวจมีสองที่ต้องตรงกัน: `evidenceLinks()` ฝั่ง server กับ `_pdNormalizeLink()` ฝั่งหน้าเว็บ (เทส client เทียบให้) · `_pdRefreshDetail` ห้ามแตะ `PD_STATE.links` ไม่งั้นลบไฟล์กลางคันแล้วลิงก์ที่ยังไม่บันทึกหาย
· **รูป HEIC จาก iPhone** (`_pdToJpegIfHeic`): ช่องเลือกไฟล์รับ `.heic` แล้วแปลงเป็น JPEG ในเบราว์เซอร์ก่อนสแกน/แนบ/ใส่ตัวสแกนหลายหน้า — server ยังรับแค่ jpg/png/webp/pdf · Safari ถอด HEIC ได้ Chrome/Edge ส่วนใหญ่ไม่ได้ → ขึ้นข้อความบอกทางออก (ไม่ส่งไฟล์ที่อ่านไม่ได้ขึ้นไป) · ถ่ายจากกล้อง/คลังรูปบน iPhone ได้ JPEG อยู่แล้ว ปัญหาเกิดตอนส่งไฟล์ .HEIC เข้าเครื่องคอมแล้วเลือกจากไฟล์
· **เลขไทย** (๐–๙): prompt สั่งให้แปลงทีละหลักและระวังเลขหน้าตาคล้าย · ข้อความจาก LINE แปลงเป็นเลขอารบิกก่อนส่ง AI
(`source_note` ที่เก็บยังเป็นต้นฉบับ) · `normalizedScanDate` รับเลขไทย / ชื่อเดือนไทย / พ.ศ. 2 หลักได้ด้วย ·
เอกสารบอกแค่วันที่ = ใส่ 08:30 (เริ่ม) / 16:30 (สิ้นสุด) พร้อมคำเตือน **ไม่ใช่ 00:00** (เดิมวันสิ้นสุดกลายเป็นเที่ยงคืนต้นวันสุดท้าย)

| Table | Note |
|---|---|
| `professional_development_activities` | บันทึกพัฒนาวิชาชีพส่วนตัวของครู · `owner_id` เป็น snapshot id ไม่มี FK · soft delete ด้วย `deleted_at` และกู้ได้ 30 วัน |
| `professional_development_participants` | ผู้ร่วม teacher/student/external · `label`/`class_name` เก็บ snapshot ตอนบันทึก |
| `professional_development_attachments` | metadata ไฟล์ใน object storage · ต้องลบ storage สำเร็จก่อน purge แถวกิจกรรม |
| `professional_development_notifications` | เตือน follow-up หลังจบ 2 วัน เฉพาะร่างหรือรายการเสร็จสิ้นที่ยังไม่มีรายละเอียด |

`saveProfessionalDevelopmentActivity([payload], user)` บันทึก activity + participants
ใน transaction เดียวกัน; ตอน update ล็อกแถวด้วย `FOR UPDATE`.
ถ้า `hours` ว่าง/null และมีเวลาเริ่มกับสิ้นสุด ระบบคำนวณชั่วโมงจาก instant หลังแปล
`datetime-local` เป็นเวลาไทยแล้วและปัด 2 ตำแหน่ง; ค่าที่ครูกรอกเองมีลำดับสูงกว่า
เพื่อให้หักเวลาพักได้. RPC อ่าน
`getProfessionalDevelopmentActivities`, `getProfessionalDevelopmentActivity`,
`getDeletedProfessionalDevelopmentActivities`, `getProfessionalDevelopmentPeople`,
`getProfessionalDevelopmentFileTicket`, `getProfessionalDevelopmentNotifications` และ
`getProfessionalDevelopmentExport` อยู่ใน `READONLY_ALLOWED`; RPC ที่เขียนทั้งหมดถูกบล็อก.
REST `POST /api/media/professional-development/:id` และ
`POST /api/media/professional-development/scan` ต้องผ่าน licence write guard
**ก่อนรับ body** เสมอ เพราะ scan มีค่าใช้จ่าย.

---

## Function Signature Convention

`gas-shim.js` ส่ง args เป็น array. Backend handlers **destructure**:

```js
async function fnName([arg1, arg2, arg3]) { ... }
```

**ต้องตรงกับลำดับใน frontend call** — `google.script.run.fn(a, b, c)` → `args = [a, b, c]`. Signature mismatch = bug เงียบ ๆ ที่ param shift จนกลายเป็น undefined.

ตัวอย่างที่เคยเจอ:
- `editUser(form)` — 1 object, อย่าใส่ `[username, form]` แยก. `username` อยู่ใน `form.username`
- `getAllInOneScoreGridData(subjectCode, className, term, year)` — 4 args, **ไม่มี** teacherId
- `getSemesterReport(subjectCode, className, term, year)` — 4 args (ไม่ใช่ `(teacherId, term, year)`)
- `createClub(payload)` / `updateClub(payload)` — 1 object, clubId อยู่ใน payload สำหรับ update. createClub generate clubId เสมอ (`CLUB${Date.now()}`)
- `manualCreateAffected(teacherId, startDate, endDate, leaveId)` — **4 args**
  `leaveId` เพิ่มทีหลัง ถ้าไม่ส่ง คาบสอนแทนจะไม่ผูกใบลา แล้วป้ายประเภทการลาหายทั้งหน้า
- `saveStudentRemarkDirectly(studentId, subjectCode, term, year, remark)` — **5 args**
  ลำดับตาม `updateRemarkInstant()` ใน `src/Scripts_Score.html` เคยประกาศ backend เป็น
  `[studentId, remark, term, year]` (4 ตัว) → `remark` รับค่า subjectCode ไป
  ส่วนค่าจริงหล่นหาย. คืน `{success, val}` เพราะ frontend เช็ค `res.success`
  ไม่ใช่ `res.status` (ต่างจาก write function อื่น)
- `finalizeGrades(subjectCode, className, term, year)` — **4 args** ทีละ วิชา×ห้อง
  · `getFinalGradePreview(teacherId, term, year)` — 3 args
- `getTeacherLoad(teacherId, term, year)` — **3 args** · `transferTeacherLoad(payload)` — **1 object**
- `registerToClub(studentId, clubId)` — **2 args** · `unregisterFromClub(studentId)` — **1 arg**
  ชื่อ/ห้อง/เทอม/ปี **ไม่รับจาก client** — ชื่อกับห้องอ่านสดจาก `users` เทอม/ปีจากค่า active
  ตัวตนผ่าน `resolveStudentId` (นักเรียนลงให้ตัวเองเท่านั้น) · เดิม backend รับ 7 ตัว
  แต่หน้าเว็บส่ง 3 (`user.id, clubId, 'self'`) → `clubId` เป็น undefined ทุกครั้ง
  **นักเรียนลงชุมนุมไม่ได้เลยทั้งระบบ** ส่วนตัวยกเลิก DELETE ไม่โดนแถวไหนแล้วคืน success

- `getClubAttendanceSummary(clubId, term, year)` — **3 args** (`TEACHER_OR_ADMIN`)
  คืน **`{sessions: ['YYYY-MM-DD'…], members: [{studentId, studentName, className, present, pct}]}`**
  ไม่ใช่อาร์เรย์ · แถวเช็คชื่อของชุมนุมอยู่ที่ `subject_code='CLUB_<clubId>'` ไม่ใช่ `class`
  · รายชื่อยึดจาก `club_members` เด็กที่ไม่เคยมาต้องขึ้น 0% ไม่ใช่หายไป · ยังไม่มีคาบที่เช็ค
  → `pct: null` (หน้าเว็บแสดง `-`) ไม่ใช่ `0`
  ⚠️ เดิมหน้าเว็บส่ง 5 ตัวโดยมี `user.id` นำหน้า **และ** backend คืนคนละรูป แท็บเช็คชื่อ
  กับสถิติของครูที่ปรึกษาชุมนุมจึงขึ้น "ยังไม่มีข้อมูล" ตลอดแม้เช็คชื่อไปแล้ว

**หา arg mismatch ทั้ง repo ได้ด้วยการนับ** — จำนวน arg ที่หน้าเว็บส่ง (ไล่ chain
`google.script.run` แล้วแยก comma ระดับบนสุด) เทียบกับจำนวนตัวที่ backend destructure
ออกจาก `[...]` · ไม่ตรง = ตัวท้ายเป็น `undefined` หรือค่าเลื่อนตำแหน่ง ไม่มีอะไรฟ้อง

### นำเข้าข้อมูล (import) — `lib/importSpec.js`

คอลัมน์ของไฟล์นำเข้าทั้งสี่ชนิด (`student` / `teacher` / `timetable` / `curriculum`) นิยามไว้**ที่เดียว**
ใน `lib/importSpec.js` (ไม่แตะ DB) แล้วมีผู้ใช้สามราย — ตัวตรวจฝั่ง backend,
ตัว parse หัวตารางฝั่งหน้าเว็บ, และตัวสร้างไฟล์แม่แบบ
สองรายหลังรับ spec ไปเป็น **ข้อมูล** ผ่าน RPC `getImportSpec` (`ADMIN_ONLY` +
`READONLY_ALLOWED`) **ห้ามก๊อปรายชื่อคอลัมน์ไปไว้ใน `src/*.html`** — ไม่มี module system
ก๊อปแล้ว drift เงียบแบบเดียวกับ `lib/subjectGroup.js`

- **`assertRows(rows)` ต้องเรียกเป็นด่านแรกของทุก import** — เดิมทุกตัวคืน
  `{status:'success', message:'นำเข้า 0 รายการ'}` เมื่อ `rows` ไม่ใช่ array ซึ่งเกิดขึ้น
  **ทุกครั้ง** เพราะหน้าเว็บส่ง base64 มา (ซากจากตอนย้ายจาก GAS ที่ backend เป็นคน decode)
  ครูเห็นเครื่องหมายถูกแล้วเชื่อว่านำเข้าแล้ว ทั้งที่ DB ว่างเปล่า · พังเงียบอยู่ 4 ตัว
- **ไม่มีคอลัมน์ เทอม / ปี / รหัสผ่าน โดยตั้งใจ** — เทอมกับปีมาจากค่า active ในระบบเท่านั้น
  (ขอบเขต `DELETE` ตอนนำเข้าตารางสอนขึ้นกับมัน ห้ามให้ช่องใน Excel กำหนด)
  รหัสผ่านตั้งเท่ากับชื่อผู้ใช้ ไฟล์จะได้ไม่มีรหัสผ่านจริงติดไปตอนส่งกันทางไลน์
- **ห้องเรียนกรอกแยก ระดับ + ห้อง** แล้ว `importStudentCSV` ต่อเป็น `ม.1/2` เก็บลง
  `users.department`
- **`errors` ไม่ว่าง = ไม่เขียนอะไรลง DB เลยแม้แต่แถวเดียว** (`assertNoErrors`)
  เลขแถวในข้อความเป็นเลขแถวใน Excel (นับหัวตารางเป็นแถว 1) คนจะได้เปิดไฟล์ไปหาเจอ
- ⚠️ **ชื่อวันในตารางสอนต้องผ่าน `normalizeDay()`** — `timetable.day` เป็น TEXT เปล่า
  กรอก `จ.` หรือ `Monday` ก็ INSERT ผ่าน แต่ `slotsFromRows()` ใน `lib/sessionCalendar.js`
  map ผ่าน `THAI_DOW` แล้ว**ทิ้งแถวที่ไม่ตรงเงียบ ๆ** คาบนั้นหายจากหน้าเช็คชื่อย้อนหลัง
  และกระดานติดตามงานครูทั้งเทอมโดยไม่มี error ให้ใครเห็น
- ⚠️ **`importTimetableCSV` ล้างตารางสอนของเทอม/ปีที่ active ทั้งหมดแล้วใส่ใหม่**
  ส่วนคน (`importStudentCSV` / `importTeacherCSV`) **ทับของเดิม ไม่ลบใคร**
  เหตุผลอยู่ที่ `docs/adr/0003-import-people-upsert-timetable-replace.md`
  หน้าจอต้องบอกจำนวนจริงทั้งสองข้างก่อนกดยืนยัน ไม่ใช่ "ข้อมูลเดิมจะถูกแทนที่" ลอย ๆ
- ⚠️ **ยกเว้นแถวโฮมรูม — `DELETE` ต้องไม่แตะ `subject_code` ที่เป็น `HR` หรือ `-`**
  (`isHomeroomManagedSubject` ใน `lib/subjectGroup.js`) เจ้าของแถวพวกนี้คือแท็บ
  "ครูที่ปรึกษาประจำชั้น" ของหน้าจัดการผู้ใช้งาน ไม่ได้อยู่ในไฟล์ตารางสอนตั้งแต่แรก
  เดิมกวาดไปด้วย = **อัปตารางสอนหนึ่งครั้ง ครูที่ปรึกษาหายทั้งโรงเรียน** โฮมรูมกับ
  กิจกรรมหน้าเสาธงหายตาม โดยผลลัพธ์ยังขึ้นว่า "นำเข้าสำเร็จ"
  · แถวชนิดนี้ที่ติดมาในไฟล์ถูก **ข้าม** (`skippedHomeroom` ในผลลัพธ์) ไม่ใช่บล็อกทั้งไฟล์
  · จำนวน "จะลบ N แถว" บนหน้ายืนยันต้องกรองแถวโฮมรูมออกด้วย ไม่งั้นบอกตัวเลขเกินจริง
  · เลขแถวใน error ยังต้องเป็นเลขแถวใน Excel — กรองแถวทิ้งก่อนแล้วค่อยหา index ไม่ได้
- **กติกาตรวจอยู่ใน spec ในรูปข้อมูล ไม่ใช่โค้ด** — `required` `unique` `pattern`
  `oneOf` `normalize` `keepLeadingZero` `example` · ทั้ง `prepareRows()` ฝั่ง server
  และ `_validateImportRows()` ฝั่งหน้าเว็บเดินตาม field ชุดเดียวกัน เพิ่มกติกาใหม่
  ให้เพิ่มเป็น field ในนี้ อย่าเขียน `if (kind === 'timetable')` เพิ่มทั้งสองฝั่ง
- **หน้าเว็บอ่านไฟล์เอง** (`src/Scripts_Admin.html`): `.xlsx` ผ่าน SheetJS ที่โหลดเฉพาะ
  ตอนใช้ (`_loadXLSX`, pin 0.18.5) · `.csv` ผ่าน `_decodeCsv` ซึ่งลอง UTF-8 แบบ
  `fatal:true` ก่อนแล้วตกไป `windows-874` — **Excel ภาษาไทยบันทึก CSV เป็น TIS-620
  ไม่ใช่ UTF-8** อ่านด้วย UTF-8 ตรง ๆ ได้ภาษาต่างดาวทั้งไฟล์
- โมดัล preview (`_impOpen`) ใช้ร่วมทุกชนิดไฟล์ **สร้าง DOM เองแปะที่ `body`**
  ไม่ฝัง markup ไว้ในไฟล์หน้า เพราะสองหน้าใช้ตัวเดียวกันและ SPA สลับหน้าแล้ว markup หายไปด้วย
- ⚠️ **จำนวนแถวที่จะโดนลบต้องถามจาก server สด** — เคยคิดจะนับจาก `_ttoAllRows` แต่ตัวแปรนั้น
  มีค่าเฉพาะตอนแท็บภาพรวมโหลดแล้ว เปิดหน้ามากดนำเข้าเลยจะขึ้น "ลบ 0 แถว" ทั้งที่กำลังจะลบทั้งเทอม
- ⚠️ **ชื่อ sheet ของ Excel ห้ามมี `: \ / ? * [ ]` และยาวเกิน 31 ตัวไม่ได้** — ชื่อชนิด
  ไฟล์นำเข้ามาจาก `spec.title` ซึ่งเป็นข้อความให้คนอ่าน ไม่ได้ถูกจำกัดรูป
  `ตัวชี้วัด/ผลการเรียนรู้` มี `/` แล้ว SheetJS โยน
  `Sheet name cannot contain : \ / ? * [ ]` ปุ่มดาวน์โหลดแม่แบบพังทั้งปุ่ม
  (เจอตอนกดจริง เทสจับไม่ได้เพราะไม่ได้เรียก SheetJS) · ผ่าน `_sheetName()` เสมอ
  ทั้งชื่อ sheet และชื่อไฟล์ · `test/import_client.test.js` ตรวจทุก `title` ในสเปก
- ไฟล์แม่แบบ **สร้างสดจาก spec ตอนกดดาวน์โหลด ไม่ commit `.xlsx` ไว้ใน repo** —
  เพิ่มคอลัมน์แล้วลืมอัปไฟล์เมื่อไหร่ โรงเรียนจะกรอกตามแม่แบบเก่าแล้ว import พัง
  โดยไม่มีใครรู้ว่าพังเพราะอะไร · คอลัมน์ `keepLeadingZero` ตั้ง `z:'@'` เป็น Text ให้ด้วย
- เทสอยู่ที่ `test/import.test.js` (ฝั่ง server ผ่าน HTTP) และ `test/import_client.test.js`
  ซึ่ง **ดึง parser ฝั่งหน้าเว็บออกมารันใน node แล้วเทียบผลกับ `prepareRows()`** —
  สองฝั่งตัดสินต่างกันเมื่อไหร่เทสแดงทันที (แชร์ฟังก์ชันกันไม่ได้ จึงต้องมีตัวจับ drift)
  ⚠️ ค่าที่คืนจาก vm context เป็น Array คนละ prototype กับ host — เทียบด้วย `Array.from`
- ⚠️ `test/import.test.js` **ต้องคืนตารางสอนของ seed ใน `after()`** ต่างจากเทสไฟล์อื่น
  เพราะ import ล้างทั้งเทอม แล้ว `progress_board` / `substituteAuto` ที่รันทีหลัง
  บน DB เดียวกันจะพังเพราะไม่มีตารางสอนให้นับ
- **`curriculum` เป็นชนิดที่ 4** — คลังตัวชี้วัด/ผลการเรียนรู้ (`Page_Admin_Curriculum`)
  · คีย์เป็น **สองคอลัมน์รวมกัน** (`uniqueBy: ['subjectCode','standardCode']` ใน spec)
  ต่างจากอีกสามชนิดที่ `unique` อยู่ที่คอลัมน์เดียว — `prepareRows()` และ
  `_validateImportRows()` เดินตาม field นี้เหมือนกันทั้งคู่ อย่าเขียน `if (kind === ...)`
  · สวิตช์ "ล้างข้อมูลเดิมก่อนนำเข้า" เป็นตัวเลือกของแอดมิน (ต่างจากคนที่ทับอย่างเดียว
  และตารางสอนที่ล้างเสมอ) — จำนวนที่จะลบ **ถามจาก `getCurriculumCount` สด** ไม่ใช่นับจาก
  `allCurriculumData` ที่มีค่าเฉพาะตอนตารางโหลดแล้ว
  · ⚠️ ตัวนำเข้าเดิมอ่านไฟล์เอง (`readAsText` UTF-8 + `split(',')` + ไม่ข้ามหัวตาราง)
  หลุดถึง production: prod มีแถว `subject_type='ประเภท'` ค้างอยู่ 1 แถวซึ่งคือหัวตาราง
  ที่ถูกนำเข้าเป็นตัวชี้วัดจริง
  · ⚠️ **`curriculum_subject_standard_unique` เคยมีเฉพาะใน DB โรงเรียนแรก** สร้างมือตอน
  migrate จาก Sheets ไม่เคยเข้า repo · โรงเรียนใหม่ที่สร้าง DB จาก `schema.sql` จึงล้ม
  ทุก `ON CONFLICT(subject_code, standard_code)` — `saveSubjectConfig` (auto-add),
  `addCurriculumItem`, `importCurriculumCSV` · หนักสุดคือตัวแรกที่เขียน `subject_config`
  สำเร็จไปแล้วค่อย throw ครูเห็น error ทั้งที่บันทึกติด
  (`db/migrations/2026-09-08-curriculum-unique.sql`)
- ⚠️ **เทสคลังตัวชี้วัดต้องคืนข้อมูลเดิมใน `after()`** — `db/seed-dev.js` ไม่แตะตาราง
  `curriculum` (ก๊อปมาจาก prod ตอนตั้งเครื่อง) ล้างแล้วไม่มีอะไรใส่กลับให้
- แผนเต็มอยู่ที่ `docs/plan-import-onboarding.md` (ทำครบทั้ง 4 รอบแล้ว)
- **คู่มือส่งมอบมีสองชิ้น แยกผู้อ่านโดยตั้งใจ** — `docs/setup-new-school.md` (ฝั่งเรา:
  DB, R2, โดเมน, licence) กับ `docs/school-onboarding.md` (ฝั่งธุรการโรงเรียน)
  ⚠️ ชิ้นหลังคือไฟล์ที่**ส่งให้โรงเรียน** ห้ามมีค่า env, คีย์ R2 หรือคำสั่งที่แตะข้อมูลได้
  (`test/manual.test.js` grep ดักคำพวกนี้ไว้แล้ว)
  · **ไม่ได้ส่งเป็นไฟล์อีกแล้ว** — `lib/manual.js` เรนเดอร์ `school-onboarding.md`
  เป็นหน้าเว็บที่ `GET /manual` (เปิดสาธารณะ ไม่ต้องล็อกอิน) แล้วข้อความส่งมอบใน
  ทะเบียนลูกค้าลิงก์มาที่ `<ชื่อย่อ>.pssms.app/manual`
  · **เสิร์ฟจากแอปของโรงเรียนเอง ไม่ใช่จากเว็บขาย** คู่มือจึงตรงกับเวอร์ชันที่โรงเรียน
  นั้นใช้อยู่จริง และไม่ต้องก๊อป `.md` ข้าม repo ไปให้ drift
  · **ไม่ทำ PDF ที่ต้อง build** — คู่มืออธิบายว่า "กดปุ่มชื่ออะไร" ซึ่งเปลี่ยนไปพร้อมโค้ด
  สำเนาที่หลุดไปอยู่ในไลน์จะบอกให้คนหาปุ่มที่ไม่มีอยู่จริงโดยไม่มีทางเรียกกลับ ·
  หน้ามี `@page size:A4` ธุรการกด Ctrl+P ได้ PDF เอง (ตรวจแล้วด้วย
  `chrome --headless --print-to-pdf` — 10 หน้า A4 ตัวอักษรไทยอ่านออก)
  · ⚠️ **เปลี่ยน path `/manual` ต้องแก้ `src/handover.js` ใน repo `pssms-site` ด้วย**
  เทสทั้งสองฝั่งล็อกสตริงนี้ไว้
  · **ไม่ใส่ภาพหน้าจอทั้งสองชิ้น** ภาพเก่าทันทีที่ปุ่มขยับ แล้วคนอ่านจะไปหาปุ่มที่ไม่มีอยู่จริง
  ใช้ชื่อปุ่มจริงแทน แล้วให้เทสตรวจว่าปุ่มนั้นยังอยู่

### โมดัล "จัดการคาบเรียน" — แก้ตารางสอนทีละคาบ

`src/Page_Admin_Timetable.html` (`#editTimetableModal`) + `openEditTimetable` /
`saveTimetableEdit` / `confirmDeleteTimetable` (`src/Scripts_Admin.html`)
เปิดได้จากแท็บ **จัดการรายบุคคล** เท่านั้น (ทั้งมุมมองรายการและมุมมองตาราง)

- ⚠️ **`select.value = ค่าที่ไม่มีใน options` → `selectedIndex = -1` แล้ว `.value` เป็น `''`**
  กดบันทึกคือเขียนค่าว่างทับของจริง โดยขึ้น "บันทึกสำเร็จ" ตามปกติ แล้วคาบนั้นหลุดจาก
  ทุกหน้าที่จับคู่ด้วยวัน+คาบ · เกิดจริงกับ **คาบโฮมรูม (`period '0'`)** ซึ่งไม่มีในลิสต์ 1–8
  วันเสาร์/อาทิตย์ก็นำเข้าได้เหมือนกันแต่ไม่มีใน `#editDay` · ใช้ **`setSelectValue()`**
  (`Scripts_Core.html` ข้าง ๆ `setDateValue`) ซึ่งยัดค่าเดิมเข้าไปเป็น option เสมอก่อนเซ็ต
  — **อย่าเซ็ต `.value` ตรง ๆ กับ select ที่ค่ามาจาก DB** (ดูหัวข้อ "ช่อง select" ข้างล่าง)
- **ชั้น/ห้องเป็น dropdown ไม่ใช่ช่องพิมพ์** — รายการมาจาก `_ttoClassList` (ตารางสอน +
  ห้องที่นักเรียนสังกัดจริง) ตัวเดียวกับหน้าครูที่ปรึกษา · พิมพ์เองแล้วได้ `ม.1 ` ติดวรรค
  หรือ `ม1` จะจับคู่กับห้องของนักเรียนไม่ได้ คาบหายจากหน้าเช็คชื่อโดยไม่มี error
  · เปลี่ยนชั้นแล้ว `_ttEditLevelChanged()` สร้างรายการห้องใหม่
  · ค่าที่ไม่มีในรายการ (ห้องเก่าที่ไม่มีนักเรียนแล้ว) ถูก unshift เข้าไปให้เสมอ ไม่หายไปเงียบ ๆ
- **`updateTimetableRow` / `teacherUpdateTimetableRow` ตรวจช่องว่างฝั่ง server ด้วย**
  (`assertTimetableFields`) — รหัสวิชา ชั้น ห้อง วัน คาบ เทอม ปี ห้ามว่าง และคาบต้องเป็น
  ตัวเลข (หน้าเว็บฝั่งครูส่งผ่าน `parseInt` ช่องว่างจะกลายเป็น `NaN` ซึ่งไม่ใช่ค่าว่าง)
- ⚠️ **ทุก write ต้องมี `withFailureHandler`** — ไม่มีตัวรับ error ปุ่มค้างหมุนตลอดกาล
  แล้วคนกดอ่านว่า "แก้ไขไม่ได้" ทั้งที่ server ตอบกลับมาแล้วว่าทำไม
- ⚠️ **แก้/ลบเสร็จต้องเรียก `_ttoReloadAllRows()` ด้วย** — แท็บ "ตารางรวมทุกครู" อ่านจาก
  `_ttoAllRows` ที่โหลดครั้งเดียวตอนเปิดหน้า ไม่รีเฟรชแล้วกลับไปแท็บแรกจะเห็นค่าเดิม
  ซึ่งอ่านได้อย่างเดียวว่า "แก้ไขไม่ติด"
- แถว `HR` / `-` ขึ้นแถบเตือนใน modal (`#editTimetableOwnerWarn`) ว่าเจ้าของอยู่ที่แท็บ
  ครูที่ปรึกษาประจำชั้น — ระบบสร้างเป็นชุดจันทร์–ศุกร์ แก้ทีละแถวแล้วชุดจะไม่ตรงกัน
- เทสอยู่ที่ `test/timetable_admin.test.js` (ฝั่ง server + ตรวจ markup ว่ายังเป็น select)

### โอนคาบสอน (เปลี่ยนครูกลางเทอม) — `functions/teacherTransfer.js`

แท็บที่ 5 ของหน้าจัดการตารางสอน ชื่อแท็บ **โอนคาบสอน** (เดิม "เปลี่ยนครูกลางเทอม" — ผู้ใช้ขอเปลี่ยน 2026-12-09
เพราะเคสจริงคือครูลาออกแล้วครูหลายคนแบ่งรับคาบ) (`#ttoTabTransfer`, `ttoTransferLoad` / `ttoTransferSetAll` /
`ttoTransferSubmit` ใน `Scripts_Admin.html`) · ทั้งสอง RPC อยู่ใน `MANAGEMENT_ONLY`

| RPC | args | |
|---|---|---|
| `getTeacherLoad` | `(teacherId, term, year)` | อ่านอย่างเดียว (`READONLY_ALLOWED`) คืน `{teacher, groups[], homeroom[], clubs[], futureSubs}` |
| `transferTeacherLoad` | `({fromId, term, year, deactivate, allowClash, items[]})` | items: `{kind:'timetable',rowIds,toId}` / `{kind:'homeroom',className,toId}` / `{kind:'club',clubId,toId}` |

- **โอน = เปลี่ยน `timetable.teacher_id` ของเทอมที่เลือกเท่านั้น** ใน transaction เดียว
  ประวัติเช็คชื่อ/คะแนนผูกกับวิชา+ห้อง จึงตามไปอยู่กับครูที่รับต่อเอง · เทอมก่อนไม่แตะ
  · แถวที่ไม่ใช่ของครูเดิมแล้ว (มีคนแก้ระหว่างนั้น) = ล้มทั้งชุด
- **แบ่งให้หลายคน**: เลือกครูต่อรายวิชา หรือกด "แยกรายคาบ" (`ttoTransferToggleSplit`) แล้วเลือกครูต่อคาบ
  (item ละ 1 `rowIds`) · select ที่ `disabled` ไม่ถูกส่ง (`_ttoTransferItems`)
- ตัวเลือกครูในแท็บนี้ใช้ `_ttoStaffLabel()` = `ชื่อ · บทบาท` (ครู/แอดมิน/ผู้บริหาร) เสมอ — บางคนมีทั้งบัญชีแอดมิน
  และบัญชีครูชื่อเดียวกัน (ผู้ใช้ขอ 2026-12-09) · ชื่อ+บทบาทซ้ำอีกชั้นค่อยเติมชื่อผู้ใช้ในวงเล็บ
- **คาบชน**: server ตรวจหลังย้ายทุกแถว (`_clashes`) ว่าครูที่รับต่อมีคาบอื่นวัน+คาบเดียวกันไหม (ไม่นับ HR/`-`)
  ชน = ล้มทั้งชุด เว้นแต่ `allowClash:true` · หน้าเว็บเตือนสดจาก `_ttoAllRows` (`_ttoTransferMarkClash`)
  แล้วถามยืนยัน "ยอมให้ชน" ไว้สำหรับไปสลับเวลาต่อในแท็บ "แลกตารางสอน"
- ครูรับต่อเป็นที่ปรึกษาร่วมห้องนั้น/ชุมนุมนั้นอยู่แล้ว → ลบแถวของครูเดิมแทนการย้าย (ไม่ซ้อน)
- **`deactivate`** ต้องโอนครบทุกคาบ+ชุมนุมของเทอมก่อน → `users.status='ย้าย/ลาออก'`
  · คาบสอนแทนที่ยังไม่ถึงวัน: ที่เขาเป็นคนสอนแทน → กลับ `รอจัด` · ของเขาเอง → `รอจัด` ลบ, ที่จัดแล้ว → `ยกเลิก`
- **สถานะ `ย้าย/ลาออก` (บุคลากรเท่านั้น) แทนการลบครู** — `lib/staffStatus.js`:
  `checkLogin` ปฏิเสธ, `routes/gas.js` ปฏิเสธ token ที่ออกไปแล้ว (cache 60 วิ ล้างเมื่อ `USER_WRITE_FNS`),
  ตัวเลือกสอนแทนกรอง `status` อยู่แล้ว · `getTeachersForTimetable` ยังส่งครูที่ปิดแล้วมาพร้อม
  `active:false` เพื่อให้ตารางเทอมเก่ามีชื่อ — **ตัวเลือก "ครูที่รับต่อ" ต้องกรองเอง**
- ⚠️ **`deleteUser` ปฏิเสธคนที่มีแถวใน `timetable`/`club_advisors` เทอมไหนก็ได้** —
  FK `timetable.teacher_id ... ON DELETE CASCADE` ลบตารางสอนทุกเทอมของเขาทิ้งทันที
  · `editUser` ปฏิเสธการตั้ง `ย้าย/ลาออก` ถ้ายังมีคาบ/ชุมนุมในเทอม active
  · `importTeacherCSV` ไม่เปิดบัญชีที่ `ย้าย/ลาออก` กลับมา
- หน้าจัดการผู้ใช้มีช่อง `#inputStaffStatus` แยกจาก `#inputStatus` ของนักเรียน — เดิมบุคลากรใช้
  ช่องของนักเรียน (ซ่อนอยู่) แก้ชื่อครูที่ปิดแล้ว = ส่ง `ปกติ` กลับไปเปิดบัญชีเงียบ ๆ
- เทส `test/teacher_transfer.test.js`

### รายการตั้งค่าเริ่มต้น — `functions/setupChecklist.js`

`getSetupChecklist()` (**ADMIN_ONLY** + `READONLY_ALLOWED`, ไม่รับ arg) อ่านสถานะจริง
จาก DB ทุกครั้ง คืน `{done, total, items[]}` — การ์ดบนแดชบอร์ด Admin
(`_loadSetupChecklist` ใน `Scripts_Admin.html`, container `#adminSetupChecklist`)

- **ไม่บล็อกอะไรทั้งสิ้น** เป็นการ์ดบอกทางเฉย ๆ ครบแล้วซ่อนตัวเองถาวร
  ไม่ทำเป็น wizard บังคับทีละขั้นเพราะโรงเรียนที่อยากดูก่อนตัดสินใจจะอึดอัด
  และ wizard ต้องเก็บ state ว่าไปถึงขั้นไหน ทั้งที่สถานะจริงอ่านจาก DB ได้อยู่แล้ว
- **ลำดับใน `ITEMS` คือลำดับที่ทำได้จริง** ไม่ใช่แค่ลำดับที่แสดง — นำเข้าตารางสอน
  ก่อนครูจะถูกปฏิเสธทั้งไฟล์ · ตั้งครูที่ปรึกษาก่อนมีนักเรียนจะไม่มีห้องให้เลือก
  เทสล็อกลำดับไว้ที่ `test/setup_checklist.test.js`
- ⚠️ **ตัวนับตารางสอนต้องนับเฉพาะคาบรายวิชาจริง** — ตัด `HR`, `-` และ `CLUB%` ออกให้ตรงกับ
  `subjectPrefixOf()` ไม่งั้นพอตั้งครูที่ปรึกษา ข้อ "นำเข้าตารางสอน" จะติ๊กเองทั้งที่ยังไม่มี
  ตารางสอนสักคาบ · ตัด `'HR'` อย่างเดียวไม่พอ เพราะตารางเก่าอาจมีแถวแนะแนว
  กับวิถีพุทธด้วยรหัส `'-'` อยู่แล้ว
- ⚠️ **`page` ของแต่ละข้อต้องเป็นหน้าที่แก้เรื่องนั้นได้จริง** — เคยชี้ข้อ "ตั้งครูที่ปรึกษา"
  ไปหน้าตารางสอน ทั้งที่ตัวแก้อยู่ในแท็บ "ครูที่ปรึกษาประจำชั้น" ของ **หน้าจัดการผู้ใช้งาน**
  (ข้อมูลลงตาราง `timetable` ก็จริง แต่ UI ไม่ได้อยู่หน้านั้น) ปุ่มพาไปผิดหน้าแล้วไม่มีอะไรพัง
  โรงเรียนใหม่แค่หาไม่เจอ — `test/setup_checklist.test.js` ตรวจว่าไฟล์หน้านั้นมี element จริง
- ⚠️ **ห้ามคืนรหัสผ่านออกไปกับผลลัพธ์** ข้อ `adminPassword` คืนแค่ true/false
  มีเทสยืนยันว่าไม่มี `'1234'` โผล่ใน JSON
- ⚠️ **`adminPassword` เทียบ 2 อย่าง: `'1234'` และรหัสที่ผู้ขายออกให้** —
  โรงเรียนใหม่ไม่มี `'1234'` แล้ว (`bootstrapAdmin` บังคับตั้ง `INITIAL_ADMIN_PASSWORD`)
  ดูแค่ `'1234'` ข้อนี้จะติ๊ก ✓ ตั้งแต่วินาทีแรกทั้งที่ยังใช้รหัสที่ส่งไปทางไลน์อยู่
  · `db/adminIssued.js` จด sha256 ของรหัสที่ตั้งจาก env ไว้ที่ `system_settings`
  (`adminIssued/fingerprint`) ทั้ง `bootstrapAdmin` และ `resetAdmin` เรียก
  · เทียบใน node ไม่ใช่ SQL เพราะ pgcrypto ไม่ได้เปิดทุก deployment
- **ข้อ `pp5Header` ไม่ดู `school_name`** — `getPrintConfigData` เติมให้จาก `schoolName`
  อยู่แล้ว ดูมันจะติ๊กเองทันทีที่ตั้งชื่อโรงเรียน ทั้งที่หัวกระดาษยังว่างครึ่งใบ
  ใช้ `school_address` + `principal_name` แทน
- **เช็คลิสต์นี้เป็นของแอดมินโรงเรียน ไม่ใช่ของผู้ขาย** — เช็คลิสต์ฝั่งผู้ขายอยู่ที่
  ทะเบียนลูกค้าใน repo `pssms-site` และมีเฉพาะงานที่เราทำเอง (Railway · R2 · โดเมน ·
  licence · ส่งมอบ) ของที่ตั้งในตัวระบบอยู่ที่นี่ที่เดียว ซ้ำสองที่เมื่อไหร่ = ติ๊กมือ
  จากของที่มองไม่เห็นแล้วสองที่ไม่ตรงกัน

⚠️ **โมดัลตรวจก่อนนำเข้าใช้ CSS family `imp-*` ไม่ใช่สีของ bootstrap** — ล้อ `ar-*`
ด้วยเหตุผลเดียวกัน (`table-warning`/`alert-*` hardcode สีโหมดสว่าง) และมีกับดักเพิ่มอีกชั้น:
`.dark-mode .table td:not([class*="col-highlight"])` ใน `Styles.html` เป็น
`background-color: transparent !important` **ล้างพื้นหลังทุก cell ในตาราง bootstrap ทิ้ง**
ตารางนี้จึง **ไม่ใส่ class `table` เลย** เหมือน `.ar-table` — ใส่เมื่อไหร่สีเตือนรายแถว
หายทั้งหมดโดยไม่มีอะไรฟ้อง · `alert-secondary` ไม่มี override ใน `.dark-mode` เลย
(เทาบนเทา มองไม่เห็น) เจอตอนกดดูจริงในโหมดมืด เทสจับไม่ได้

**ห้องเรียนใน dropdown ครูที่ปรึกษามาจากสองแหล่ง** — `timetable` + ห้องที่นักเรียน
สังกัดอยู่จริง (`getStudentSummaryStats`) เดิมมีแต่แหล่งแรก โรงเรียนที่นำเข้านักเรียน
แล้วแต่ยังไม่มีตารางสอนจะเปิดหน้ามาเจอ dropdown ว่าง
⚠️ โหลดที่ `initAdminTimetable` **ไม่ใช่ในสาย homeroom** — `_ttoBuildClassList()`
ถูกเรียกจากสองที่ แขวนไว้สายเดียวอีกสายจะไม่มีห้องจากนักเรียน

### ⚠️ ห้าม hardcode ชื่อโรงเรียนเป็นค่า default ที่ไหนทั้งสิ้น

1 โรงเรียน = 1 DB ค่า default จึงเป็น**ชื่อโรงเรียนอื่นเสมอ**สำหรับทุกคนที่ไม่ใช่เจ้าของชื่อนั้น
ชื่อว่างทำให้เห็นว่ายังไม่ได้ตั้ง ส่วนชื่อผิดกลมกลืนจนไม่มีใครสังเกต

เคยหลุดพร้อมกัน 11 จุด รวม `src/Template_PP5.html` 3 จุด (**เอกสารราชการ**) และที่อยู่
โรงเรียนบนหัว ปพ.5 · จุดที่อันตรายที่สุดคือ `Scripts_Admin.html` ที่เติมชื่อให้ช่อง
ตั้งค่าล่วงหน้า แอดมินโรงเรียนอื่นกดบันทึกก็ได้ชื่อผิดเข้า DB จริง
เคยมีคนแก้เฉพาะฝั่งหน้าเว็บ (`loadLoginBranding` ใน `Scripts_Core.html`) แต่ไม่ได้ผล
เพราะ `getSystemConfig` เองคืน default เป็นชื่อโรงเรียน — ย้าย hardcode ไปฝั่ง server เฉย ๆ

`test/import.test.js` grep ทั้ง repo ดักไว้แล้ว (ยกเว้น `db/seed*` ที่เป็นข้อมูลสมมติ
และคอมเมนต์ที่อธิบายบั๊กนี้)

### Field naming priority

GAS frontend ใช้ชื่อ field หลากหลาย. Backend ต้องรองรับทั้งหมด:
```js
const pickName = (u) => String(u.fullname || u.fullName || u.full_name || '').trim();
const pickDept = (u) => String(u.department || u.dept || '').trim();
```

---

## Score (ปพ.5) Conventions

### การโหลดและบันทึกตารางคะแนน

`loadScoreGrid` ใช้ request generation และ context (วิชา/ห้อง/ผู้ใช้/เทอม/ปี)
รับเฉพาะ response ของตารางที่ยังเลือกอยู่. บันทึกได้เมื่อโหลด context นั้นสำเร็จแล้วเท่านั้น;
การเปลี่ยนหน้าหรือวิชาล้าง readiness และ timer Auto-Save/Retry.
callback บันทึกและกล่องยืนยันต้องตรวจ context ซ้ำก่อนเปลี่ยน UI หรือส่งข้อมูล.
สมรรถนะต้องส่งค่าจาก `.qual-comp` รวมถึง `0` และหน้ารายละเอียดตัวชี้วัดต้องคงสัดส่วนศูนย์.

### `score_ratio`

สัดส่วนคะแนน `0` เป็นค่าจริง ไม่ใช่ค่าที่ขาดหาย: fallback เฉพาะ `null`/`undefined`.
`saveAllInOneWithConfig` ตรวจ context ของ `qualRecords` ทั้งชุดก่อนเขียนข้อมูลใด ๆ:
แถวที่ส่งวิชา/เทอม/ปีต่างจาก outer context ที่ผ่านสิทธิ์แล้วต้องถูกปฏิเสธ.
สมรรถนะรับจำนวนเต็ม `0–3`; ไม่ส่งค่ามาให้คงค่าเดิมเมื่อ update (แถวใหม่ใช้ `3`).
`"formative:midterm:final"` เช่น `"70:10:20"` (max scores)

### `indicators_json`
```js
[
  { code: 'ว1.1', name: 'งาน 1', score: 30, description: '' },
  { code: 'ว1.2', name: 'งาน 2', score: 40, description: '' },
]
```
ผลรวม `score` ต้องเท่ากับค่า formative ใน ratio

### `exam_indicators_json`
```js
{ midterm: { code: 'ว-กลาง', description: 'สอบกลางภาค' },
  final:   { code: 'ว-ปลาย', description: 'สอบปลายภาค' } }
```

หน้าพิมพ์ “รายละเอียดตัวชี้วัด / จุดประสงค์การเรียนรู้” ใน `src/Template_PP5.html`
มีแถว **รวมคะแนน** เป็นแถวสุดท้าย คำนวณจากผลรวม `indicators[].score` + กลางภาค +
ปลายภาคตาม `score_ratio` ชุดเดียวกับแถวที่แสดงในตาราง

### `indicator_id` ใน score_database
- `formative_0`, `formative_1`, ... = index ตรงกับ `indicators_json[i]`
- `midterm` = สอบกลาง
- `midterm_re` = ซ่อมกลาง
- `final` = สอบปลาย
- `remark` = `ร` / `มส` / `-`

**ค่าว่าง = ลบแถว** — `_writeScoreRows` แยก payload เป็น 2 กอง: ช่องที่มีค่า → upsert,
ช่องว่าง (`''`/`null`) → `DELETE` แถวนั้นทิ้ง ทั้งคู่อยู่ใน transaction เดียวกัน
เดิมกรองช่องว่างทิ้งเฉย ๆ ทำให้ครูลบคะแนนแล้วค่าเก่าค้างใน DB (refresh กลับมา)
⚠️ `remark` ใช้ `'-'` แทน "ไม่มี" ไม่ใช่ `''` เลยไม่โดนลบ

### `qualRecords` payload (frontend → backend)
```js
{ studentId, subjectCode, term, year,
  char1, char2, char3, char4, charTotal, char (=grade 0-3),
  read1, read2, read3, read4, readTotal, read (=grade 0-3) }
```
ห้ามใช้ `readingWriting/charJson/compJson` (ชื่อเก่า ผิด)

### `gradeRecords` payload (frontend → backend)
```js
{ studentId, subjectCode, totalScore, grade, remark }
```
`saveAllInOneWithConfig` เขียนลง `grade_summary` ผ่าน `_writeGradeRows()`.
`grade` มีค่า remark (`ร`/`มส`) อยู่แล้วเมื่อครูเลือก remark — `calcRow()` ใน
`src/Scripts_Score.html` เขียนทับช่องเกรดให้ ไม่ต้องแปลงซ้ำใน backend.

**ต้อง destructure `gradeRecords` ใน `saveAllInOneWithConfig`** — เคยตกหล่นทำให้
`grade_summary` ว่างและการ์ด "นักเรียนกลุ่มเสี่ยง (0, ร, มส.)" ไม่ขึ้น
โดยที่ frontend ยังได้ `{status:'success'}` ทุกครั้ง (silent drop)

### สูตรรวมคะแนน (`calcRow` — ต้องตรงกันทั้ง frontend / backfill)
```
sumFormative     = Σ formative_i
effectiveMidterm = midterm_re ถ้ามีค่า มิฉะนั้น midterm
total            = sumFormative + effectiveMidterm + final
grade            = remark ถ้าเป็น 'ร'/'มส' มิฉะนั้น calculateGrade(total)

calculateGrade: ≥80→4  ≥75→3.5  ≥70→3  ≥65→2.5  ≥60→2  ≥55→1.5  ≥50→1  else 0
```

⚠️ **ช่องกรอกคะแนนผูกกับ `oninput` ห้ามเปลี่ยนกลับไปเป็น `onkeyup`** — `calcRow()` เป็น
ตัวที่ตั้งเวลา autosave 3 วินาที ถ้าผูกกับ keyup มันจะไม่ยิงเมื่อ **วางค่าด้วยเมาส์ /
กดลูกศร stepper ของ `input[type=number]` / undo / autofill** ค่าขึ้นในช่องเรียบร้อย
แต่ไม่คำนวณใหม่และไม่มีอะไรถูกบันทึก ครูปิดหน้าไปแล้วคะแนนหายทั้งชุด
(การเลื่อนช่องด้วยลูกศรใช้ `keydown` คนละ event ไม่กระทบ) · `test/client_guards.test.js`

### Completeness gate — ก่อนเขียน `grade_summary`

`calcRow()` คำนวณ total บนหน้าจอโดยถือว่าช่องว่าง = 0 เสมอ (สำหรับ preview
สด) — แต่ frontend autosave ทุก 3 วินาทีหลังแก้ 1 ช่อง แล้วส่ง `gradeRecords`
ของนักเรียน**ทั้งห้อง**ทุกครั้ง ถ้าเขียนตรง ๆ ลง `grade_summary` จะได้ grade=0
ปลอมสำหรับนักเรียนที่ยังกรอกคะแนนไม่ครบ (พบจริง: 90/91 false positive ตอน
เทอมยังไม่จบ)

ทั้ง `_writeGradeRows()` (`functions/scores.js`) และ backfill script ต้องกรอง
ผ่าน `_isGradeRowComplete()` ก่อนเขียนเสมอ — เขียนได้เมื่อ:
- นักเรียนถูกตั้ง remark `ร`/`มส` โดยครูชัดเจน (ถือว่า complete เสมอ — remark
  แปลว่า "ไม่มีคะแนนให้" อยู่แล้วโดยนิยาม), **หรือ**
- ทุก `formative_0..N-1` (N = จำนวน indicator ใน config ตอนนั้น) มีคะแนนจริง
  (`score !== ''`) และ `midterm`/`final` มีคะแนนด้วย **เฉพาะกรณี** ratio
  ส่วนนั้น > 0 (`midterm_re` ไม่บังคับ — เป็นแค่ตัวทับ)

นักเรียนที่ไม่ผ่าน gate จะ**ไม่เขียน**แถวใหม่ และ **`DELETE` แถวเก่าทิ้งด้วย** —
`grade_summary` เก็บเฉพาะเกรดที่ตัดสินได้จริง ณ ตอนนั้น

เหตุผลที่ต้อง DELETE ไม่ใช่แค่ skip: ครูตั้ง remark `มส` (bypass gate → เขียนแถว)
แล้วเปลี่ยนใจยกเลิกกลับเป็น `-` ถ้าแค่ skip แถว `มส` เดิมจะค้างตลอดไป
การ์ด "นักเรียนกลุ่มเสี่ยง" ก็จะรายงานเด็กที่ครูปลดธงไปแล้ว

⚠️ **`DELETE` ตัวนี้ลบได้เฉพาะแถว `ms_source IS NULL`** — ไม่แตะ `'auto'` (นักเรียนที่กรอก
คะแนนยังไม่ครบแต่เวลาเรียนต่ำกว่า 80% ต้องคง มส. ไว้ ไม่งั้นทุก 3 วิแถวถูกล้างแล้วรอจนเช็คชื่อ
ครั้งถัดไป) และไม่แตะ `'final'` (ครูกดสรุปเกรดยืนยันแล้วว่าช่องว่าง = 0 ลบเมื่อไหร่ เกรด 0
หายทั้งห้องทันทีที่แก้ช่องเดียว)

### สรุปเกรดส่งรายงาน — `functions/finalGrades.js`

gate ข้างบนทำให้เด็กที่**ไม่ส่งงาน/ไม่มาสอบไม่เคยขึ้น "ติด 0"** แม้ท้ายเทอม ทั้งที่หน้า ปพ.5
แสดง 0 (calcRow นับช่องว่าง = 0) — ระบบแยก "ยังไม่ได้กรอก" กับ "ไม่ส่ง" เองไม่ได้
ครูจึงต้องกดยืนยันเอง · ปุ่ม **สรุปเกรดส่งรายงาน** บนการ์ดนักเรียนกลุ่มเสี่ยง

| RPC | args | |
|---|---|---|
| `getFinalGradePreview` | `(teacherId, term, year)` | อ่านอย่างเดียว ทุก วิชา×ห้อง ที่สอน + ยอด 0/ร/มส/ช่องว่าง · id จาก JWT ถ้าไม่ใช่ Admin/Executive |
| `finalizeGrades` | `(subjectCode, className, term, year)` | เขียนทีละ วิชา×ห้อง · `verifyTeacherOwnsSubject` |

- **คิดใหม่ทั้งห้องจาก `score_database` ฝั่ง server** สูตรเดียวกับ calcRow (`computeGrade`)
  ไม่รับเกรดจาก client · รายชื่อ = `users` ที่ `department` = ห้อง, `status='ปกติ'`
- กดได้ตลอด กดซ้ำ = คิดใหม่จากคะแนนล่าสุด (แก้แถวเก่าที่ผิดด้วย) · ไม่แตะแถว `'auto'`
- เขียน `ms_source='final'` · autosave ยังเขียนทับได้เมื่อเด็กคนนั้นกรอกครบ (กลายเป็น NULL)
  แต่ถ้าแก้คะแนนแล้วยังไม่ครบ แถว final **ค้างค่าเดิมจนกว่าครูจะกดสรุปอีกครั้ง**
- หน้าเว็บยิงทีละห้องเรียงกัน ล้มห้องเดียวไม่ล้มทั้งชุด แล้วล้าง cache การ์ดใน sessionStorage
- เทส `test/final_grades.test.js`

**พิมพ์แบบรายงาน** (`printRiskStudents` → `_printRiskReport`) เปิดหน้าต่างเลือก วิชา×ห้อง ก่อน
เพราะบางวิชาเป็นซ่อมเสริม ไม่ต้องรายงาน · ตัวที่ติ๊กออกจำใน `localStorage`
`pssms_risk_print_skip_<userId>` (ความสะดวกต่อเครื่อง ไม่ใช่ข้อมูลกลาง) · พิมพ์เฉพาะที่ติดแล้ว
· `getTeacherRiskDashboard` ส่ง `stdId` (รหัสดิบ) มาให้คอลัมน์รหัสประจำตัว — เดิมไม่ส่ง ใบพิมพ์ขึ้น `-` ทุกแถว

### มส. อัตโนมัติจากเวลาเรียน — `functions/autoMs.js`

การแก้ประวัติผ่าน `updateAttendanceStatus` / `updateAttendanceBatch` ต้องทบทวน มส.
จาก context ที่ `UPDATE ... RETURNING` แก้จริง โดยรวมวิชา×ห้อง×เทอม×ปีซ้ำก่อนเรียก
`syncAutoMs` เดิม. ห้ามคำนวณเปอร์เซ็นต์เพิ่ม และ hook ล้มต้องไม่ล้มการบันทึกเช็คชื่อ.

การ์ด "นักเรียนกลุ่มเสี่ยง (0, ร, มส.)" อ่านจาก `grade_summary` ส่วนการ์ด
"กระดานแจ้งเตือนกลุ่มเสี่ยง" คำนวณสดจากเวลาเรียน — เดิมสองการ์ดไม่ตรงกันทั้งเทอม
เพราะ `grade_summary` มีแถวก็ต่อเมื่อครูเปิดหน้า ปพ.5 แล้วกดบันทึก (หน้านั้นเติม
`มส` ให้ช่อง remark อยู่แล้วเมื่อ %<80 แต่ค่าอยู่แค่ใน DOM)

`syncAutoMs({subjectCode, className, term, year})` เขียน/ถอน `มส` ให้เอง ·
`planAutoMs(...)` เป็นตัวเดียวกันแบบอ่านอย่างเดียว (dry-run ของ backfill ใช้ตัวนี้)

**ลำดับที่ชนะกัน:**

| กรณี | ระบบทำอะไร |
|---|---|
| ครูตั้ง remark เองใน `score_database` (`indicator_id='remark'` ค่าไม่ใช่ `''`/`'-'`) | **ไม่แตะ** |
| มีแถว `grade_summary` ที่ `ms_source` ไม่ใช่ `'auto'` | **ไม่แตะ** ทั้งเขียนและลบ |
| เวลาเรียน < 80% | upsert `grade='มส'` `remedial_status='มส'` `attendance_percent` `ms_source='auto'` |
| เวลาเรียน ≥ 80% และแถวเดิมเป็น `'auto'` | **DELETE ทิ้ง** ไม่ใช่ปล่อยค้าง |

- **จังหวะที่ทำงาน = หลังเช็คชื่อสำเร็จ** (`saveAttendanceBatch`,
  `saveMassiveAttendanceGrid`) เฉพาะวิชา×ห้องที่เพิ่งเช็ค ไม่ใช่ทั้งโรงเรียน
  ⚠️ ครอบ try/catch แล้ว log อย่างเดียว (`_syncAutoMsQuietly`) — **ครูต้องเช็คชื่อได้เสมอ**
  แม้ `grade_summary` มีปัญหา (ล้อ `attStats` ใน `functions/scores.js`)
- ⚠️ **สูตร % มาจาก `getSemesterReport` เท่านั้น ห้ามเขียนใหม่** —
  `totalCoursePeriods = periodsPerWeek × 20`, `totalMissed = absent + leave`
  **ห้ามใช้ `COUNT(*)` ของ attendance เป็นตัวหาร**
- ⚠️ **id ต้องเป็นรหัสดิบ (`'01903'`)** — `getSemesterReport` คืน `s.id` ดิบ ส่วน
  `attStats` ใน `functions/scores.js` key ด้วย `normID()` ผสมสองแบบ = lookup ไม่เจอแบบเงียบ ๆ
- โฮมรูม (`HR`), แนะแนว/วิถีพุทธ (`-`) และชุมนุม (`CLUB_*`) ไม่เข้าระบบนี้ —
  `isGradedSubject()` ตัดออกด้วย `subjectPrefixOf()` ที่คืน `''` ให้ทั้งสามแบบ
- ครูกดบันทึก ปพ.5 แล้วแถวกลายเป็นของครูทันที (`_writeGradeRows` ตั้ง `ms_source=NULL`
  ใน `DO UPDATE`) จากนั้นระบบไม่แตะอีกตลอดไป · `db/backfill-grade-summary.js` ก็เช่นกัน
- **ตัวนับ "กรอกคะแนนแล้ว" ของกระดานติดตามงานครูต้องกรอง `ms_source='auto'` ออก** —
  ไม่งั้นครูจะดูเหมือนทำงานเสร็จเองทั้งที่ยังไม่ได้กรอกอะไร
- เทสอยู่ที่ `test/auto_ms.test.js` (ฝั่ง server) และ `test/client_guards.test.js`
  (ฝั่งหน้าเว็บ — ล็อกว่าป้ายอ่านจาก field ไม่ใช่เดาจาก %)

#### ฝั่งหน้าเว็บ — บอกครูว่าแถวไหนระบบเติมให้

⚠️ **ห้ามคำนวณฝั่ง client ว่าแถวไหนเป็นของระบบ** — server ตัดสินที่เดียวใน
`functions/autoMs.js` หน้าเว็บอ่าน field ที่ส่งมาอย่างเดียว · ของเดิมเดาเอง
(`autoMS = pct < 80 && ยังไม่มี remark`) ซึ่งโกหกสองทาง: ขึ้นไอคอนทั้งที่ยังไม่มีอะไร
ถูกบันทึกลง `grade_summary` เลย และขึ้นให้แถวที่ระบบจงใจไม่แตะ (ครูตั้ง remark เองไว้)

| ที่ | อ่านจาก | สิ่งที่ครูเห็น |
|---|---|---|
| การ์ด "นักเรียนกลุ่มเสี่ยง (0, ร, มส.)" (`renderRiskCards` · `Scripts_Teacher.html`) | `details[].auto` + `details[].attendancePercent` | ชิป `🤖 ระบบเติมให้ · เวลาเรียน 78.33%` ต่อท้ายชื่อ + เชิงอรรถใต้การ์ด |
| ปุ่มคัดลอกรายชื่อส่ง LINE (`copyRiskListByClass`) | field เดียวกัน | `- ชื่อนักเรียน (เวลาเรียน 78.33%)` |
| ช่อง remark หน้า ปพ.5 (`renderAllInOneTable` · `Scripts_Score.html`) | `autoMs[normID]` → `currentAutoMs` | ไอคอน 🤖 มุมช่อง + `title` บอกที่มา · select โชว์ `มส` ให้ตรงกับ DB |

- **`autoMs` key ด้วย `normID`** เหมือน `attStats`/`existingScores` ในไฟล์เดียวกัน
  (`'01903'` → `'1903'`) ผสมกับ id ดิบเมื่อไหร่ = lookup ไม่เจอแบบเงียบ ๆ
- `currentAutoMs` ประกาศข้าง `currentAttStats` และต้องถูกล้างใน `loadPage`
  (`Scripts_Core.html`) คู่กัน ไม่งั้นค่าของวิชาก่อนหน้าค้างข้ามหน้า
- ⚠️ **remark `'-'` ใน `score_database` = ไม่มี remark เหมือน `''`** — บันทึก ปพ.5 เขียน `'-'`
  ให้ทุกคนที่ช่องว่าง เดิมหน้า ปพ.5 โชว์ มส. อัตโนมัติเฉพาะ `rawRemark === ''` การ์ดจึงบอก
  "ระบบเติมให้" แต่ช่องใน ปพ.5 ว่าง แล้ว autosave ส่งเกรดตัวเลขไปทับแถว auto จนหายถาวร
- **ครูแก้ทับได้เสมอ** — select ยังแก้ได้ตามปกติ พอครูเลือกเอง `updateRemarkInstant`
  ยิงไป backend แล้วแถวเปลี่ยนเจ้าของ (`ms_source=NULL`) ระบบไม่แตะอีก
- ⚠️ **ป้ายนี้บอก "ที่มาของเกรด" ไม่ใช่ระดับความรุนแรง** จึงต้องเงียบกว่าป้าย `ติด มส`
  เดิมเสมอ · CSS `ams-*` ใน `Styles.html` ใช้ token `--p-chip-bg` / `--p-chip-text` /
  `--p-border-strong` ล้วน เพราะทั้งหมดถูกนิยามใหม่ใน `body.dark-mode` อยู่แล้ว
  **ห้ามใช้ `table-warning` / `bg-info` / `text-dark` / `alert-*` ของ bootstrap**
- เชิงอรรถขึ้นเฉพาะการ์ดห้องที่มีแถว auto จริง (`autoByClass[cls]`) ไม่ใช่ทุกใบ

```bash
node db/backfill-auto-ms.js                    # dry-run (default)
node db/backfill-auto-ms.js --term=1 --year=2569
node db/backfill-auto-ms.js --apply            # เขียนจริง
```
ไล่ทุกคู่ (วิชา × ห้อง) ที่มีการเช็คชื่อแล้วส่งให้ `planAutoMs`/`syncAutoMs` ตัดสิน
**ห้ามก๊อปสูตรไปไว้ในสคริปต์**

### Backfill `grade_summary`
```bash
node db/backfill-grade-summary.js                  # dry-run
node db/backfill-grade-summary.js --term=1 --year=2568
node db/backfill-grade-summary.js --apply          # เขียนจริง
```
คำนวณใหม่จาก `score_database` ด้วยสูตรข้างบน ใช้กับข้อมูลที่บันทึกช่วงที่ `gradeRecords` ตกหล่น
กรองผ่าน completeness gate เดียวกัน (proxy ด้วย `subject_config` ล่าสุดต่อ
`subject_code+term+year` — score_database ไม่เก็บ class ผูกกับ config ตรง ๆ
ยอมรับความคลาดเคลื่อนนี้ที่ data scale ปัจจุบัน) — คน/วิชาที่ไม่มี
`subject_config` เลยจะถูกข้ามเช่นกัน (นับแยกเป็น `ไม่มี subject_config`)

---

## สถานะการเช็คชื่อ — 5 ค่า

`attendance.status` มี **`มา` · `สาย` · `ลา` · `ขาด` · `โดด`**

**`โดด` = มาโรงเรียนแต่ไม่เข้าคาบนี้ · นับเป็น `ขาด` เต็มจำนวนทุกที่** ต่างกันแค่ป้าย
ที่บอกพฤติกรรม ไม่ใช่ต่างกันที่น้ำหนัก — เอาไว้ให้ฝ่ายปกครองแยกเด็กที่ไม่มาโรงเรียน
ออกจากเด็กที่มาแล้วไม่เข้าเรียน ซึ่งจัดการคนละแบบ

⚠️ **ค่าที่ 6 ห้ามเพิ่มโดยไม่ไล่ให้ครบทุกจุด** — `status` ถูก branch แบบ hardcode
ค่าที่ไม่รู้จักจะ**ตกร่องเงียบ ๆ** ไม่มี error:

| ที่ | ถ้าตกร่อง |
|---|---|
| `functions/attendanceReport.js` `tallyStatuses()` | ไม่นับเป็นทั้ง absent/present → `totalMissed` ต่ำกว่าจริง → **เด็กไม่ติด มส.** |
| `src/Template_PP5.html` (~บรรทัด 545) | ไม่มีสัญลักษณ์ → ช่องว่างในเอกสารราชการ |
| `db/demo-content.js` roll-up `academic_records` | หายจากทั้ง 3 ยอด |
| `src/Scripts_Academic.html` `_attStatusBadge()` / `getSelectColor()` | ไม่มีสี |

- ปพ.5 ใช้สัญลักษณ์ **`ข` เหมือน `ขาด`** — เอกสารราชการมีแค่ `/` `ส` `ล` `ข` ไม่เพิ่มตัวใหม่
- บนหน้าจอ `โดด` เป็นสีเข้มแยกจาก `ขาด` (`bg-dark` / `.mg-skip`) เห็นด้วยตาว่าคนละอาการ
- `_attStatusBadge()` เป็นที่เดียวที่ตัดสินสี badge — เพิ่มสถานะแก้ที่นี่ที่เดียว
- เทสล็อกไว้ที่ `test/attendance.test.js` (`'โดด' นับเป็นขาดเต็มจำนวน`)

**ครูกดปุ่มไหนคือสิ่งที่ครูเห็น** — ครูในคาบเห็นแค่เก้าอี้ว่าง ไม่ได้เห็นว่าเด็กอยู่ในโรงเรียนไหม
ถ้าไม่แน่ใจให้กด `ขาด` · ระบบมีหน้าที่สรุปจากหลายคาบเอง ไม่ใช่ให้ครูเดาแทน

---

## Attendance & Report Logic (Shared)

`functions/attendanceReport.js` เป็น single source of truth สำหรับ 3 endpoints:

| Function | Frontend call | ใช้ที่ |
|---|---|---|
| `getSemesterReport([subjectCode, className, term, year])` | `getSemesterReport(item[0], item[2], term, year)` | หน้ารายงานสถิติเวลาเรียน |
| `getAllSubjectsReport([teacherId, term, year])` | `getAllSubjectsReport(user.id, term, year)` | ทุกวิชาที่ครูสอน |
| `getTeacherAtRiskDashboard([teacherId, term, year])` | bundle parallel section + standalone | Dashboard card |

### Formula (ตรง GAS เดิม)
```
periodsPerWeek    = COUNT timetable rows (subject+level+room+term+year ตรง)
totalCoursePeriods= periodsPerWeek × 20 weeks  (fallback 3 ถ้าหาไม่เจอ)
totalMissed       = absent + leave
percent           = ((totalCoursePeriods − totalMissed) / totalCoursePeriods) × 100

Buckets:  percent < 60  → critical
          60 ≤ p < 80   → ms
          80 ≤ p < 85   → risk
```

**อย่าใช้** `COUNT(*)` ของ attendance เป็นตัวหาร — จะทำให้ percent inflate.

### หน้ารายงานสถิติเวลาเรียน — `ar-*`

`src/Page_Academic_Report.html.html` + `renderReportTable` / `renderAllSubjectsReportTable`
(`src/Scripts_Academic.html`) ใช้ CSS family `ar-*` ที่ล้อความหนาแน่นของ `mg-*`
(เช็คชื่อย้อนหลัง): หัวตาราง + คอลัมน์ ที่/นักเรียน ตรึง, ค่าปกติทำจางให้ข้อยกเว้นเด่น,
ล้อ palette เดียวกับ `mg-*` (โครงใช้ token `--p-*`, ชิปเตือนใช้สีคงที่ชุดเดียวกับ
`mg-late`/`mg-leave`) — **ห้ามใช้ `table-warning` / `bg-info` / `text-dark` ของ bootstrap**
เพราะ hardcode สีโหมดสว่างทั้งพื้นทั้งตัวอักษร แล้วอ่านไม่ออกใน dark mode

- 6 คอลัมน์: ที่ · นักเรียน (ชื่อ+รหัส) · มา·สาย · ลา·ขาด · โควตา · เวลาเรียน
  `%` เป็นตัวบอกสถานะในตัว (สีตาม bucket) เลยไม่มีคอลัมน์ badge แยก
- ระดับสีเตือน 3 ชั้น — ค่า `0` จาง, ค่าที่ไม่ใช่ 0 ขึ้นเป็นเม็ด `.ar-pill`
  (มา=กลาง สาย=เหลือง ลา=น้ำเงิน ขาด=แดง), แถว `มส.`/`หมดสิทธิ์` ย้อมทั้งแถว + แถบซ้าย,
  โควตาเหลือ ≤ `AR_QUOTA_LOW` (3) เหลือง ติดลบแดง
- คอลัมน์ตรึงต้องมีพื้นทึบเสมอ — แถวที่ย้อมสีใช้ `color-mix()` (มี fallback hex บรรทัดก่อนหน้า)
  ไม่ใช่ rgba ไม่งั้นแถวที่เลื่อนผ่านทะลุขึ้นมา และ rule hover ต้องประกาศซ้ำหลัง rule ย้อมสี
- คอลัมน์ มา/สาย และ ลา/ขาด ใส่ค่าใน `.ar-slot` (กว้างคงที่ 44px) **ทั้งใน `<th>` และ `<td>`**
  และ padding ซ้าย-ขวาของ `th.ar-w` กับ `td.ar-num` ต้องเท่ากัน — ไม่งั้น label หัวตาราง
  เหลื่อมจากเม็ดสีที่อยู่ใต้มัน เพราะเม็ดสีกว้างไม่เท่ากันตามจำนวนหลัก
- `copyReportList(groupIdx)` — `''` = ทุกวิชาที่แสดงอยู่, ตัวเลข = เฉพาะกลุ่มนั้น (index ใน `_arGroupKeys`)
  ทั้งคู่เคารพชิปกรองที่ active อยู่ อ่านจาก `_arRows` ที่ render ล่าสุด
  ข้อความมี `%` + ขาด/ลา + โควตา (`⚠️` เมื่อเหลือ ≤ `AR_QUOTA_LOW`, `⛔` เมื่อติดลบ)
  ⚠️ `renderReportTable` (วิชาเดียว) ต้องแนบ `subjectCode/subjectName/className` **และ
  `remainingQuota`** ให้ทุกแถวเอง — `getSemesterReport` ไม่ส่งมาต่างจาก `getAllSubjectsReport`
  (โควตาคำนวณจาก `meta.maxAbsenceQuota - (leave + absent)`) ถ้าลืม ข้อความที่คัดลอกจะขึ้น `undefined`
  และต้องสร้าง `_arRows` **หลัง** `data.sort()` ไม่งั้นลำดับในข้อความไม่ตรงกับตาราง
- การ์ดรายชื่อ 3 ใบเดิมถูกแทนด้วยชิปนับจำนวนบน `.ar-bar` — กดแล้ว `filterReportByBucket()`
  กรองตาราง (กดซ้ำ = ยกเลิก) และซ่อนหัวกลุ่มวิชาที่ไม่เหลือนักเรียน
- Bucket ของแถวคำนวณจาก `_arBucket()` — `>85` ปกติ, `≥80` เฝ้าระวัง, `≥60` มส., ต่ำกว่านั้นหมดสิทธิ์
  ⚠️ subtitle ของหน้าเขียนว่า "ปกติ ≥80%" ซึ่งไม่ตรงกับ `_arBucket` (ของเดิมก็ไม่ตรง ยังไม่แก้)
- `#reportSummaryInfo` เป็น container ถาวรใน page HTML — render ด้วย `innerHTML`
  (เดิม insert ก่อน `document.querySelector('table')` แล้วเขียนทับ `th.innerText` ทีหลัง)

### หน้าจัดตารางสอนแทน — แท็บ "จัดแล้ว" (`sub-*`)

`src/Page_Substitute_Admin.html` + `_renderSubDoneView` / `subPrintDone`
(`src/Scripts_General.html`). แท็บ `รอจัด` / `ยกเลิก` ยังใช้ตารางแบนเหมือนเดิม
ส่วน `จัดแล้ว` สลับไปใช้ `#subDoneView` — 1 การ์ด = 1 วัน, แถวเป็น
`คาบ · วิชา/ห้อง · ครูเดิม → ครูสอนแทน · ปุ่มยกเลิกการจัด`

- **สลับมุมมองต้องอยู่ใน `_renderSubAdminTable()` ไม่ใช่ `subAdminShowTab()`** —
  `subAdminReload()` render ใหม่หลัง fetch โดยไม่ผ่าน tab switcher ถ้าไปสลับที่ switcher
  พอกดค้นหาซ้ำจะเห็นตารางเปล่าซ้อนกับมุมมองใหม่
- เรียงด้วย `_subSortRows()` — **วัน → ชื่อครูที่ลา → `Number(period)`**
  ชื่อครูมาก่อนคาบเพื่อให้คาบของครูคนเดียวกันอยู่ติดกันในการ์ดของวันนั้น (ครูลาทั้งวัน
  มักมีหลายคาบ ถ้ากระจายอยู่คนละที่จะอ่านว่า "วันนี้ใครไม่อยู่บ้าง" ยาก)
  **ห้ามเรียง period เป็น string** ไม่งั้นคาบ 10 มาก่อนคาบ 2
  ใช้ร่วมกับหน้าพิมพ์ (`_subBuildPrintHtml`) — ลำดับบนจอกับบนกระดาษจึงตรงกันเสมอ
- `subPrintDone()` เขียน HTML ลง iframe overlay เต็มจอ (`#subPrintIframe`) แบบเดียวกับ
  `tcPrintMembers` — ไม่ต้องสู้กับ layout ของ SPA.
  ⚠️ **`@page` ต้องประกาศที่ document ของ SPA ด้วย ไม่ใช่แค่ในเอกสารใน iframe** —
  Chrome ใช้ page description ของ **main frame** ตอนสั่งพิมพ์จาก subframe แล้วทิ้ง `@page`
  ของ frame ทิ้ง กระดาษเลยออกมาแนวตั้งและตารางโดนตัดขอบขวา ทั้งที่ CSS ข้างในสั่ง
  `size:A4 landscape` ไว้ถูกแล้ว. `subPrintDone` จึง inject `<style id="subPrintPageRule">`
  เข้า `document.head` ตอนเปิด overlay และถอดออกใน `_closeSubPrintOverlay`
  (เทสได้ด้วย `chrome --headless --print-to-pdf` แล้วอ่านขนาดด้วย `pdfinfo` —
  A4 landscape = `841.92 x 594.96 pts`)
  ยังมีที่อื่นใช้ pattern เดิมและติดบั๊กเดียวกัน: `printRiskReport` ใน `src/Scripts_Teacher.html` `_subBuildPrintHtml(rows)` แยกออกมา
  เพื่อเทสได้โดยไม่ต้องเปิด print dialog. ชื่อโรงเรียนอ่านจาก `localStorage.pssms_school_name`
  (`_syncSchoolBrandingFromServer` ใน `Scripts_Core.html` เป็นคนเซ็ต)
- ⚠️ **`</script>` ในสตริงต้องเขียนเป็น `<\/script>`** — `routes/assets.js` strip ด้วย
  `/<\/script>/gi` ตอนเสิร์ฟ ถ้าไม่ escape ไฟล์ทั้งไฟล์จะถูกตัดกลางคัน
  · ⚠️ แต่ตัวเปิด `<script>` ในสตริงก็ถูกลบด้วย → โค้ดข้างในโผล่เป็นตัวหนังสือบนหน้าพิมพ์ (เคยหลุด `window.onload=...window.print()` ท้ายหน้าพิมพ์สอนแทน/รายชื่อชุมนุม) **ห้ามต่อแท็ก `<script>` ในสตริง** ใช้ปุ่ม 🖨️ พิมพ์ แทน · `test/client_guards.test.js` ดักไว้
- ตัวกรองเปิดมา default = **วันนี้** (ไม่ใช่สัปดาห์นี้) — งานประจำวันคือ "วันนี้ใครไม่อยู่"
  อยากดูช่วงกว้างใช้ปุ่ม สัปดาห์นี้ / สัปดาห์หน้า. seed จึงต้องมีคาบของ `day 0` ด้วยเสมอ
- ⚠️ **คนที่เพิ่งสร้างคาบสอนแทนต้องเลื่อนตัวกรองไปครอบช่วงที่สร้าง** — ใบลาเกือบทุกใบ
  เป็นวันข้างหน้า พอ default เป็น "วันนี้" คาบที่เพิ่งสร้างถูกกรองทิ้งจนดูเหมือน
  `manualCreateAffected` ไม่ทำงาน (ทั้งที่ DB มีแถวครบ)
  · อนุมัติใบลา → `submitLeaveReview` ตั้ง `_subFocusRange = {from,to}` ก่อน `loadPage`
    แล้ว `initSubstituteAdminPage()` หยิบไปใช้แทน "วันนี้" (ใช้ครั้งเดียวแล้วเคลียร์)
  · เพิ่มคาบเอง → `submitManualCreate` เซ็ต `subFilterFrom/To` เป็น start/end ก่อน `subAdminReload()`
- `getPendingSubstitutes` **LEFT JOIN `leave_records`** ผ่าน `leave_id` คืน `leaveType` /
  `leaveReason` เพิ่ม → `_subLeaveChip()` ทำป้าย (ลาป่วย=แดง ลากิจ=เหลือง reason อยู่ใน
  `title`) หน้าพิมพ์ใส่วงเล็บต่อท้ายชื่อครูเดิม
  ⚠️ ต้องเป็น LEFT JOIN — คาบที่กด "เพิ่มเอง" ไม่มี `leave_id` ถ้า INNER จะหายทั้งแถว
- ครูเดิมแสดงเป็น**ตัวอักษรสีเทา ไม่ขีดฆ่า** — ครูไม่ได้ถูกยกเลิก แค่ไม่อยู่

### จัดตารางสอนแทนอัตโนมัติ (auto substitute)

`functions/substituteAuto.js` — **2 RPC แยกกันโดยตั้งใจ** ทั้งคู่ `ADMIN_ONLY`:

| RPC | args | ทำอะไร |
|---|---|---|
| `getAutoAssignPreview([assignmentIds, term, year])` | arg แรกเป็น **array** | read-only ล้วน คืนข้อเสนอ + ตัวสำรอง 4 คน/คาบ |
| `applyAutoAssign([picks], user)` | `[{assignmentId, subTeacherId, note}]` | เขียนจริง คืน partial success |

ไม่ทำเป็นฟังก์ชันเดียวแล้วใส่ flag `dryRun` เพราะ `ADMIN_ONLY` / write-set ใน `routes/gas.js`
key ด้วย **ชื่อฟังก์ชัน** — flag จะทำให้ "call นี้เขียนไหม" ตอบจาก request line ไม่ได้อีก

#### คาบโฮมรูมไม่เข้าระบบสอนแทน

`manualCreateAffected` กรอง `subject_code='HR'` ออกตั้งแต่ต้นทาง (ครูที่ปรึกษาอีกคนของห้อง
ดูแลแทนอยู่แล้ว ทุกห้องบน prod มีที่ปรึกษา 2 คน) `getAutoAssignPreview` ผลัก HR เข้า
`skipped` อีกชั้นเพื่อรองรับแถวเก่าที่สร้างไว้ก่อนหน้า — ใช้ `isHomeroomSubject()` จาก
`lib/subjectGroup.js` ทั้งสองที่

⚠️ เคยลองทำให้ **จัด** คาบ HR ได้ ต้องยกเว้น "แถว HR ห้องเดียวกันไม่นับเป็นคาบชน" ทั้งใน
preview และ `_assertSubstituteFree` ไม่งั้น preview เสนอครูที่ปรึกษาร่วมแล้ว apply ปฏิเสธ
(`ครูคนนี้มีคาบสอนของตัวเองอยู่แล้ว (HR) คาบ 0`) — ตัดคาบ HR ออกทั้งระบบแทน กติกาสองที่จึงตรงกัน

#### Hard exclusion (ตัดก่อนให้คะแนน) — `_rejectReason()`

| กฎ | หมายเหตุ |
|---|---|
| เป็นครูเจ้าของคาบเอง | ตรงกับ `_assertSubstituteFree` |
| ติดคาบสอนตัวเองใน `timetable` (day, period, term, year) | ใช้คอลัมน์ `day_of_week` ที่เก็บไว้ **ห้ามคำนวณจาก `date` ใหม่** |
| ถูกจัดสอนแทน หรือ **เป็นเจ้าของคาบที่ถูกจัดสอนแทน** ที่ date+period นั้น | ข้อหลังจับคาบ "เพิ่มเอง" ที่ไม่มี `leave_id` — ตาราง `leave_records` จับไม่ได้ |
| **ตัวเองลาอยู่** (`leave_records status='อนุมัติ'` คร่อมวันนั้น) | ⚠️ `getAvailableSubstitutes` เดิม**ไม่เช็ค** ครูที่ไม่อยู่โรงเรียนจึงขึ้นว่า "ว่าง" |
| ครบโควตา `MAX_PER_DAY` (2) คาบในวันนั้น | ตัวรับประกันการกระจายภาระ |

#### คะแนน — `SCORE_WEIGHTS`

```
exactSubject 50 · strongPrefix 30 (>=3 คาบ) · weakPrefix 15 (1-2 คาบ)
homeroom 25 · sameClass 8 · workloadPer -6 ต่อคาบใน 30 วัน
tie-break: คะแนน desc → ภาระ asc → ชื่อ  (เทสพึ่งลำดับนี้)
```

⚠️ **ความถนัดดูจาก `timetable` ว่าครูสอน prefix ไหนกี่คาบ ไม่ใช่จาก `users.department`** —
prod เก็บ department เป็น "วิชาเอก" (`ฟิสิกส์` `ดนตรีศึกษา` `นาฏศิลป์` `อุตสาหกรรม`)
ไม่ตรงชื่อกลุ่มสาระ 9 ใน 12 คน และครูวิชาเอกเดียวกันก็สอนคนละกลุ่มได้
seed จึงจงใจใส่วิชาเอกที่ไม่ตรงชื่อกลุ่มสาระ ถ้าใส่ตรงเป๊ะบั๊กนี้จะไม่โผล่ตอนเทส

⚠️ `exactSubject` นับเฉพาะรหัสที่เป็นรายวิชาจริง (`subjectPrefixOf()` ต้องไม่คืน `''`) —
`HR` / `-` / `CLUB_*` ใช้รหัสเดียวกันทั้งโรงเรียน ครูที่ปรึกษาห้องอื่นจะได้ +50 ฟรี

**หน้าต่างนับภาระ = 30 วัน rolling ไม่ใช่ lifetime** — `substitute_assignments` ไม่มีคอลัมน์
term/year จึงนับต่อภาคเรียนไม่ได้ และ lifetime ทำให้ลำดับแช่แข็งถาวรรอบคนที่เคยสอนแทนเยอะ
เมื่อสองปีก่อน (ของเดิม `getAvailableSubstitutes` นับ lifetime)

#### อัลกอริทึม

โหลด context ครั้งเดียว ~6 query (timetable query เดียวรับใช้ 5 อย่าง) แล้ว greedy
เรียงคาบแบบ **scarcity-first** (`eligibleCount` น้อยก่อน → วัน → `Number(period)`) —
เรียงตามเวลาล้วนทำให้คาบเช้าง่าย ๆ กินครูเฉพาะทางคนเดียวที่ว่างไปแล้วคาบบ่ายค้าง
เลือกแล้ว**จองใน `booked` map ทันที** (key `date|period`, seed จาก DB) ไม่งั้นคาบถัดไป
ที่ date+period เดียวกันได้ครูคนเดิมซ้อน

greedy ไม่ optimal และไม่ backtrack **โดยตั้งใจ** — แอดมินรีวิว preview อยู่แล้ว
**อย่าสร้าง Hungarian / min-cost-flow** code ×3 เพื่อตารางที่คนจะแก้มืออยู่ดี

#### apply — sequential เท่านั้น

`_applyOne` ล็อกแถวด้วย `FOR UPDATE` → `_assertSubstituteFree` (export จาก `leave.js`
ห้ามคัดลอก logic) → `UPDATE ... WHERE id=$5 AND status='รอจัด'`
**ห้ามเรียก `leave.assignSubstitute` แทน** — UPDATE ของมันไม่มี status guard แอดมิน 2 คน
ที่ preview แถวเดียวกันจะทับกันเงียบ ๆ

⚠️ **วนด้วย `for...of` ห้ามเปลี่ยนเป็น `Promise.all`** — การกันจัดครูคนเดียวซ้อน 2 คาบใน
batch เดียวพึ่งการที่แถว N-1 commit ก่อนที่แถว N จะอ่าน

ไม่ห่อทั้งชุดใน transaction เดียว — preview เก่าไป 1 แถวไม่ควร rollback อีก 29 แถวที่ดี
คืน `{status:'success', applied[], failed[]}` เสมอ (partial success ไม่ใช่ error)
แล้วให้หน้าจอ `subAdminReload()` กลับมาตรงกับ DB

#### Frontend

- ติ๊กเลือกคาบด้วย checkbox ในแท็บ "รอจัด" → ปุ่ม `#subAutoBtn` → modal `#subAutoModal`
- **toggle ปุ่ม/คอลัมน์ติ๊กอยู่ใน `_renderSubAdminTable()` ไม่ใช่ `subAdminShowTab()`**
  (`subAdminReload()` render ใหม่โดยไม่ผ่าน tab switcher — ยอดบนปุ่มจะค้าง)
- คอลัมน์ติ๊กทำให้ตารางเป็น 9 คอลัมน์ในแท็บนั้น → `colspan` ต้องใช้ `_subColCount()`
- ช่องครูสอนแทนเป็น `<select>` มี `— ไม่จัด (คงไว้รอจัด) —` + ตัวสำรอง + `เลือกครูคนอื่น…`
  (`__more__` ยิง `getAvailableSubstitutes` เดิมแล้วเขียนทับ options ในที่
  — ไม่เปิดโมดัลซ้อนโมดัล เลี่ยงสงคราม z-index/focus-trap)
- `_subAutoDupIdx()` ย้อมแดงและตัดออกจากยอดยืนยันเมื่อ override เลือกครูซ้ำในคาบเดียวกัน
- `_subSelected` ต้องล้างทุกครั้งที่ `subAdminReload()` สำเร็จ (id อาจถูกจัด/ลบไปแล้ว)

#### ยังไม่ทำ (follow-up)

- `getAvailableSubstitutes` (`functions/missing.js`) ยังใช้กติกาเดิม — นับ lifetime,
  ไม่เช็คใบลา, จับกลุ่มสาระจาก `users.department` ของครูที่ลา หน้าจัดมือกับ auto จึงเถียงกัน
- ไม่มี unique constraint กันจองซ้อนระดับ DB (ตรวจ prod แล้วยังไม่มีข้อมูลซ้อน)

### คำศัพท์สถานะ — ต้องตรงกัน backend / frontend

**`leave_records.status`** มี 3 ค่า: `รอพิจารณา` · `อนุมัติ` · `ปฏิเสธ`
เขียนผ่าน `_setLeaveStatus()` ตัวเดียว (throw ถ้า `rowCount=0` — เดิม UPDATE ใบลาที่ไม่มีอยู่
แล้วคืน success เงียบ ๆ) ⚠️ `rejectLeave` เคยเขียน `'ไม่อนุมัติ'` ซึ่งไม่มีที่ไหนอ่าน
ใบลาจะค้างแสดงเป็น "รอพิจารณา" ตลอดไป

**`substitute_assignments.status`** มี 4 ค่า: `รอจัด` · `จัดแล้ว` · `ยืนยันแล้ว` · `ยกเลิก`
- แท็บ "จัดแล้ว" ต้องกรองผ่าน `_subInTab()` ซึ่งรวม `ยืนยันแล้ว` ด้วย — ไม่งั้นพอครูสอนแทน
  กด `confirmSubstitute` แถวจะหายจากทุกแท็บ (แท็บมีแค่ 3 อัน)
- `ยกเลิก` เขียนโดย `deleteLeave` เท่านั้น (`unassignSubstitute` ย้อนกลับเป็น `รอจัด`)
- `saveSubstituteAssignment` เคย INSERT เป็น `รอยืนยัน` ซึ่งไม่มีแท็บไหนแสดง → เปลี่ยนเป็น `จัดแล้ว`

### ลาแล้วเกิดคาบสอนแทนยังไง

```
saveLeaveRequest (teacher_id จาก JWT, status 'รอพิจารณา')
  → reviewLeave (admin) → 'อนุมัติ'
  → frontend ยิงต่อทันที: manualCreateAffected(teacherId, start, end, leaveId)
       สร้าง 1 แถวต่อ (วัน × คาบในตารางสอน) status 'รอจัด'
  → assignSubstitute(assignmentId, subTeacherId, note)  → 'จัดแล้ว'
  → confirmSubstitute(subId) โดยครูสอนแทนเอง            → 'ยืนยันแล้ว'
```

- ⚠️ **`manualCreateAffected` ต้องรับ `leaveId` เป็น arg ที่ 4 และ INSERT ลง `leave_id`** —
  เดิมไม่ผูก ทำให้ `getPendingSubstitutes` join ไม่เจอ ป้ายประเภทการลาว่างทุกแถวบน production
  (dev ไม่เห็นเพราะ seed ผูกให้เอง)
- `assignSubstitute` เช็คคาบชนก่อนเสมอ (`_assertSubstituteFree`): ครูเจ้าของคาบเอง /
  มีคาบสอนของตัวเองใน `timetable` วัน+คาบเดียวกัน / ถูกจัดสอนแทนคาบนั้นไปแล้ว → throw ภาษาไทย
  `getAvailableSubstitutes` กรองให้บนหน้าจอแล้วก็จริง แต่ id มาจาก client ต้องเช็คฝั่ง server ด้วย
- `deleteLeave` ลบคาบที่ยัง `รอจัด` ทิ้ง และตั้งคาบที่จัดครูไปแล้วเป็น `ยกเลิก` (`leave_id=NULL`)
  ในทรานแซกชันเดียวกับการลบใบลา — ครูสอนแทนที่รู้ตัวแล้วต้องเห็นว่าถูกยกเลิก ไม่ใช่แถวหายเฉย ๆ
- `adminCreateLeave(payload)` — **ADMIN_ONLY** แอดมินบันทึกการลาแทนครู (ปุ่ม "เพิ่มการลา"
  บนหน้า `Page_Leave_Admin`) ต่างจาก `saveLeaveRequest` ตรงที่ `teacher_id` มาจาก **payload**
  ไม่ใช่ JWT จึงต้องยืนยันว่า username มีจริงก่อน INSERT และคืน `staff_name` จาก `users`
  payload: `{teacherId, type, startDate, endDate, days, reason, status}`
  `status` = `'อนุมัติ'` (default — แอดมินคือผู้พิจารณาอยู่แล้ว จึงเซ็ต `reviewed_by` ให้ด้วย)
  หรือ `'รอพิจารณา'`. ถ้าอนุมัติ frontend ยิง `manualCreateAffected` ต่อทันทีเหมือน flow กดอนุมัติ
  ⚠️ ช่อง "จำนวนวัน" นับจากช่วงวันที่ให้อัตโนมัติตอน submit — **ห้ามผูก `onchange` กับ
  `input[type=date]`** เพราะ flatpickr เซ็ต `.value` เอง event ไม่ยิง (ใช้ flag `_leaveAddDaysTouched`
  จาก `oninput` ของช่องตัวเลขแทน)
- `deleteSubstituteAssignment(assignmentId)` — **ADMIN_ONLY** ลบคาบสอนแทนทิ้ง
  **เฉพาะ status `รอจัด`** (คาบที่ generate มาเกิน เช่นวันที่ครูมาสอนเองอยู่แล้ว)
  คาบที่จัดครูไปแล้วต้อง `unassignSubstitute` ก่อน — throw ถ้าไม่ใช่ `รอจัด`
  ปุ่มถังขยะอยู่ข้างปุ่ม "จัด" ในแท็บ รอจัด
- FK `substitute_assignments.leave_id` เป็น `ON DELETE SET NULL`
  (`db/migrations/2026-08-17-substitute-leave-fk.sql`) — ตาข่ายรองรับ path อื่น
  เดิมไม่มี `ON DELETE` ลบใบลาที่มีคาบผูกอยู่แล้วพังทั้งคำสั่ง

### Massive Grid — auto-generate คาบย้อนหลัง

`getMassiveAttendanceGrid` ไม่ได้คืนแค่ session ที่เคยเช็คแล้ว แต่เติม**ทุกคาบที่
ควรจะสอน**ให้ด้วย ครูจะได้เช็คย้อนหลังวันที่ลืมโดยไม่ต้องกรอกวัน+คาบเอง

```
slots  = timetable WHERE subject_code+term+year, filter ด้วย normalize(level/room)==className
ช่วง   = system_settings TermData[`${term}_${year}`].value1 (เปิดเทอม)
         → min(value2 ปิดเทอม, วันนี้)   — ไม่ generate อนาคต
ข้าม   = วันหยุดจาก calendar_events ที่ color='#dc3545'
merge  = session ที่มี attendance อยู่แล้วมาก่อน, ที่เหลือ generate (sessionId='')
```

- **วันหยุดกรองเฉพาะตอน generate** — วันที่มี attendance แล้วต้องแสดงเสมอ เพราะ
  โรงเรียนสอนในวันหยุดบางวันจริง (เช่น พืชมงคล 13 พ.ค. 2569 มีข้อมูลเช็ค)
- `#dc3545` เป็น**ข้อตกลงเรื่องสี** ไม่ใช่ column ใน schema (`calendar_events`
  ไม่มีคอลัมน์ is_holiday) — ตรวจแล้ว 12/12 event สีแดงเป็นวันหยุดราชการล้วน
- ไม่มี timetable หรือไม่มี TermData → คืน `[]` fallback ไปแสดงเฉพาะที่เช็คแล้ว
- **HR ไม่ auto** (ตั้งใจ) — จันทร์-ศุกร์ × 3 ช่อง/วัน จะกลายเป็น ~200 คอลัมน์
  ใช้ปุ่ม "เพิ่มวัน" เหมือนเดิม
- Frontend ทำสีเหลือง + ป้าย "ยังไม่เช็ค" ให้คอลัมน์ที่ `sessionId===''`
  และนับรวมไว้บนหัว modal

### Normalize helper
```js
const normalize = (s) => String(s||'').replace(/[^a-zA-Z0-9ก-๙]/g, '');
// 'ม.1/1' → 'ม11', 'ม.1' + '/' + '1' → 'ม11' — match ได้
```

---

## Dashboard Bundles

ลด round-trips โดย parallel-fetch หลาย section ใน 1 request.

### `getTeacherDashboardBundle([teacherId, term, year])`
Return:
```js
{ ts, timetable, calendarEvents, riskDashboard, riskWatch, substitutes }
```
- `timetable` — today schedule (จาก `getTeacherTimetableWithStatus`) **รวมคาบสอนแทนของวันนี้แล้ว**
- `substitutes` — คาบสอนแทน 7 วันข้างหน้า (`getMySubstituteSlots`) → การ์ด
  "คาบสอนแทนของฉัน" (`renderDashboardSubstitutes` มีอยู่ก่อนแล้วแต่ bundle ไม่เคยส่ง data มาให้)
- `calendarEvents` — 14-day strip
- `riskDashboard` — grade-based (0, ร, มส.) จาก `grade_summary` table — แสดงในการ์ด "นักเรียนกลุ่มเสี่ยง"
  - `LEFT JOIN users` (ไม่ใช่ INNER) — นักเรียนที่ promote/ลบไปแล้วต้องยังขึ้นการ์ด
  - ห้องเรียนเอาจาก `attendance.class` ของเทอมนั้น → snapshot ใน `user_history` → `users.department`
    (department ถูกทับตอน promote ใช้ได้เฉพาะปีปัจจุบัน)
- `riskWatch` — ป้าย **เฝ้าระวังกลางเทอม** จาก `functions/riskWatch.js` วาดในการ์ดใบเดียวกัน
  (หัวข้อถัดไป) · **id มาจาก JWT** ถ้าผู้เรียกไม่ใช่ Admin/Executive เพราะมีคะแนนรายคน
  · การ์ด "กระดานแจ้งเตือนกลุ่มเสี่ยง" แยกใบเดิม**ถูกยุบรวมแล้ว** (ถอด `atRiskDashboard`
  ออกจาก bundle) · RPC `getTeacherAtRiskDashboard` ยังอยู่ `riskWatch` เรียกใช้ภายใน

### ป้ายเฝ้าระวังกลางเทอม — `functions/riskWatch.js`

`grade_summary` เก็บเฉพาะเกรดที่ตัดสินแล้ว (completeness gate) การ์ด "นักเรียนกลุ่มเสี่ยง"
จึงว่างทั้งกลางเทอม**โดยออกแบบ** · `getTeacherRiskWatch([teacherId, term, year])`
คำนวณสด **ไม่เขียนอะไรลง DB** ให้ป้ายสามอย่างต่อ นักเรียน × วิชา:

| ป้าย | เกณฑ์ | มุ่งไปทาง |
|---|---|---|
| `ขาดงาน N ชิ้น` (`missing[]`) | ช่องว่างในชิ้นที่ **มีคนในห้องเดียวกันได้คะแนนแล้วแม้แต่คนเดียว** | ร |
| `คะแนนเก็บ X%` (`scorePct`) | คะแนนที่ได้ ÷ คะแนนเต็ม **เฉพาะชิ้นที่นักเรียนคนนั้นมีคะแนน** < `LOW_SCORE_PERCENT` (50) | 0 |
| `เวลาเรียน X% · ขาด/ลา M คาบ · ขาดได้อีก Q คาบ` (`attendancePct` `attendanceMissed` `attendanceTotal` `attendanceQuotaLeft`) | **% ทางการ** (หารคาบทั้งเทอม) ≤ 85 — จาก `getAllSubjectsReport` | มส |

⚠️ **ป้ายแสดง % ทางการตัวเดียวกับ มส.** (autoMs, หน้ารายงาน) — ผู้ใช้ตัดสิน 2026-12-08
เดิมเคยใช้ % จากคาบที่สอนไปแล้ว แต่ตัวเลขสองชุดทำให้ครูงง · ราคาที่จ่าย: กลางเทอมเด็กที่ขาดบ่อย
ยังไม่ขึ้นป้ายจนกว่า % ทางการจะลงถึง 85 · โควตาที่เหลือ (`remainingQuota`) บอกใน chip แทน
ห้ามคำนวณ % ใหม่ใน `riskWatch.js`

- ชิ้นงาน = `formative_i` ตาม `indicators_json` + `midterm`/`final` เมื่อ ratio ส่วนนั้น > 0
  (`midterm_re` นับเป็นมีคะแนนกลางภาคและใช้แทนค่าเดิม เหมือน `calcRow`)
- ⚠️ **"มีคนได้คะแนนแล้ว" ต้องนับในรายชื่อห้องเดียวกัน** — `score_database` ไม่มีคอลัมน์ห้อง
  นับทั้งรหัสวิชาเมื่อไหร่ ห้อง A กรอกชิ้นที่ 3 แล้ว ห้อง B ทั้งห้องจะขึ้นขาดงาน
- ช่องว่าง**ไม่นับเป็น 0** ใน `%` — ไปอยู่ที่ `missing` แทน สองป้ายจึงไม่ซ้อนความหมายกัน
- ติด 0/ร/มส แล้วใน `grade_summary` หรือครูตั้ง remark ร/มส = การ์ดโชว์อยู่แล้ว
  **ไม่มีป้ายเฝ้าระวังซ้อน** ในวิชานั้น · ⚠️ **เกรดผ่านไม่ได้ทำให้ป้ายหาย** — เดิมใช้
  "มีแถวแล้ว" พอครูกด "สรุปเกรดส่งรายงาน" (เขียนแถวให้ทั้งห้อง) ป้ายเฝ้าระวังหายทั้งห้อง
  ทั้งเด็กขาดงานที่ยังผ่าน และเด็กเวลาเรียน 80–85%
- หน้าตาการ์ดใช้ CSS family `rk-*` (`Styles.html`): ช่องสรุป 3 ช่องเรียงแถวเดียวแม้บนมือถือ,
  การ์ดห้องจัดด้วย CSS `columns` (masonry) · 1 แถว = 1 นักเรียน ทำให้แน่น (ผู้ใช้ขอให้กระชับ)
  ติดแล้ว = พื้นอ่อน + แถบซ้าย + ป้ายทึบชิดขวา · เฝ้าระวัง = ไม่มีพื้น ไม่มีป้าย มีแค่ชิปเหตุผลต่อท้ายชื่อ
  (รายละเอียดเต็มอยู่ใน `title`) · สีของชิปบอกประเภทที่กำลังจะติด
  · **ลำดับในแต่ละวิชา = น่าห่วงที่สุดขึ้นบน** (`_rkSortRows` + key ที่สร้างใน `renderRiskCards`):
  ติดแล้วก่อนเฝ้าระวังเสมอ · ติดแล้ว มส > 0 > ร (ประเภทเดียวกัน: เวลาเรียนต่ำ/คะแนนรวม `totalScore` น้อยก่อน) · เฝ้าระวัง: เหตุผลหลายข้อก่อน → เวลาเรียนต่ำ →
  งานค้างเยอะ → คะแนนเก็บต่ำ · เสมอกันให้คนที่มีปัญหาหลายวิชาขึ้นก่อน แล้วค่อยตามชื่อ
  ห้องยังเรียงตามชื่อห้อง (ครูหาห้องตัวเองเจอเร็วกว่า)
  · ชิปกรอง `rkFilter(f)` (`all`/`0`/`ร`/`มส`/`watch`) ซ่อนด้วย class ไม่ยิง request
  ตัวกรองแต่ละประเภทรวมแถวเฝ้าระวังที่มุ่งไปทางนั้นด้วย (ใช้ `_RT_WATCH` ตัวเดียวกับโมดัล)
  · ย่อคำนำหน้าเป็น ด.ช./ด.ญ. **เฉพาะตอนแสดง** (`_rkShortName`) ข้อความคัดลอก/พิมพ์ยังชื่อเต็ม
  · เชิงอรรถ "ระบบเติมให้" ยังอยู่เฉพาะการ์ดห้องที่มีแถว auto
- หน้าเว็บ: เลขใหญ่บนหัวการ์ด = ติดแล้ว · บรรทัดล่าง `เฝ้าระวังอีก N รายการ` (`_renderRiskTiles`)
  **ห้ามรวมสองตัวเลข** ไม่งั้นหัวการ์ดไม่ตรงกับ ปพ.5 · ป้ายใช้ CSS `rw-*` (token ล้วน เงียบกว่า
  badge ติดแล้วเสมอ) · ชื่อชิ้นงานมาจากครู ต้องผ่าน `_riskEsc()`
- กดกล่องตัวเลข ติด 0/ร/มส → `openRiskTypeList(type)` โมดัลรายชื่อ (ติดแล้ว + เฝ้าระวังของประเภทนั้น)
  อ่านจาก `currentRiskDetails`/`currentRiskWatch` ไม่ยิง request ใหม่ · การจับคู่ป้ายเฝ้าระวังกับ
  ประเภท (`_RT_WATCH`) ต้องตรงกับ `summary` ของ `riskWatch.js` ไม่งั้นเลขบนกล่องไม่ตรงกับรายชื่อ
- `window.currentRiskWatch` ตั้งใหม่ทุกครั้งที่เข้าแดชบอร์ด — SPA ไม่ล้าง window ตอนสลับบัญชี
- ปุ่ม **พิมพ์แบบรายงาน** พิมพ์เฉพาะที่ติดแล้ว (เอกสาร) · ปุ่มคัดลอกส่งไลน์รวมป้ายเฝ้าระวังด้วย
- เทส `test/risk_watch.test.js`

### คาบสอนแทนในตารางสอนของครู

`_substituteRows()` (`functions/timetable.js`) เป็นตัวเดียวที่ดึงคาบสอนแทนมาต่อท้าย
ตารางสอน ใช้ร่วมกันทั้ง `getTeacherTimetableByDate` (หน้าเช็คชื่อ) และ
`getTeacherTimetableWithStatus` (แดชบอร์ด) — เดิมมีแต่ตัวแรกที่ดึง แดชบอร์ดจึงไม่เคย
โชว์คาบสอนแทนเลย

- รูปแถวต่อจาก timetable ปกติ: `[7]=hasRecord` `[8]=isSubstitute` `[9]=originalTeacherName`
  (เดิม `ByDate` ใช้ `[7]` เป็น isSubstitute — ไม่มีใครอ่าน เลยย้ายให้ตรงกับ `WithStatus`)
- กรอง `status IN ('จัดแล้ว','ยืนยันแล้ว')` — ตัด `ยืนยันแล้ว` ทิ้งไม่ได้ ครูกด
  `confirmSubstitute` แล้วคาบจะหายจากตารางตัวเอง
- ⚠️ วันที่ต้องคิดแบบ local (`_localDateStr`) **ห้าม `toISOString()`** — TZ ไทย +07
  ทำให้ช่วงเที่ยงคืนถึง 07:00 ได้วันก่อนหน้า แล้วเถียงกับ `getDay()` ที่เป็น local
  (ครูเปิดแดชบอร์ดตอนเช้ามืดจะไม่เห็นคาบสอนแทนของวันนั้น)
- คาบสอนแทนเข้า cache `tt_date_` / `tt_status_` เดียวกับตารางสอน → ชื่อฟังก์ชันที่
  แก้คาบสอนแทน (`assignSubstitute` `applyAutoAssign` `confirmSubstitute` `manualCreateAffected`
  `deleteLeave` ฯลฯ) ต้องอยู่ใน `TIMETABLE_WRITE_FNS`

#### สิทธิ์เช็คชื่อของครูสอนแทน

`verifyTeacherOwnsSubject(user, code, class, term, year, opts)` — arg ที่ 6 เป็น optional
`{date, period}` ถ้าส่งมาและ timetable ไม่ผ่าน จะ fallback ไปหาแถวใน
`substitute_assignments` ที่ **date + period + subject + class ตรงกันเป๊ะ**

- caller ที่ระบุวันไม่ได้ (`saveAllInOneScores`, `saveSubjectConfig`, remark) **ไม่ส่ง `opts`**
  → ไม่มี substitute path เลย สอนแทน 1 คาบไม่ใช่การเป็นเจ้าของรายวิชา
- ห้ามผ่อนเป็น subject+class เฉย ๆ โดยไม่ดูวัน — เทสใน `test/permissions.test.js`
  ที่ใช้ teacher2 เป็น "ครูที่ไม่ได้สอน ว30205" จะกลายเป็นผ่าน เพราะ seed ให้ teacher2
  สอนแทนวิชานั้นอยู่

### ปุ่มคัดลอกรายชื่อส่ง LINE / Facebook

มีปุ่ม copy รายชื่อเป็น plain text ให้ครูส่งเข้าแชทนักเรียน:

| การ์ด | ฟังก์ชัน | จัดกลุ่มตาม | ปุ่มอยู่ที่ |
|---|---|---|---|
| นักเรียนกลุ่มเสี่ยง (เกรด + เฝ้าระวัง) | `copyRiskListByClass(cls)` | ห้อง → วิชา → ประเภท (0/ร/มส/เฝ้าระวัง) | header ของการ์ดแต่ละห้อง |
| รายงานสถิติเวลาเรียน | `copyReportList(groupIdx)` | วิชา+ห้อง | แถบสรุป (ทุกวิชา) + หัวกลุ่มวิชาแต่ละกลุ่ม |

`copyRiskListByClass` อ่านจาก `window.currentRiskDetails` + `window.currentRiskWatch`
ที่เก็บไว้ตอน render ใช้ `navigator.clipboard.writeText` + `showToast`

แต่ละ section wrap ด้วย:
```js
function section(fn) {
  return fn().then(data => ({ ok: true, data })).catch(e => ({ ok: false, error: e.message }));
}
```

### `getAdminDashboardBundle()` — 5 sections (stats, summary, calendar, terms, config)
### `getExecutiveDashboardBundle(dept)` — dept-scoped KPI + alerts

### แถบความคืบหน้าภาคเรียน — `renderTermProgressBar(wrapId, cfg)`

อยู่ใน `src/Scripts_Calendar.html` แต่ใช้ **3 ที่**: หน้าปฏิทินปฏิบัติงาน
(`#termProgressWrap`), dashboard ครู (`#dashTermProgress`), dashboard แอดมิน
(`#adminTermProgress`) — ตัว render สร้าง markup เองทั้งหมด container เป็น div เปล่า

```
ภาคเรียนที่ 1/2569 · 11 พ.ค. 2569 → 10 ต.ค. 2569   สัปดาห์ที่ 15 / 20 · 102 / 153 วัน  [66%]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

- `cfg` optional — แอดมินส่ง `systemConfig` จาก bundle มาเลย (ไม่มี RPC เพิ่ม),
  ครู/ปฏิทินไม่ส่ง → ยิง `getSystemConfig` เอง (PUBLIC + cache 300s)
- ไม่มี `termStart`/`termEnd` หรือ `end <= start` → `d-none` + ล้าง innerHTML
  (`system_settings` TermData ของเทอมที่ active เป็นคนกำหนด)
- `TERM_WEEKS = 20` — ตัวหารเดียวกับ `totalCoursePeriods = periodsPerWeek × 20`
  ใน `attendanceReport.js`. ช่วงวันจริงยาวกว่า (153 วัน ≈ 22 สัปดาห์ เพราะรวม
  สัปดาห์สอบ/หยุด) จึง `Math.min` ไว้ที่ 20 ไม่งั้นขึ้น "22/20"
- สีแถบ+badge: ก่อนเปิดเทอม `#9aa0a6` "ยังไม่เปิดเทอม" · ระหว่างเทอม `var(--p-accent)` ·
  หลังปิดเทอม `#198754` "ปิดเทอมแล้ว"
- ⚠️ **บน dashboard ครู container ต้องอยู่นอก `#dashCalendarStrip`** —
  `renderDashboardCalendarEvents()` สั่ง `d-none` ทั้ง strip เมื่อไม่มีกิจกรรม
  ใน 14 วันข้างหน้า แถบจะหายไปด้วย
- ⚠️ **ตัวเลขต้องคั่นด้วยตัวอักษรจริง (`·`) ไม่ใช่ margin ล้วน** — เดิมใช้ `ms-2`
  อย่างเดียว ตัวเลขชนกันอ่านเป็น `15 / 20102 / 153 วัน66%`

### โดเมนและเว็บขาย

- `pssms.app` = **เว็บขาย** repo แยก `pssms-site` (Cloudflare Workers + static assets + D1)
  แยก repo โดยตั้งใจ: repo นี้ push `main` = deploy production ทันที การแก้คำโฆษณา
  ไม่ควร restart ระบบที่ครูกำลังเช็คชื่ออยู่ และเว็บขายต้องไม่ล่มพร้อมแอป
- `<โรงเรียน>.pssms.app` = แอปของแต่ละโรงเรียน · ชี้แล้วผ่าน Cloudflare DNS → Railway
  (`pw.pssms.app` ภูพระบาทวิทยา · `demo.pssms.app` เดโม) วิธีชี้อยู่ที่ `docs/setup-new-school.md` ข้อ 4
  โรงเรียนที่ยังไม่ได้ชี้ใช้ URL ของ Railway ไปก่อนได้ — ระบบทำงานเหมือนกันทุกอย่าง
  ⚠️ ทะเบียนลูกค้าใน `pssms-site` ตรวจสถานะโดยยิงที่ `<ชื่อย่อ>.pssms.app`
  ชื่อย่อจึงต้องตรงกับ subdomain เสมอ
- ภาพหน้าจอบนเว็บขายถ่ายจาก `db/seed-demo.js` **ห้ามถ่ายจาก production**

### ติดตามนักเรียนรายวัน — `Page_Student_Watch`

วันนี้ใครไม่มา ใครมาสาย ใครมาแล้วไม่เข้าเรียน · `functions/studentWatch.js` ·
`ADMIN_OR_EXECUTIVE` + `READONLY_ALLOWED` · แสดง **เฉพาะเด็กที่มีอาการ**
(600 คน วันปกติมีอาการ 10-30 คน)

| RPC | args | คืน |
|---|---|---|
| `getDailyStudentWatch([dateStr])` | ไม่ส่ง = วันนี้ตามเวลาโรงเรียน | รายวัน จัดกลุ่มตามห้อง |
| `getStudentAttendanceProfile([studentId, term, year])` | | สะสมรายคน — คาบ/วิชาที่หายบ่อย |
| `getStudentWatchRanking([range])` | `'7'` `'30'` `'term'` `'YYYY-MM'` · default `'term'` | **4 อันดับแยกตามอาการ** ลิสต์ละ ≤50 คน ขั้นต่ำ 2 วัน + `totals[]` `months[]` |

หน้าเป็น 2 แท็บ — `รายวัน` (วันนี้ใครมีปัญหา) กับ `สะสม` (ใครหนักสุดตอนนี้)
แท็บสะสมปิดช่องว่างที่เข้าถึงประวัติรายคนได้เฉพาะเด็กที่โผล่ในวันที่เลือก
(เด็กที่โดดคาบ 7 ทุกวันศุกร์ เปิดหน้าวันอังคารจะไม่มีทางเห็น)

⚠️ **4 ลิสต์แยกกัน ห้ามยุบเป็นคะแนนถ่วงน้ำหนักเดียว** — น้ำหนักแบบ "โดด 2 = ขาด 1"
ไม่มีฐานอ้างอิง และแต่ละอาการนำไปสู่คนละการกระทำ (โทรผู้ปกครอง / ตามหาในโรงเรียน /
คุยกับเด็กและครูประจำวิชา / เรื่องการเดินทาง) รวมแล้วต้องแยกกลับอยู่ดี

⚠️ **เรียงด้วยเลขดิบ ไม่ใช่อัตราส่วน และห้ามมี `%` เวลาเรียน** —
ดู `docs/adr/0002-behaviour-stats-never-restate-attendance-percent.md`
`daysWithData` ส่งไปแสดงเป็นข้อความให้คนอ่านตีความเอง ไม่เอาไปหาร เพราะมันสะท้อน
ความขยันเช็คชื่อของครู ไม่ใช่พฤติกรรมของเด็ก

⚠️ **`classify()` รับ "ยอดนับ" ไม่ใช่แถวดิบ** — อันดับสะสมให้ SQL ยุบเป็น 1 แถวต่อ
นักเรียน×วัน ก่อน (ทั้งเทอมมีแถวรายคาบระดับ 4 แสนแถว ดึงเข้า node ไม่ไหว)
ถ้าเปลี่ยนกลับไปรับแถวดิบ อันดับสะสมจะต้องเขียนกติกาซ้ำใน SQL แล้วสองสูตรจะ drift
· `summarize(rows)` เป็นตัวแปลงสำหรับ caller ที่มีแถวอยู่แล้ว

**ส่ง 50 คน โชว์ 10** — `visible: 10` บอกหน้าจอว่าตัดที่เท่าไหร่ ปุ่ม "ดูเพิ่มเติม" กาง
ในที่ ไม่ยิง request ใหม่ (นับมาแล้วทั้งหมดอยู่ดี) · `totals[k]` = จำนวนคนที่ถึงเกณฑ์**จริง**
ใช้เป็นตัวเลขบนหัวการ์ด ไม่ใช่ `lists[k].length` ที่ถูกตัดมาแล้ว

**`subjects[]` มีเฉพาะการ์ด `skip` กับ `late`** — `away`/`fled` คือไม่เข้าเรียนทุกวิชา
ของวันนั้น บอกวิชาไปก็แค่สะท้อนว่าวิชาไหนมีคาบเยอะสุด = **ชี้นิ้วผิดวิชา** ส่งอาร์เรย์ว่างมาแทน

⚠️ **นับวิชาเฉพาะวันที่มีอาการนั้นจริง** — `ranked` เก็บ Set ของวันไว้ให้ `_attachSubjects()`
ไม่งั้นเด็กที่ขาดโรงเรียน 5 วัน + โดดฟิสิกส์ 2 วัน จะได้ 5 วันแรกโป่งใส่ทุกวิชาเท่า ๆ กัน
· query วิชาเฉพาะคนที่ติดอันดับ (`student_id = ANY($3)`) ไม่ใช่ทั้งโรงเรียน

**ช่วงเวลาเป็นสตริงตัวเดียว** — พารามิเตอร์เดียว cache key ตามค่านั้นตรง ๆ
ค่าที่ไม่รู้จักตกกลับไป `'term'` ไม่ throw (มาจาก dropdown ฝั่ง client ไม่ควรพังทั้งหน้า)

⚠️ **`'YYYY-MM'` ต้องมีขอบบนด้วย** — เดิม SQL มีแต่ `date >=` เลือก ส.ค. แล้วจะกิน
ก.ย. ต่อท้ายมาหมด · `_rangeBounds()` คืน `{from, to}` ทั้งคู่

รายการเดือนใน `months[]` มาจาก **`TermData` ของเทอมปัจจุบัน** ไม่ใช่ 12 เดือนลอย ๆ
(เทอม 1/2569 = พ.ค.–ต.ค.) · **ไม่เข้า cache** เพราะขึ้นกับ TermData ไม่ใช่ผลการนับ
ส่งกลับทุกครั้งแม้ตอน cache hit

หน้ามีแถบความคืบหน้าภาคเรียนด้วย (`#swTermProgress` → `renderTermProgressBar`)
ตัวเดียวกับหน้าปฏิทินและแดชบอร์ด

ชื่อนักเรียนในอันดับดึงจาก `users.full_name` สด (`LEFT JOIN`) ไม่ใช่
`attendance.student_name` ที่ copy ไว้ตอนเช็คชื่อ — เด็กเปลี่ยนชื่อ-สกุลแล้วแถวเก่าค้างชื่อเดิม

**4 อาการ ตัดสินที่ `classify()` ที่เดียว — ห้ามคำนวณซ้ำฝั่ง client**

| อาการ | เงื่อนไข |
|---|---|
| `late` สาย | มีคาบไหนเป็น `สาย` |
| `skip` โดด | มี `โดด` ที่ครูกด **หรือ** `ขาด` บางคาบ ขณะมี `มา`/`สาย` คาบอื่นวันเดียวกัน |
| `fled` มาแล้วหนี | **เข้าแถวแล้ว** แต่ทุกคาบที่มีข้อมูลเป็น `ขาด`/`โดด` |
| `away` ขาดโรงเรียน | ไม่มี `มา`/`สาย` เลย และไม่ได้เข้าแถว (หรือไม่มีข้อมูลเข้าแถว) |

⚠️ **`fled` กับ `away` ต้องแยกให้ออก** — "ลูกไม่ไปโรงเรียน" กับ "ลูกไปแล้วหนีออก"
คนละเรื่องกันสิ้นเชิงตอนโทรหาผู้ปกครอง ตัวชี้ขาดคือ `morning_activity.flag_status`
ซึ่งแข็งกว่าการอนุมานจากคาบเรียน

⚠️ **ตัดสินจากคาบที่มีข้อมูลเท่านั้น ไม่เดาแทนคาบที่ว่าง** — คาบที่ครูไม่ได้เช็คแยกไม่ออก
ระหว่าง "เด็กอยู่ในคาบ" กับ "ครูไม่ได้เช็ค" · ไม่มีคาบที่เช็คเลย = ไม่มีอาการ ไม่ใช่ขาด

⚠️ **`ลา` ตัดออกก่อนจำแนกเสมอ** — อนุมัติแล้วไม่ใช่ปัญหาพฤติกรรม และถ้าไม่ตัด
เด็กที่ลาครึ่งเช้าแล้วมาบ่ายจะกลายเป็น "โดดคาบเช้า"

เด็กหนึ่งคนมีได้หลายอาการพร้อมกัน (สายตอนเช้า + โดดคาบบ่าย) · เทส `test/student_watch.test.js`

⚠️ **ไม่มีตัวแปร global ชื่อ `user`** — ทุกฟังก์ชันต้องเรียก `getSessionUser()` เอง
(`src/Scripts_Academic.html:429` อ่านจาก `localStorage.pssms_user`) · อ้าง `user.xxx` ลอย ๆ
= **ReferenceError ก่อนยิง API** แล้วหน้าจอค้างที่ skeleton โดยไม่มี error ให้เห็น เพราะ
failure handler ของ `google.script.run` ยังไม่ทันถูกผูก · เคยหลุดจริงใน `openStudentProfile`

⚠️ **`Scripts_*.html` ทุกไฟล์อยู่ใน global scope เดียวกัน** — `var x` ทับ `function x`
ที่ประกาศไว้ก่อนหน้าเงียบ ๆ ตอนโหลดสคริปต์ · เคยหลุดจริง: `var _swRank` (ตัวแปรเก็บผลอันดับ)
ทับ `function _swRank()` (ตัวสร้างบล็อกในโมดัล) ทำให้โมดัลพัง ต้องเปลี่ยนชื่อเป็น `_swRankBlock`

**สีของ 4 อาการ — token เดียวที่ `:root`** (`--sw-away` `--sw-fled` `--sw-skip` `--sw-late`)
ยึดจากปุ่มเช็คชื่อของครูเป็นหลัก ครูกดปุ่มสีไหน ฝ่ายปกครองเห็นสีเดียวกัน

**ชุดสีเป็นระดับ 600 ทั้งชุด — ความสดกับความสว่างเท่ากัน ไล่ตามฮิว**

| อาการ | สี | |
|---|---|---|
| สาย | เหลืองอำพัน `--p-warning` `#d97706` | = ปุ่ม **สาย** |
| ขาดโรงเรียน | แดง `--p-danger` | = ปุ่ม **ขาด** |
| โดด | ชมพู `#db2777` | = ปุ่ม **โดด** |
| มาแล้วหนี | ม่วง `#7c3aed` | อาการที่ต้องรีบสุด ฮิวไกลจากพวกขาด |

⚠️ **ต้องอยู่ระดับความสดเดียวกัน** — เคยลองผสมเทาเข้ม `#334155` เข้ามา แล้วมันดูหลุด
ออกจากชุดทันทีเพราะไม่มีสี (เดิมก่อนหน้านั้นแย่กว่า: แดงสองเฉด + น้ำตาลสองเฉด แยกไม่ออกเลย)
เพิ่มอาการใหม่ต้องหยิบฮิวที่ยังว่างที่ระดับ 600 เหมือนกัน

⚠️ **`โดด` ต้องเป็นสีเดียวทั้งระบบ** — เคยมีสองสี (แดงเข้มในตารางย้อนหลัง เกือบดำบนปุ่ม)
ตอนนี้ทุกที่อ่านจาก `--sw-skip`: `.mg-skip` · `.btn-outline-skip` (ปุ่มเช็คชื่อ — bootstrap
ไม่มีสีนี้ ทำ outline เอง) · `.badge.sw-badge-skip` · `.sw-tag-skip`

ทั้ง 4 สีคอนทราสต์พอบนพื้นมืด ไม่ต้องมี override ใน `.dark-mode`

**CSS `sw-*` ใช้สีเตือนได้** ต่างจาก `tp-*` เพราะแต่ละแถวคือเหตุการณ์ที่เกิดแล้ว
ไม่ใช่ความคืบหน้าที่ยังไม่ถึงเวลา

### กระดานติดตามงานครู — `Page_Teacher_Progress`

**สถานะ: พักไว้ ติดป้าย "กำลังพัฒนา" ทั้งในเมนูและบนหน้า** (2 ก.ย. 2569)
ยังไม่ตัดสินว่าจะติดตามอะไรบ้างและนับยังไงให้ตรงกับงานจริง โค้ดใช้ได้ครบ เทสเขียว
แต่ตัวเลขยังไม่ควรใช้ตัดสินอะไร · **ถอดป้ายเมื่อทบทวนตัวชี้วัดเสร็จ**

ตอบคำถาม "ใครยังไม่ทำ" ของทั้งโรงเรียน — เช็คชื่อ / ตั้งค่าโครงสร้างวิชา / กรอกคะแนน
แถวคือครู กดกางเป็นวิชา×ห้อง · **แผนเต็มและเหตุผลอยู่ที่ `docs/plan-teacher-progress-board.md`**

- `functions/teacherProgressBoard.js` — `getTeacherProgressBoard()` **ไม่รับ arg** เทอมปัจจุบันเท่านั้น
- `ADMIN_OR_EXECUTIVE` (set ที่ 3 ใน `routes/gas.js`) + อยู่ใน `READONLY_ALLOWED`
- `src/Page_Teacher_Progress.html` · `initTeacherProgressPage()` + `_tpRender()` ใน `Scripts_Academic.html`
  · CSS `tp-*` ใน `Styles.html` · การ์ดสรุปบนแดชบอร์ดแอดมินเรียก RPC เดียวกัน
  (`_loadAdminProgressSummary` ใน `Scripts_Admin.html` — **ไม่ได้อยู่ใน bundle** โดยตั้งใจ
  กระดานคำนวณทั้งโรงเรียน ไม่ควรถ่วงการเปิดแดชบอร์ด แคชฝั่ง server ทำให้สองที่ใช้ผลชุดเดียวกัน)

**สามคอลัมน์นับคนละหน่วย** — เช็คชื่อ = *คาบ* · ตั้งค่าวิชา = *วิชา×ห้อง* · กรอกคะแนน = *คน*
หน่วยอยู่ที่หัวคอลัมน์ (`.tp-unit`) + คำอธิบายเต็มที่ `.tp-legend` ใต้แถบรวม — ตัวเลขเปล่า
อ่านไม่ออกถ้าไม่บอก · **เซลล์เป็นบรรทัดเดียว: `%` + แถบ** เศษส่วนเต็ม (`41 จาก 97 คาบ`)
อยู่ใน `title` ไม่ซ้อนใต้แถบ — ตัวเลขสองชั้นในตารางที่มีครู 12–40 แถวอ่านยากกว่าที่ช่วย
· `expected=0` ขึ้น `—` **ไม่ใช่ `0%`** — "ไม่มีให้ทำ" กับ "ยังไม่ได้ทำ" คนละเรื่อง
โฮมรูมจึงเป็น `—` ในคอลัมน์ตั้งค่าวิชาและคะแนน

⚠️ **ทุกคอลัมน์เป็นเศษส่วน ห้ามทำเป็นไฟแดง/เขียว** — `grade_summary` เก็บเฉพาะแถวที่ผ่าน
completeness gate อยู่แล้ว แถวว่างกลางเทอมแปลว่า "ยังไม่ถึงเวลา" ไม่ใช่ "ครูไม่ทำ"

⚠️ **โฮมรูมนับตัวเศษจาก `morning_activity` ไม่ใช่ `attendance`** — มีแถวของ class+date นั้น
= เช็คแล้ว ไม่ดูว่ากรอกครบกี่ช่องใน `area`/`duty`/`flag` · นับผิดตารางเมื่อไหร่
ครูที่ปรึกษาทุกคนจะค้าง 100% ตลอดกาลทั้งที่ทำงานครบ

⚠️ **`-` และ `CLUB_*` ไม่เข้าตัวหาร** — `-` (แนะแนว/วิถีพุทธ) ไม่มีตารางเก็บผลการเช็คเลย
ส่วนชุมนุมไม่ใช่เวลาเรียนรายวิชา ใช้ `isTrackedSubject()` ที่ล้อ `subjectPrefixOf()`

⚠️ **ตัวเศษของเช็คชื่อไม่กรอง `teacher_id`** — ครูสอนแทนเช็คแล้วคาบนั้นถูกเช็คจริง
เจ้าของคาบไม่ควรค้าง

**สูตร "คาบที่ควรสอน" ย้ายไป `lib/sessionCalendar.js`** (`slotsFromRows` + `expandSlots`)
ไฟล์นั้น **ไม่แตะ DB เลย** โดยตั้งใจ — `_expectedSessions` โหลดต่อวิชา×ห้อง
ส่วนกระดานโหลด `timetable` + `TermData` + วันหยุดครั้งเดียวแล้ว expand ทุกคู่ในหน่วยความจำ
เอา query กลับเข้าไปเมื่อไหร่ = กระดานยิง 180–450 query ต่อการเปิดหนึ่งครั้ง

### เมนู "สื่อการสอน" — `Page_Teaching_Media`

หน้ารวมการ์ดสื่อการเรียนการสอน **ครูเพิ่ม/แก้/ลบการ์ดเองได้จากในหน้า**

การ์ดมี 2 ชนิด:
- `link` — แปะลิงก์เว็บ กดแล้วเปิดแท็บใหม่ (`window.open(url, '_blank', 'noopener')`)
- `files` — **ถือไฟล์ได้หลายใบ กดแล้วเปิดอ่านในหน้าเดิม** สลับไฟล์จากสารบัญ ไม่เด้งแท็บ

- `src/Page_Teaching_Media.html` — toolbar (ค้นหา + ชิปกรองกลุ่มสาระ + ปุ่มเพิ่ม/ถังขยะ),
  `#mediaSubjectGrid`, modal `#mediaCardModal` (ฟอร์มการ์ด), modal `#mediaReaderModal` (ตัวอ่าน)
- `src/Scripts_General.html` — `initTeachingMediaPage()` + `_mediaRender()` +
  `openMediaCardForm()` / `saveMediaCardForm()` / `deleteMediaCardPrompt()` +
  `openMediaReader()` / `_mediaReaderShow()` (ตัวอ่าน) + `_mediaRenderFileList()` (จัดการไฟล์)
- `functions/mediaCards.js` — CRUD + กติกาการมองเห็น + allowlist ของ icon/สี/กลุ่มสาระ
- ตาราง `media_cards` + `media_files` (migration `db/migrations/2026-09-06-media-multifile.sql`)
- เหตุผลของทุกทางเลือกในฟีเจอร์นี้อยู่ที่ `docs/plan-media-multifile.md`
- `src/Scripts_Core.html` — `<li>` ในเมนู 3 จุด: ครูและแอดมินเป็น **เมนูย่อยท้ายกลุ่ม
  "ฝ่ายวิชาการ"** (`nav-link-sub`, สี `#00897b`) ส่วนนักเรียนเป็น `dept-btn` ระดับบน
  เพราะเมนูนักเรียนไม่มีกลุ่มฝ่าย · `PAGE_DEPT.Page_Teaching_Media = 'academic'` ·
  dispatch ใน `setupPageContent`

**กติกาการมองเห็น** (เทสต์อยู่ที่ `test/media_cards.test.js`):

- ครูและ Admin เห็นทุกใบ · นักเรียนเห็นเฉพาะใบที่ระดับชั้นตัวเองอยู่ใน `visible_levels`
- `visible_levels` ว่าง = **ครูเท่านั้น** และเป็นค่า default ตอนสร้างการ์ด — กันเฉลย
  กับข้อสอบหลุด ฟอร์มจะเตือนก่อนบันทึกถ้าครูไม่เลือกชั้น
- ⚠️ **กรองที่ SQL เสมอ** ห้ามส่งการ์ดที่นักเรียนไม่ควรเห็นออกไปแล้วซ่อนฝั่ง client
- ⚠️ **ระดับชั้นต้อง query สดจาก `users.department` ห้ามใช้ `user.dept` ใน JWT** —
  token อายุ 90 วัน เด็กเลื่อนชั้นแล้ว dept ค้างชั้นเก่าเกือบ 3 เดือน

**ความปลอดภัยของค่าที่ครูกรอก**:

- `icon` / `color` / `subject_group` ตรวจด้วย allowlist ใน `functions/mediaCards.js`
  ตัวเดียวกับที่ `getMediaCardOptions` ส่งไปสร้างฟอร์ม — เพิ่มตัวเลือกแก้ที่เดียว
- `url` รับเฉพาะ `http:` / `https:` (บล็อก `javascript:` และ `data:` ที่การ escape
  ฝั่ง client ช่วยอะไรไม่ได้)
- `_mediaCardEl()` สร้างการ์ดด้วย `createElement` + `textContent` ล้วน
  **ห้ามเปลี่ยนกลับไปต่อ HTML string** เพราะเนื้อหาการ์ดมาจากครูคนอื่น
- ปักหมุด (`is_featured`) เป็นของ Admin เท่านั้น ครูตั้งเองไม่ได้แม้ในการ์ดตัวเอง
- ครูแก้/ลบได้เฉพาะการ์ดที่ `created_by` เป็นตัวเอง · การกู้คืนจากถังขยะเป็น ADMIN_ONLY
- ลบเป็น soft delete (`deleted_at`) ไม่ใช่ลบจริง
- ปุ่ม "แชร์ไป Google Classroom" เปิด `https://classroom.google.com/share?url=...` ตรง ๆ
  **ไม่ได้โหลด widget `platform.js` ของ Google** — ไม่ต้องพึ่ง script ภายนอก ไม่ใช้ Classroom API
  ไม่ต้อง OAuth ไม่ต้อง verification · ขึ้นเฉพาะการ์ดแบบลิงก์ เพราะการ์ด `files` ใช้ลิงก์
  แบบมีตั๋วอายุสั้น แชร์ไปแล้วเปิดไม่ได้ · ทุกคนที่เห็นการ์ดกดแชร์ได้ ไม่จำกัดเจ้าของ

`MEDIA_SUBJECTS` ใน `Scripts_General.html` **ไม่ใช่แหล่งความจริงแล้ว** — เหลือหน้าที่เดียว
คือรายการสำรองตอน `getMediaCards` ล้มเหลว (ขึ้นแถบเตือน `#mediaFallbackWarn` คู่กัน
ไม่แสดงเงียบ ๆ เหมือนของจริง) แก้การ์ดจริงทำในหน้าเว็บ ไม่ต้อง deploy

- เว็บวิชาเป็น static site แยกโปรเจกต์ ไม่ได้อยู่ใน repo นี้ — อยู่ที่
  `../สื่อการสอน/<วิชา>/` deploy แยกบน Vercel เพราะ push `main` ของ repo นี้
  = deploy production ทันที ไม่ควรเอาเนื้อหาเรียนกับ PDF หลายสิบ MB มาปน
- ไอคอนในการ์ดใช้ `background: <สีวิชา>; color:#fff` ไม่ใช่สีอ่อน + ตัวอักษรสีเดียวกัน
  เพราะบน dark mode พื้นอ่อน 13% กับตัวอักษรสีเดิม contrast ต่ำจนอ่านไม่ออก
**การ์ดชุดไฟล์ (`card_type = 'files'`)**:

- **1 การ์ด = หลายไฟล์** แถวไฟล์อยู่ใน `media_files` (`card_id` FK `ON DELETE CASCADE`)
  ไม่ใช่คอลัมน์บน `media_cards` และไม่ใช่ JSONB — `purgeExpiredCards` กับ
  `getMediaStorageStatus` ยืนบน `file_key` / `sum(file_size)` ที่เป็นคอลัมน์จริง
  และเพิ่ม/ลบทีละใบบน JSONB คือ read-modify-write ทั้ง array ที่อัปพร้อมกันแล้วทับกันหาย
- ⚠️ `ON DELETE CASCADE` เป็น **ตาข่ายกันแถวกำพร้า ไม่ใช่ตัวลบไฟล์** — ต้องลบ object
  บนที่เก็บก่อนเสมอ ไม่งั้น cascade กินแถวไปแล้วไฟล์ค้างตลอดกาลโดยไม่มีอะไรชี้ถึง
- ที่เก็บไฟล์อยู่หลัง adapter `lib/storage/` เลือกด้วย `STORAGE_DRIVER`
  `disk` (dev + เทสต์) / `s3` (production, Cloudflare R2) — เหตุผลที่ไม่ใช้ Drive,
  Railway Volume, หรือ Postgres bytea อยู่ในหัวไฟล์ `lib/storage/s3.js`
- **ตั้งค่าไม่ครบ = ปิดฟีเจอร์อัปโหลด** ไม่ใช่เขียนลงที่ชั่วคราวแล้วบอกว่าสำเร็จ
  (`uploadEnabled=false`, endpoint 503, Admin เห็นแถบสถานะ) — การ์ดลิงก์ต้องใช้ได้เสมอ
- **เปิดไฟล์**: `getMediaFileTicket(fileId)` ตรวจ `visible_levels` **ของการ์ดแม่**
  แล้วให้ driver ออก URL อายุสั้น · `s3` → presigned URL เบราว์เซอร์โหลดจาก R2 ตรง
  **Railway ไม่แตะไฟล์** · `disk` → ตั๋ว JWT ชี้ `GET /api/media/file/media/:fileId?t=`
  ซึ่ง **mount เฉพาะ driver disk** · ทั้งสองแบบตรวจสิทธิ์ตอน *ออก* URL ไม่ใช่ตอนเสิร์ฟ
  เพราะ `iframe`/`window.open` แนบ Authorization header ไม่ได้ (JWT อยู่ใน localStorage)
- ⚠️ **`id` ในตั๋วคือ `media_files.id` ไม่ใช่ card id** และ SQL ที่เสิร์ฟไฟล์ต้อง join
  กลับหา `media_cards` เพื่อเช็ค `deleted_at` — ไม่งั้นตั๋วที่ออกก่อนลบยังเปิดได้
- **อายุตั๋วของสื่อการสอนคือ 1 ชม.** ไม่ใช่ 5 นาทีเหมือนสารบรรณ (`MEDIA_URL_TTL_SECONDS`,
  ส่งเป็น `ttlSeconds` เข้า `getFileUrl`) เพราะ **PDF viewer ของเบราว์เซอร์โหลดไฟล์ใหญ่
  แบบ Range request ทยอยขอตอนเลื่อน** — ตั๋วตายระหว่างอ่าน = PDF ค้างกลางเล่มเงียบ ๆ
  ราคาที่จ่ายคือ URL ที่หลุดออกไปใช้ได้ 1 ชม. · `s3` มีเพดาน `MAX_URL_TTL_SECONDS`
- `media_cards.url` ของการ์ด `files` **เป็นค่าว่างเสมอ** และแก้จากฟอร์มไม่ได้
- **อัปโหลดผ่าน backend เสมอ** ทั้งสอง driver — `POST /api/media/upload/:cardId`
  (`routes/media.js`) **เส้นแบ่งคือ binary ไป REST ที่เหลือไป `/api/gas`**
- ⚠️ **การ์ดถูกสร้างก่อนด้วย `saveMediaCard` แล้วค่อยแนบไฟล์ทีละใบ** — client ยิงเรียงกันเอง
  ไม่ใช่ก้อนเดียวหลายไฟล์ · multer พักสื่อลงดิสก์ชั่วคราว ตรวจ magic bytes จากหัวไฟล์
  แล้ว `putStream` ไปที่เก็บ จึงไม่ถือทั้งไฟล์ใน RAM · ลบไฟล์พักทั้งสำเร็จและผิดพลาด
  S3 เซ็นครั้งเดียวแล้ว native fetch เพราะ retry stream ที่อ่านไปแล้วไม่ได้
  (สารบรรณยังใช้ `memoryStorage()` เพดาน 10MB) · ล้มใบเดียวไม่ล้มทั้งชุด
  ปิดหน้ากลางคัน = ได้การ์ดเปล่า ซึ่ง **นักเรียนไม่เห็น (กรองที่ SQL) ครูเห็นพร้อมป้าย**
- ด่านตรวจ: 100MB/ไฟล์, **magic bytes** (`ALLOWED_EXTS = pdf/jpg/png` — ไม่รับ docx
  เพราะ `types.js` เสิร์ฟเป็น attachment เปิดในหน้าเดิมไม่ได้), เพดาน 50 ไฟล์/การ์ด,
  โควตารวมของโรงเรียน `MEDIA_QUOTA_GB` (เกิน → **507** ไม่ใช่ 400 เพราะครูแก้เองได้)
  — ตรวจทุกอย่างให้ครบ *ก่อน* เขียนไฟล์เสมอ (insert ล้ม → ลบไฟล์ทิ้ง)
- ⚠️ **rate limit นับเป็นไบต์ ไม่ใช่จำนวนครั้ง** (500MB/ชม./คน) — เจตนาเดิมคือกันพื้นที่
  ที่ใช้ร่วมกันทั้งโรงเรียน · เพดาน 20 ครั้ง/ชม. แบบเดิมทำให้อัปหนังสือ 30 บทไม่ได้เลย
- ⚠️ **busboy ถอด `filename` เป็น latin1** ชื่อไฟล์ภาษาไทยจะเป็น mojibake ตั้งแต่รับเข้ามา
  `decodeFilename()` แปลงกลับ อย่าถอดออก
- ชื่อไฟล์ในที่เก็บเป็น hex สุ่มล้วน ไม่เอาชื่อที่ครูตั้งมาประกอบ (กัน path traversal
  และปัญหา encoding) — ทั้งสอง driver ตรวจซ้ำอีกชั้นแม้ค่าจะมาจาก DB
- **จัดการไฟล์รายใบ**: `getMediaCardFiles` / `deleteMediaFile` / `renameMediaFile` /
  `reorderMediaFiles` · `media_files.label` ว่าง = ใช้ `file_name` (ล้าง label =
  กลับไปใช้ชื่อไฟล์เดิม) · เรียงด้วยปุ่ม ↑↓ ไม่ใช่ drag-drop (มือถือใช้ไม่ได้จริง)
- ⚠️ **ลบไฟล์เดี่ยว = ลบจริงทันที ไม่มีถังขยะระดับไฟล์** — ถังขยะ 30 วันมีที่เดียวคือ
  `media_cards.deleted_at` · เพิ่ม `deleted_at` ที่ตารางไฟล์ = สถานะ 2 ที่ ซึ่งเคยพังมาแล้ว
  และทำให้ "กู้คืนการ์ด" ต้องตอบว่ากู้ไฟล์ที่ลบแยกด้วยไหม
- **ถังขยะ 30 วันไม่แตะไฟล์**: ลบ = ไม่ทำอะไรกับ storage, กู้คืน = ล้าง `deleted_at`
  (จึงไม่มีทางกู้แล้วได้การ์ดที่เปิดไฟล์ไม่ได้) · พ้น 30 วัน `purgeExpiredCards()`
  **ลบ object ทุกใบก่อน แล้วค่อยลบแถวการ์ด** ใบไหนลบไม่ผ่าน = ข้ามการ์ดนั้นทั้งใบ
  ไว้รอบหน้า (ใบที่ลบไปแล้วหายจากตารางแล้ว รอบหน้าเดินต่อจากที่ค้าง) ·
  รันตอน boot ต่อจาก migration ไม่มี cron
- **1 bucket + 1 token ต่อ 1 โรงเรียน** จำกัด blast radius ตอน key หลุด — วิธีตั้งอยู่ใน `WEB_DEV.md`
- driver `s3` เป็น path ที่ production ใช้แต่เทสต์อัตโนมัติไม่ครอบ (ไม่มี R2 ตอนรันเทส)
  `test/storage.test.js` ล็อกเท่าที่ล็อกได้: การตรวจ key, รูปทรง presigned URL, การปิดตัวเองเมื่อ env ไม่ครบ
  **แก้ `lib/storage/s3.js` แล้วต้อง smoke test บน production จริง**

**ตัวอ่าน (`#mediaReaderModal`)**:

- **PDF วาดด้วย pdf.js ลง `<canvas>`** (โหลดจาก cdnjs ตอนเปิด PDF ใบแรกเท่านั้น
  ไม่ใช่ตอนเข้าเมนู) · รูปใช้ `<img>` ตามปกติ
- ⚠️ **ทำไมไม่ใช้ `<iframe>` เป็นทางหลัก**: รอบแรกเลือก iframe เพื่อเลี่ยงการตั้ง CORS
  ต่อ bucket แล้วปล่อยจริงพบว่า **iOS Safari เรนเดอร์ PDF ใน iframe ได้แค่หน้าแรก
  และเลื่อนไม่ได้** — ตัวอ่านใช้ไม่ได้เลยบน iPad ที่ครูใช้สอนหน้าห้อง
  แก้ด้วย CSS ไม่ได้ เป็นพฤติกรรมของ WebKit เอง
- pdf.js `fetch` ข้าม origin จึง **ต้องตั้ง CORS บน bucket ของทุกโรงเรียน**
  (`AllowedHeaders: range` + expose `content-range` เพราะขอไฟล์ทีละช่วง —
  ดู `docs/setup-new-school.md`) · **ไม่ตั้ง = ตกไปใช้ `<iframe>` พร้อมแถบเหลืองบอกเหตุผล**
  ไม่ใช่จอว่าง โรงเรียนเดิมจึงไม่พังระหว่างทยอยตั้งค่า
- ⚠️ **ปุ่ม "แท็บใหม่" ห้ามลบ** — เป็นทางหนีสุดท้ายเมื่อทั้ง pdf.js และ iframe ใช้ไม่ได้
- วาด **เฉพาะหน้าที่เลื่อนมาถึง** ด้วย IntersectionObserver — สแกนทั้งเล่ม 200 หน้า
  ถ้าวาดรวดเดียวคือค้างหลายวินาทีและกิน memory จนแท็บตาย · จองขนาด canvas ไว้ก่อน
  scrollbar จะได้ยาวถูกตั้งแต่แรก
- คูณ `devicePixelRatio` ตอนวาด ไม่งั้นสแกนบนจอ retina เบลอจนอ่านไม่ออก
- ⚠️ **กดสลับไฟล์เร็วกว่าไฟล์โหลดเสร็จได้** — ทุกงานวาดถือ token ที่เช็ค
  `_mediaState.reader` กับ `index` ก่อนแตะ DOM และ `r.cleanups` ต้องถูกเรียก
  ทั้งตอนสลับไฟล์และตอนปิด modal ไม่งั้น canvas ของใบเก่ายังวาดต่อเบื้องหลัง
- `getMediaCardFiles(cardId, wantFileId)` **คืนตั๋วของไฟล์ที่จะเปิดมาในรอบเดียวกัน** —
  ไม่งั้นมี round-trip ที่สองคั่นระหว่างกดปุ่มกับตอนไฟล์เริ่มโหลด · ไฟล์ที่เหลือยังขอทีละใบ
  และ client cache ตั๋วไว้ทั้งรอบการอ่าน + prefetch ใบข้างเคียงไว้ล่วงหน้า
- `_mediaPreconnect()` เปิดคิว DNS/TLS ไป R2 ตั้งแต่ได้ URL แรก — ไฟล์อยู่คนละโดเมน
  กับตัวเว็บ handshake แรกกินหลายร้อย ms บนเน็ตมือถือ
- จำไฟล์ล่าสุดที่เปิดใน `localStorage['mediaLastFile_<cardId>']` ·
  **ไม่จำเลขหน้าใน PDF** — iframe ข้าม origin อ่านตำแหน่ง scroll ไม่ได้
- viewer ของเบราว์เซอร์มีปุ่มดาวน์โหลด/พิมพ์ติดมาเอง **กันไม่ได้** — นักเรียนที่เห็นการ์ด
  โหลดไฟล์เก็บได้ ซึ่งเป็นจริงอยู่แล้วก่อนหน้านี้ ไม่ได้แย่ลง
- หน้ารวม (`getMediaCards`) ส่งแค่ `fileCount` / `totalSize` **ไม่ส่งสารบัญ** —
  50 การ์ด × 30 ไฟล์ = 1,500 แถวยัดมาทุกครั้งที่เข้าเมนู · สารบัญขอตอนกดเปิดอ่าน
- **ย่อรูปฝั่ง client ก่อนอัป** (`_mediaShrinkImage`, ด้านยาว 2000px, ข้ามไฟล์ < 1MB)
  ไม่ลง `sharp` ที่ Railway · ⚠️ **PNG ต้อง export กลับเป็น PNG** — `toBlob('image/jpeg')`
  จะทำให้พื้นโปร่งใสกลายเป็นพื้นดำทั้งใบ

### เครื่องสำรอง/กู้คืนโรงเรียน — `tools/school-archive/`

image ที่ `pssms-ops` (repo `pssms-site`) สร้างเป็น service ชั่วคราวใน Railway project ของ
โรงเรียนตอน **ยุติให้บริการ** แล้วลบทิ้งพร้อม project · ไม่ใช่ส่วนของแอป ไม่ถูก require จาก `server.js`

| `ARCHIVE_MODE` | ทำอะไร |
|---|---|
| `backup` | ยืนยันว่าเว็บโรงเรียนหยุดเขียนด้วย freeze id ของงานนี้ (`/api/service-status`) → ตั้ง DB อ่านอย่างเดียว → `pg_dump` + ไฟล์แนบทุกใบ เข้ารหัส AES-GCM ขึ้น R2 → โหลดกลับมากู้ลง Postgres ชั่วคราวเทียบจำนวนแถวทุกตาราง → เขียน manifest ที่เซ็น HMAC แล้วรายงาน `verified` |
| `restore` | ฐานปลายทางต้องว่าง · กู้ DB + ไฟล์แนบลงที่ใหม่ ตรวจ checksum ทุกใบ แล้วรายงาน `restored` |
| `unfreeze` | ล้างค่าอ่านอย่างเดียวของ DB (ใช้ตอน "เปิดโรงเรียน" หลังมีชุดสำรองแล้ว) |

- รายงานความคืบหน้าไปที่ `POST /api/service-jobs/<job>/report` ของเว็บขายเท่านั้น
  (`ARCHIVE_CALLBACK_ORIGIN` ค่าเริ่มต้น `https://pssms.app`) · ข้อความ error ผ่าน allowlist
  ไม่ส่ง stderr ของ pg ออกไปเพราะอาจมีข้อมูลนักเรียน
- ⚠️ **รูปแบบไฟล์ (`PSSMSA1\n` + iv + ciphertext + tag, AAD = `slug\nobjectKey`) และ manifest
  ถูกอ่านซ้ำโดย `src/ops/archiveCrypto.js` ของ pssms-site** ก่อนอนุญาตให้ลบ Railway
  แก้ฝั่งเดียว = ops ปฏิเสธชุดสำรองทุกชุด (หรือแย่กว่านั้นคือยอมรับชุดที่ตรวจไม่ได้)
- ⚠️ **เครื่องสำรองของงานเดียวกันอาจถูก Railway เปิดซ้อนหลายตัว** (สร้าง service + ตั้ง env + redeploy
  ตกในวินาทีเดียวกัน) — เคยเกิดจริงกับโรงเรียนทดสอบ: ตัวที่สองเขียน `database.dump.enc` ทับหลังตัวแรก
  เซ็น manifest แล้ว ชุดสำรองกู้คืนไม่ได้ทั้งที่ Railway ถูกลบไปแล้ว · กันไว้สองชั้น: ตัวแรกจอง
  `<prefix>/locks/<mode>-<job>-<ARCHIVE_ATTEMPT>.json` แบบเขียนครั้งเดียว ตัวที่ช้ากว่าออกเงียบ ๆ
  ไม่รายงานอะไร · และ PUT ทุกไฟล์ใช้ `If-None-Match: *` เขียนทับของเดิมไม่ได้ ·
  `ARCHIVE_ATTEMPT` ต้องใหม่ทุกครั้งที่ ops สั่งรัน ไม่งั้นงานที่สั่งรันซ้ำจะติดล็อกของรอบก่อน
- ⚠️ **image ใช้ client PostgreSQL 18 แต่ Postgres ของ Railway เป็นรุ่น 16** — `pg_restore` รุ่นใหม่ใส่
  `SET transaction_timeout = 0;` ซึ่งรุ่น 16 ไม่รู้จัก แล้วกู้คืนล้มทั้งชุด (เกิดจริงกับโรงเรียนทดสอบ)
  ทั้งตอนทดลองกู้คืนและกู้คืนจริงจึงผ่าน `restoreDump()`: แปลงเป็น SQL → ตัดค่าที่ปลายทางไม่รู้จัก
  เฉพาะส่วนหัว (`stripUnsupportedSettings` ดูจาก `server_version_num`) → `psql --single-transaction`
- image สร้างจาก `.github/workflows/archive-runner-rehearsal.yml` ทุก push ขึ้น `main` ที่แตะโฟลเดอร์นี้
  ops ใช้ผ่าน **digest** (`ARCHIVE_RUNNER_IMAGE`) จึงไม่เปลี่ยนเครื่องที่ใช้อยู่จนกว่าจะตั้ง digest ใหม่เอง
- เทส `test/school_archive.test.js` สร้าง Postgres ชั่วคราวด้วย `initdb` (ข้ามเมื่อรันเป็น root
  หรือไม่มี initdb ใน PATH) R2/เว็บโรงเรียนเป็นของปลอม · ส่วนที่ยังไม่มีเทสครอบ: `store.cjs` กับ R2 จริง

### การแจ้งเตือนในแอป — `functions/notifications.js`

แจ้งบุคลากรเมื่อมีเหตุการณ์ที่เกี่ยวกับตัวเอง เก็บในตาราง `notifications` (นักเรียนเรียกไม่ได้)

| RPC | args | คืน |
|---|---|---|
| `getNotifications` | ไม่มี | `{unread, items:[{id,kind,title,body,page,read,createdAt}]}` ล่าสุด 30 รายการ · `READONLY_ALLOWED` |
| `markNotificationsRead` | `(ids)` | ไม่ส่ง/`null` = อ่านทั้งหมด · `[]` = ไม่ทำอะไร |

| `kind` | เกิดจาก | แจ้งใคร → `page` |
|---|---|---|
| `leave_request` | `saveLeaveRequest` | Admin/Executive ทุกคนยกเว้นผู้ยื่น → `Page_Leave_Admin` |
| `leave_result` | อนุมัติ/ปฏิเสธ, `adminCreateLeave` ที่อนุมัติเลย | เจ้าของใบลา → `Page_Leave_Request` |
| `substitute_assigned` | `assignSubstitute` `saveSubstituteAssignment` `applyAutoAssign` | ครูสอนแทน → `Page_Dashboard_Teacher` |
| `substitute_cancelled` | ถอด/เปลี่ยนครู, `deleteLeave` (เฉพาะวันนี้เป็นต้นไป), ปิดบัญชีครูเจ้าของคาบ | ครูที่เคยถูกจัด → หน้าเดียวกัน |
| `sarabun_assigned` | `saveSarabun` `requestSarabunNumber` เมื่อผู้รับผิดชอบเปลี่ยนเป็นคนอื่น | ผู้รับผิดชอบ → `Page_General` |

- ⚠️ **แจ้งเตือนพังต้องไม่ทำให้งานหลักล้ม** — เรียกหลัง commit เท่านั้น และทุกตัวกลืน error แล้ว log
- ⚠️ **ไม่ใส่เหตุผลการลาในข้อความ** · ไม่แจ้งคนที่เป็นผู้กดเอง · ผลเดิมซ้ำ/ครูคนเดิมไม่แจ้งอีก
- `user_id` เก็บเป็นตัวพิมพ์เล็ก ทุก query กรองด้วย id จาก JWT · เก็บ 90 วัน (ลบตอนมีแจ้งเตือนใหม่)
- คาบสอนแทนชี้ไปแดชบอร์ดครู ไม่ใช่หน้าตารางสอนรายสัปดาห์ (หน้านั้นไม่มีคาบสอนแทน)
  · ผู้รับที่เป็น Admin/Executive ได้ `Page_Substitute_Admin` เพราะเมนูไม่มีแดชบอร์ดครู
- `title`/`body` มีข้อความที่คนพิมพ์ปน หน้าเว็บต้องใช้ `textContent`
- หน้าเว็บ: กระดิ่งบนแถบบน (`_nt*` ใน `Scripts_Core.html`, CSS `nt-*`) ดึงใหม่ทุก 60 วิเฉพาะตอนแท็บเปิดอยู่
  · toast "มีแจ้งเตือนใหม่" ดูจาก **id ที่สูงกว่าเดิม ไม่ใช่ยอด unread** — โหมดอ่านอย่างเดียวบันทึก "อ่านแล้ว" ไม่ได้
  ยอดจะเด้งกลับทุกนาที · คำตอบของคำขอเก่าหรือของบัญชีก่อนหน้าถูกทิ้งด้วย `_ntState.seq`
  · `showToast` ใส่ด้วย innerHTML ห้ามส่งข้อความจากแจ้งเตือนเข้าไป · เทส `test/notifications_client.test.js`
- เพิ่มเหตุการณ์ใหม่: เขียนฟังก์ชันสร้างข้อความในไฟล์นี้ แล้วเรียกหลังงานหลักสำเร็จ · เทส `test/notifications.test.js`

### แจ้งปัญหา — `functions/problemReports.js`

ครูกดแจ้งปัญหาจากในแอป แล้วคำแจ้งวิ่งไป**หลังบ้านกลางของผู้ขาย** ไม่ได้อยู่ที่โรงเรียน

| ทาง | ชื่อ | หมายเหตุ |
|---|---|---|
| RPC | `createProblemReport(payload)` | คนที่ล็อกอินได้เรียกได้ · อยู่ใน `READONLY_ALLOWED` |
| REST | `POST /api/media/problem-report/:id/attachment` | รูปเท่านั้น (`jpg` `png` `webp`) ≤ 8MB ไม่เกิน 3 ใบ |
| สาธารณะ | `GET /api/app-info` | บอกเวอร์ชัน/build ให้ทะเบียนลูกค้ายิงดูได้โดยไม่ต้องล็อกอิน |

- ⚠️ **อยู่ใน `READONLY_ALLOWED` โดยตั้งใจ** — โรงเรียนที่ licence หมดแล้วต้องแจ้งได้ว่า
  ระบบพัง การแจ้งปัญหาไม่ได้แก้ข้อมูลของโรงเรียน เอาไปไว้หลังกำแพงเงินไม่ได้
  ด้วยเหตุผลเดียวกับพิมพ์ ปพ.5
- ⚠️ **`schoolName` อ่านจาก `getSystemConfig` ฝั่ง server ไม่ใช่จากเบราว์เซอร์** —
  ค่าที่ client ส่งมาระบุตัวโรงเรียนไม่ได้
- ⚠️ **ไฟล์แนบไม่ได้เก็บไว้ที่โรงเรียน** — ส่งต่อไปปลายทางระหว่างที่ request ยังเปิดอยู่
  ตาราง `problem_reports` เก็บแค่หลักฐานว่าส่งอะไรไปเมื่อไหร่ · ไม่มี endpoint ให้เปิด
  ไฟล์กลับจาก deployment ของโรงเรียน
- **ไม่ตั้ง env = ปุ่มยังกดได้** แถวลง DB แล้วค้าง `pending` (ไม่ใช่ throw ใส่หน้าคนแจ้ง)
  · ปลายทางล่ม/ช้าเกิน 15 วิ ก็ `pending` เหมือนกัน — **ยังไม่มีตัวส่งซ้ำ**
- แนบไฟล์ได้เฉพาะเจ้าของคำแจ้ง (`ownerReport` เทียบ `reporter_id` กับ `user.id` จาก JWT)
- `webp` ถูกเพิ่มใน `lib/storage/types.js` เพราะมือถือถ่ายมาเป็น webp
  ⚠️ **magic bytes ของ webp อยู่ที่ byte 8 ไม่ใช่ byte 0** (RIFF container) ตัวจับชนิดไฟล์
  จึงเปลี่ยนจากเทียบ prefix ล้วนเป็นเรียก `matches()` ต่อชนิด
- `problem_reports.id` เป็น `gen_random_uuid()` — เป็นฟังก์ชัน core ตั้งแต่ PostgreSQL 13
  ไม่ต้องเปิด pgcrypto (ต่างจาก sha256 ใน `db/adminIssued.js` ที่เลี่ยงไปคิดใน node)
- เทสอยู่ที่ `test/problem_reports.test.js`

### สถิติการใช้งานรวม — `lib/usageAnalytics.js`

เก็บเฉพาะยอด cumulative รายวันใน `usage_analytics_daily` แล้วส่งเบื้องหลังไป
`POST /api/analytics/ingest/daily` ของเว็บกลาง การส่งซ้ำใช้ max-upsert จึงไม่บวกยอดซ้ำ
และปลายทางล่มต้องไม่ทำให้คำสั่งหลักของโรงเรียนล้มตาม

- นับ login สำเร็จแยกบทบาท และจำนวนครั้งที่บันทึกเช็คชื่อ/คะแนน/ตารางสอนสำเร็จ
- ไม่ส่งชื่อ username/student ID ห้อง วิชา คะแนน IP path user-agent args หรือข้อความอิสระ
- ใช้ `PSSMS_ANALYTICS_*` ถ้าตั้งไว้ มิฉะนั้นใช้กุญแจชุดเดียวกับ `PSSMS_SUPPORT_*`
- เก็บข้อมูลรายวันไม่เกิน 13 เดือนทั้งฝั่งโรงเรียนและส่วนกลาง
- เพิ่ม handler ที่ต้องนับให้แก้ allowlist ใน `lib/usageAnalytics.js` อย่างตั้งใจ

### งานสารบรรณ — สิทธิ์และไฟล์แนบ

⚠️ **ตัวตนมาจาก JWT เท่านั้น ห้ามรับ `userName`/`role`/`requester` จาก client**

เดิม `getSarabunHistory([userName, role])` รับมาจาก args แล้วเชื่อตรง ๆ และไม่อยู่ใน
allowlist ไหนเลย → ใครที่ล็อกอินได้ (รวมนักเรียน) ส่ง `role='TEACHER'` ก็อ่านทะเบียน
ทั้งโรงเรียนได้ · `saveSarabun` ก็รับ `requester` จาก client → สร้างเอกสารในนามคนอื่นได้

ตอนนี้:
- `getSarabunHistory` / `getSarabunFileTicket` อยู่ใน `TEACHER_OR_ADMIN` และอ่าน role จาก JWT
- `requester` มาจาก **`users.full_name` query สดจาก DB** ไม่ใช่ `user.name` ใน token
  (token อยู่ได้ 90 วัน ครูเปลี่ยนชื่อ-สกุลแล้วจะได้ชื่อเก่าติดเอกสารใหม่)
  Admin ระบุแทนคนอื่นได้ (ธุรการกรอกให้ครู) ครูทั่วไปเป็นตัวเองเสมอ
- ฟอร์มทะเบียนคำสั่ง/หนังสือรับ/หนังสือส่งแสดงช่อง **ผู้รับผิดชอบ** และใช้ชื่อนั้น
  เป็น `requester`: Admin เลือกครูผู้รับผิดชอบแทนได้ ส่วนครูทั่วไปยังถูก backend
  ผูกกับบัญชีของตนเองเสมอ
- **ครูและ Admin เห็นทุกรายการและเปิดไฟล์แนบได้หมด** — เป็นทะเบียนกลางของงานธุรการ
  **ไม่ใช่ที่เก็บเอกสารลับ** (เรื่องบุคคล เงินเดือน วินัย ไม่ควรแนบที่นี่)
  ถ้าวันหนึ่งต้องการจริง เพิ่มคอลัมน์ `confidential` + เงื่อนไขเดียวใน query
- **เขียน (แก้ไขทะเบียน + แนบไฟล์) ได้เฉพาะผู้รับผิดชอบหรือ Admin** — ครูคนอื่น
  อ่าน/เปิดไฟล์ได้อย่างเดียว ตรวจด้วย `_assertOwnsSarabun(user, row, msg)` ใน
  `functions/sarabun.js` · **เจ้าของคือ `sarabun.requester_id` (= `users.username`)
  ไม่ใช่ชื่อที่แสดง** (`db/migrations/2026-09-02-sarabun-requester-id.sql`)

  | สภาพแถว | ใครเขียนได้ |
  |---|---|
  | `requester_id` มีค่า | คนที่ `username` ตรงเท่านั้น + Admin — **ไม่ดู `requester` เลย** |
  | `requester_id` NULL | ตกไปเทียบ `requester` กับ `users.full_name` สดของผู้เรียก |
  | NULL + ชื่อว่าง/ไม่ตรงใคร | Admin เท่านั้น |

  ⚠️ **มี `requester_id` แล้วห้ามเอาชื่อมาร่วมตัดสิน** — ครูเปลี่ยนชื่อ-สกุลต้องยังเป็น
  เจ้าของเอกสารเก่าของตัวเอง นั่นคือเหตุผลทั้งหมดของคอลัมน์นี้
  · `requester` เหลือหน้าที่เดียวคือ**ชื่อที่แสดง**
  · migration backfill `requester_id` จากชื่อที่ตรง `users.full_name` เป๊ะ — บน production
  ตรง 117/153 แถว อีก 34 แถวเก็บชื่อย่อ (`ครูพิสิษฐ์`) หรือสองคนในช่องเดียว
  (`ครูชลวิทย์, ครูศิกษก`) จึงเป็น NULL โดยตั้งใจ
  · **ทางแก้แถว NULL: Admin แก้ทะเบียนแล้วใส่ชื่อเต็มให้ตรง `users.full_name`** —
  `resolveRequester` หา `username` ให้แล้วปั๊ม `requester_id` ทันที ไม่มีสคริปต์แก้เป็นชุด
  (ครูที่แก้แถวเก่าของตัวเองผ่านกติกาสำรองได้ ก็ปั๊ม id ให้แถวนั้นเองระหว่างทาง)
  · `resolveRequester(user, given)` คืน `{ name, id }` — ครูทั่วไป `id = user.id` จาก JWT
  · Admin พิมพ์ชื่ออิสระที่ไม่ตรงใคร → `id = NULL` (ไม่มีใครเป็นเจ้าของ สงวนให้ Admin)
  · ทุก write path ปั๊ม `requester_id`: `requestSarabunNumber` (batch INSERT…unnest)
  และทั้ง INSERT/UPDATE ของ `saveSarabun`
  · `attachSarabunFile` ตรวจ**ก่อน** `storage.put` เสมอ · `saveSarabun` path UPDATE
  โหลดแถวเดิมมาตรวจก่อน (id ไม่มีจริง → throw ไม่ใช่เงียบ) แล้วค่อยเขียนค่าที่ resolve ใหม่
  · `getSarabunHistory` ติดธง `mine` ต่อแถวด้วยกติกาเดียวกันเป๊ะ (query ชื่อผู้เรียก
  ครั้งเดียว ใช้เฉพาะสาขาแถวเก่า) ให้ frontend ซ่อน/แสดงปุ่มแนบไฟล์-แก้ไข —
  server เป็นคนบังคับจริงเสมอ

**ตัวกรองประเภท**: เลือกประเภทในฟอร์มขอเลข (`#docType`) จะตั้ง `#filterSarabunType`
ฝั่งขวาให้ตรงกันแล้วกรองทันที (`syncSarabunTypeFilter`) — ครูขอเลขประเภทไหนมักอยากดู
ของประเภทเดียวกันเพื่อเทียบเลขล่าสุด · ⚠️ ค่าใน `<option>` ของสอง select ต้องตรงกัน
แก้ที่ใดที่หนึ่งต้องแก้อีกที่ ไม่งั้นตัวกรองจะเงียบ ๆ ไม่ตรง (ประเภทที่ไม่รู้จัก → แสดงทั้งหมด
ดีกว่าโชว์ตารางว่าง)

**ไฟล์แนบ** — 1 ไฟล์ต่อ 1 ทะเบียน ใช้ `lib/storage/` ตัวเดียวกับสื่อการสอน:

- `POST /api/media/sarabun/:id` — **PDF / JPEG / PNG / DOCX** 10MB
  รับรูปเพราะครูถ่ายรูปหนังสือราชการด้วยมือถือเป็นปกติ บังคับให้แปลงเป็น PDF ก่อน
  = ครูกลับไปส่งไลน์เหมือนเดิม
- **`.docx` เท่านั้น ไม่รับ `.doc`/`.docm`** — .doc (OLE2) และ .docm เก็บ macro ได้
  ส่วน .docx เก็บไม่ได้ตามสเปก · เสิร์ฟเป็น `Content-Disposition: attachment`
  บังคับดาวน์โหลด ไม่ให้เบราว์เซอร์พยายามเรนเดอร์
- ชนิดตัดสินจาก **magic bytes** เท่านั้น (`lib/storage/types.js`) นามสกุลใน key
  มาจากผลตรวจนั้น ไม่ใช่จากชื่อไฟล์ที่ client ส่ง
- **แนบทับ**: อัปไฟล์ใหม่ให้สำเร็จก่อน แล้วค่อยลบของเก่า (ลบก่อนแล้วอัปพัง = เสียของเดิมฟรี)
- **ลบทะเบียน** (ADMIN_ONLY, hard delete): **ลบไฟล์ก่อนแล้วค่อยลบแถว** ลบไฟล์ไม่สำเร็จ
  = ไม่ลบแถว กันไฟล์กำพร้า · ไม่มีถังขยะ 30 วันแบบสื่อการสอนเพราะสารบรรณลบจริงอยู่แล้ว
- เปิดไฟล์ผ่าน `getSarabunFileTicket` → presigned URL (s3) หรือตั๋ว JWT (disk)
  ตั๋วผูกกับ `kind` + `id` ใช้ข้ามชนิดหรือข้ามเอกสารไม่ได้

`sarabun.file_url` (TEXT) เป็น legacy ไม่ได้ใช้แล้ว — `uploadSarabunFile` เคยเป็น stub
ที่คืน `status: 'success'` ทั้งที่ไม่เก็บไฟล์ คอลัมน์จึงควรว่างทั้งตาราง ลบทิ้งได้เมื่อยืนยัน

### ป้ายบนตาราง "จัดการเรียนรู้วันนี้" (dashboard ครู)

`renderTeacherTodaySchedule()` — **teal `#0f766e` = ประเภทคาบ** (สอนแทน / ชุมนุม,
ล้อการ์ด "คาบสอนแทนของฉัน" ที่ใช้ teal ทั้งใบ), **`bg-success` = สถานะ**
(สอนเสร็จแล้ว / เช็คชื่อแล้ว) ชุมนุมเคยเป็น `bg-success` แล้วชนกับป้ายสถานะ
จนอ่านเป็นเขียว 2 เฉดที่เพี้ยนกัน


---

## Historical Roster Fallback (`getStudentsByClass`)

เปลี่ยนปีย้อนหลัง → `users.year` ทับด้วย promote → ต้อง fallback chain:

```
1. users WHERE class=$c AND year=$y AND status='ปกติ'   (exact, current)
2a. (historical only) user_history WHERE action='promote'
       AND old_data->>'year'=$y AND old_data->>'department'=$c
       → DISTINCT ON (username) ORDER BY username, timestamp DESC
       (มี email/password ครบจาก snapshot)
2b. (historical only) DISTINCT a.student_id, a.student_name, a.class
       FROM attendance a LEFT JOIN users u ON u.username=a.student_id
       WHERE a.year=$y AND a.class=$c
       (fallback กรณีไม่เคย promote, ไม่มี email/password)
3. (current year only) users ignore year filter   (last resort)
```

### `promoteStudentsToNextYear()` snapshot
ก่อน UPDATE → INSERT 1 row ลง user_history:
```js
{ username, action:'promote', changed_by:'system',
  old_data: full row before,
  new_data: { ...row, department:newDept, year:newYear, status:newStatus } }
```
ปีถัดไปทุก batch promote จะมี snapshot ครบ → query ปีเก่าได้

---

## Write Function Return Format

Frontend เช็ค `res.status === 'success'` ทุก write function. คืน:
```js
{ status: 'success', message: 'ข้อความภาษาไทย' }
```
**ห้าม** `{ success: true }` หรือ `true` — frontend ไม่ตรวจ key เหล่านี้

ทุก error → catch → `res.json({ __error: err.message })` (handle โดย `routes/gas.js` dispatcher)

⚠️ **`UPDATE`/`DELETE` ที่ `rowCount === 0` ต้อง throw ไม่ใช่คืน success** — คืนสำเร็จทั้งที่
ไม่โดนแถวไหนคือการโกหกที่ปิดบังบั๊กอื่นไว้ด้วย: `unregisterFromClub` ส่ง args ผิดรูปมาตลอด
แต่ไม่มีใครรู้ เพราะทุกครั้งที่กดยกเลิกหน้าจอขึ้น "ยกเลิกสำเร็จ" ทั้งที่ยังอยู่ในชุมนุมเดิม
(แนวเดียวกับ `_setLeaveStatus` ใน `functions/leave.js` และ `confirmSubstitute`)

---

## Roles & Permissions

`users.role` ใน DB:
| Role | สิทธิ์ |
|---|---|
| `Admin` | ทุก endpoint, bypass permission checks |
| `Teacher` | เช็คชื่อ/คะแนน/ปพ.5 เฉพาะวิชาที่สอน (verify ผ่าน timetable); เห็นเอกสารสารบรรณทั้งหมด (เทียบเท่า Admin) |
| `Student` | ดูข้อมูลตัวเอง |
| `Executive` | ผอ./รอง — บทบาทจัดการโรงเรียน ใช้งานได้เทียบเท่า Admin ทุกงานของโรงเรียน และเห็นทั้งโรงเรียน ไม่ scope ตาม dept (ดู `docs/adr/0001`) |

เปรียบเทียบด้วย `String(role).trim().toUpperCase()` ทุกครั้ง

### Route-level authorization (`routes/gas.js`)

**`STUDENT_ALLOWED` เป็น allowlist** — คนที่ไม่ใช่บุคลากรเรียกได้เฉพาะชื่อในนั้น ฟังก์ชันใหม่จึงปิด
สำหรับนักเรียนโดยปริยาย · ทำหน้าใหม่ให้นักเรียนต้องเติมชื่อที่นี่และใน `test/student_access.test.js`
(ข้อมูลรายคนต้องผ่าน `resolveStudentId`) · ใบลาทั้งโรงเรียน (`getAllLeaves` `getPendingLeaves`
`getPendingSubstitutes`) และ `reviewLeave` เป็น `MANAGEMENT_ONLY` ครูดูของตัวเองผ่าน
`getLeaveRequestBundle` · todo ผูกกับ `user.id` จาก JWT ไม่ใช่รหัสที่ส่งมา

```js
ADMIN_ONLY    = Set{ addUser, editUser, deleteUser, importCSV, saveSystemConfig,
                     timetable admin writes, approveLeave, assignSubstitute,
                     getAutoAssignPreview, applyAutoAssign,
                     getAllUsers, promoteStudentsToNextYear, club admin, ... }
ADMIN_OR_EXECUTIVE = Set{ getTeacherProgressBoard }
TEACHER_OR_ADMIN = Set{ saveAttendanceBatch, saveMassiveAttendanceGrid,
                        saveSubjectConfig, saveAllInOneScores, saveAllInOneWithConfig,
                        saveDetailedLessonRecord, saveMorningActivityBatch,
                        createClub, updateClub, saveLeaveRequest,
                        getSarabunHistory, getClubAttendanceSummary, ... }
```

⚠️ **RPC ที่คืนข้อมูลของ "คนอื่นทั้งกลุ่ม" ต้องมีเจ้าของกลุ่มเป็นคนเรียก** — ไม่อยู่ในเซ็ตไหนเลย
= บุคลากรทุกคนเรียกได้ · `getClubAttendanceSummary` (ชื่อ+% เข้าชุมนุม
ของสมาชิกทั้งชุมนุม) เคยเปิดกว้างแบบนั้น แบบเดียวกับที่ `getSarabunHistory` เคยเป็น

**`STAFF_ONLY` = ครู + Admin + Executive** (`staffOnly()` ใน `lib/permissions.js`) —
สำหรับของที่เป็นงานของบุคลากรทั้งหมด ตอนนี้มี `getSarabunHistory` / `getSarabunFileTicket`

⚠️ **เมนูของ role ไหนมีหน้าอะไร ต้องมี role นั้นในเซ็ตสิทธิ์ด้วย** — เมนูของ ผอ.
มีหน้างานสารบรรณ แต่ RPC อยู่ใน `TEACHER_OR_ADMIN` ซึ่งกัน Executive ออก กดจากเมนู
ตัวเองแล้วเจอ "สงวนสิทธิ์เฉพาะครูหรือผู้ดูแลระบบ" (เจอตอนกดจริงในเบราว์เซอร์ ไม่ใช่จากเทส)
· **การเขียนยังเป็น `TEACHER_OR_ADMIN`** ผอ. อ่านอย่างเดียวตาม ADR 0001

Enforcement ก่อน handler ทุก request (ยกเว้น `PUBLIC_FNS`: `checkLogin`, `getSystemConfig`).

### `verifyTeacherOwnsSubject(user, subjectCode, className, term, year)` — `lib/permissions.js`

- Admin → ผ่านทันที
- `subjectCode='HR'` → ผ่านทันที (homeroom ผ่านทุก teacher)
- `subjectCode.startsWith('CLUB')` → query `club_advisors`
- อื่นๆ → query `timetable` (cached 5 min ต่อ teacherId+subjectCode+term+year)
- ถ้าระบุ `className` → ตรวจ level/room match ด้วย `_normalize()`

ทุก write function ที่ teacher เรียกต้องผ่านฟังก์ชันนี้ก่อน. Identity ใช้ `user.id` จาก JWT เท่านั้น — ห้ามใช้ teacherId จาก payload.

### Row-level ownership — ต้องเช็คแยกจาก subject-level

`verifyTeacherOwnsSubject` เช็คแค่ว่าครู "สอนวิชานี้ไหม" ไม่ได้เช็คว่า
"แถวนี้เป็นของครูคนนี้ไหม" write ที่รับ row id จาก client ต้องเช็คเพิ่ม:

| Helper | ตาราง | ใช้ที่ |
|---|---|---|
| `verifyAttendanceBatchOwner(user, rowIds)` | `attendance` | `updateAttendanceBatch`, `saveMassiveAttendanceGrid` (non-HR) |
| `verifyMorningBatchOwner(user, rowIds)` | `morning_activity` | `saveMassiveAttendanceGrid` (HR) |
| `verifySessionOwner(user, sessionId)` | `attendance` | `updateAttendanceStatus` |
| `verifyLessonRecordOwner(user, recordId)` | `detailed_lesson_records` | lesson record writes |

⚠️ **`subjectCode='HR'` ผ่าน `verifyTeacherOwnsSubject` ทันทีทุกครู** — HR path
จึงต้องพึ่ง row-level check 100% เคยพลาดมาแล้ว: `saveMassiveAttendanceGrid`
ข้าม ownership check ตอน `isHR` ทำให้ครูคนไหนก็แก้ homeroom ของครูคนอื่นได้

⚠️ **`DELETE ... WHERE session_id=$1` ต้อง scope ด้วย teacher_id เสมอ** —
`session_id` คำนวณจาก client input ล้วน (`date|morning|className`) ถ้าไม่ scope
ครูคนหนึ่งลบข้อมูลของอีกคนได้ ดู `saveMorningActivityBatch`

⚠️ **ห้ามเทียบ payload กับ payload** — `teacherUpdateTimetableRow` เคยเทียบ
`row.teacher_id` กับ `teacherId` ที่มาจาก payload (attacker คุมทั้งคู่) ต้องเทียบ
กับ `user.id` จาก JWT

**Handler ที่ต้องเช็ค identity ต้องรับ `user`** — `routes/gas.js` ส่ง
`(args, user)` ให้ handler แต่ handler ที่เขียนเป็น `(args) => fn(args)` จะทิ้ง
`user` ไปเงียบ ๆ แล้ว fallback ไปใช้ `payload.teacherId` แทน

### Ownership ต่อ resource (`TEACHER_OR_ADMIN` ทุกตัวต้องมี)

| Function | เจ้าของคือ | เช็คด้วย |
|---|---|---|
| `updateLeave` / `deleteLeave` | `leave_records.teacher_id` | `_assertOwnsLeave()` |
| `confirmSubstitute` | `substitute_assignments.sub_teacher_id` | UPDATE ... AND sub_teacher_id (rowCount=0 → throw) |
| `saveSubstituteAssignment` | — (INSERT) | `assigned_by` มาจาก JWT ไม่ใช่ payload |
| `updateClub` | `club_advisors` | `verifyTeacherOwnsSubject(user, 'CLUB_'+clubId, ...)` |
| `saveStudentRemarkDirectly` | `timetable` | `verifyTeacherOwnsSubject()` |
| `saveSarabun` (UPDATE) / `attachSarabunFile` | `sarabun.requester_id` (= `users.username`) | `_assertOwnsSarabun(user, row, msg)` |

`createClub` ไม่เช็ค (ยังไม่มีเจ้าของ) — ครูคนไหนก็สร้างชุมนุมได้ตามออกแบบ

**`sarabun`** — เจ้าของคือ `requester_id` (username) ไม่ใช่ `requester` ซึ่งเป็นแค่ชื่อที่แสดง
แถวเก่าที่ `requester_id` ว่างตกไปเทียบชื่อกับ `users.full_name` สด ไม่ตรง = Admin เท่านั้น
(รายละเอียดในหัวข้อ "งานสารบรรณ") · อ่าน/เปิดไฟล์แนบได้ทุกคนเหมือนเดิม
**`deleteSarabun` ยังเป็น `ADMIN_ONLY`**

**`budgets`** — มี `created_by` แล้ว `saveBudget` เป็น upsert ตาม `project_id` จึงต้อง
เช็คก่อนทับ: เจ้าของหรือ Admin เท่านั้น แถวที่ `created_by` ว่าง (ข้อมูลก่อนเพิ่มคอลัมน์)
สงวนให้ Admin แก้

**Stub ที่ยัง no-op โดยตั้งใจ:** `updateTaskStatus` + `sendTaskToNotion` (Notion hook
เฉพาะ `teacher12` — todo จริง sync ผ่าน `getTodoList.save`; `sendTaskToNotion` ต้องคืน
**สตริง JSON** `'{}'` ไม่ใช่ object เพราะ frontend ทำ `JSON.parse(response)` แล้วอ่าน `.id`),
`uploadSarabunFile` (ไม่รองรับ upload ใน web)

### ช่องวันที่ — ต้องเซ็ตผ่าน `setDateValue()`

`applyThaiDatePickers()` (`Scripts_Core.html`) ครอบ `input[type="date"]` ทุกช่องด้วย
flatpickr แบบ `altInput: true` — flatpickr **ซ่อน input จริงแล้วสร้างช่องข้อความไทย
(พ.ศ.) มาโชว์แทน**

```js
setDateValue('subFilterFrom', '2026-08-17');   // ✅
document.getElementById('subFilterFrom').value = '2026-08-17';  // ❌ ช่องที่ครูเห็นไม่เปลี่ยน
```

เซ็ต `.value` ตรง ๆ ค่าจะเปลี่ยนจริง (logic ทำงานถูก) แต่ช่องที่ผู้ใช้เห็นยังโชว์ค่าเดิม —
เคยหลุดพร้อมกัน 11 จุด: ปุ่ม วันนี้/สัปดาห์นี้/สัปดาห์หน้า ของหน้าจัดสอนแทน, modal
เพิ่มคาบเอง, modal แก้ใบลา, ปฏิทิน, สารบรรณ

`setDateValue(id, val)` เรียก `el._flatpickr.setDate(val, false)` ให้ด้วย
(`false` = ไม่ยิง `onChange` — คนเรียกจัดการ reload เอง)

หน้าตั้งค่าภาคเรียนต้องใช้ตัวนี้ทั้งตอนรับ `getSystemConfig()` และตอนสลับเทอม:
API อาจตอบหลัง picker เริ่มทำงานแล้ว การใส่ `.value` ตรง ๆ ทำให้กรอบสรุปมีวันที่
แต่ช่องเปิด–ปิดภาคเรียนที่เห็นยังว่าง รวมถึงการโหลดซ้ำหลังบันทึกด้วย

⚠️ **ล้างค่าก็ต้องผ่านมัน** — `el.value=''` ตรง ๆ ตัวกรองถูกล้างจริงแต่ช่องที่ครูเห็น
ยังค้างวันเดิม (เคยหลุดที่ปุ่ม "ล้างตัวกรอง" ของหน้าสารบรรณ) · `setDateValue(id,'')` รองรับ

### ช่อง `<select>` — ต้องเซ็ตผ่าน `setSelectValue()`

`setSelectValue(id, val, label)` (`Scripts_Core.html` ข้าง ๆ `setDateValue`)

```js
setSelectValue('editPeriod', row.period);                 // ✅
document.getElementById('editPeriod').value = row.period; // ❌ ค่าไม่มีในลิสต์ = ''
```

⚠️ **`select.value = ค่าที่ไม่มีใน options` → `selectedIndex = -1` แล้ว `.value` เป็น `''`**
ไม่มี error ไม่มีอะไรฟ้อง แล้วพอกดบันทึกคือ **เขียนค่าว่างทับของจริง** โดยหน้าจอขึ้น
"บันทึกสำเร็จ" ตามปกติ · แถวนั้นหลุดจากทุกหน้าที่ค้นด้วยค่านั้นทันที

ค่าที่ระบบเคยบันทึกไว้ต้องเลือกคืนได้เสมอ — helper จึงยัดค่าที่ไม่มีในลิสต์เข้าไปเป็น
option แรกให้ ไม่ใช่ปล่อยว่าง

เคยหลุด 3 จุด (data มาจาก DB แต่ options เป็น literal ในไฟล์หน้า):

| ที่ | ค่าที่หลุดลิสต์ | ผล |
|---|---|---|
| `#editPeriod` โมดัลจัดการคาบเรียน (แอดมิน) | คาบโฮมรูม `'0'` (ลิสต์มี 1–8) | คาบโฮมรูมถูกเขียนทับด้วยค่าว่าง |
| `#ttEditPeriod` ตารางสอนของครู | คาบโฮมรูม `'0'` เหมือนกัน | ครูแก้คาบตัวเองแล้วโฮมรูมพัง |
| `#calColor` ปฏิทิน | สีที่ `importCalendarCSV` ใส่ให้ (`'#3b82f6'`) | กดบันทึกแล้วสีหาย · **สีแดง `#dc3545` = วันหยุด** ที่ massive grid ใช้ข้ามวัน |

⚠️ **ค่า default ของทุก write path ต้องเป็นค่าที่มีอยู่ใน dropdown จริง** — ต้นเหตุของ
เคสปฏิทินคือ `importCalendarCSV` ใส่สีที่ไม่มีในจานสีของหน้าตัวเอง (แก้เป็น `#0d6efd` แล้ว)

### class กับ style ของช่องวันที่ ต้องส่งต่อเอง

flatpickr สร้าง **input ตัวใหม่** มาโชว์ (`altInput`) และให้ class จาก `altInputClass`
**เท่านั้น** ไม่ก๊อปจากตัวเดิม ไม่ก๊อป `style` — default คือ `"form-control input"`

```js
w.altInput = d(w.input.nodeName, w.config.altInputClass)   // flatpickr source
```

แปลว่าเดิม `class="form-control form-control-sm border-secondary text-center px-1"` และ
`style="max-width:180px"` ที่เขียนไว้ในหน้า **ไม่เคยมีผลกับช่องที่ผู้ใช้เห็นเลยสักหน้า**
(ช่องวันที่จึงตัวสูงกว่า select ข้าง ๆ ทั้งระบบ)

`applyThaiDatePickers()` ส่งต่อให้แล้วทั้งสองอย่าง — `altInputClass` จาก `input.className`
และ copy `style` ใน `onReady` · **แก้ที่นั่นที่เดียวมีผลทุกหน้า อย่าไปไล่แก้ทีละหน้า**
ช่องที่ผู้ใช้เห็นมี class `flatpickr-alt` ติดไว้ให้เลือกเจาะจงได้

### ชื่อ RPC ต้องตรงกับ handlers map เป๊ะ

`routes/gas.js` ตอบ `'<fn>' not implemented in web prototype yet` เมื่อไม่เจอชื่อ —
เป็น error ตอน runtime อย่างเดียว ไม่มีอะไรจับตอน build เคยหลุดมาแล้ว 4 ตัว
(`submitLeaveRequest` ที่จริงชื่อ `saveLeaveRequest` ทำให้ครูแจ้งลาไม่ได้เลยตั้งแต่
commit แรกที่ย้าย `src/` เข้า repo, บวก `findDuplicateTimetableRows` /
`removeDuplicateTimetableRows` / `sendTaskToNotion` ที่ไม่มี backend เลย)

⚠️ อาการหลอก: ฟอร์มแจ้งลาขึ้น optimistic success ก่อนยิง API แล้วค่อย rollback
ตอน fail — ดูเหมือนบันทึกติดแล้วค่อยเด้งแดง

หา mismatch ทั้ง repo ด้วยการไล่ chain `google.script.run` (นับวงเล็บ ไม่ใช่ regex
หยาบ ๆ ไม่งั้นติด `.getElementById(` `.filter(` เต็มไปหมด) แล้วเทียบกับ key ใน
handlers map — ตัวปิด chain คือ method แรกที่ไม่ขึ้นต้นด้วย `with`

---

## Auth & Session

### Login flow
```
POST /api/gas/checkLogin  args:[username, password]
  → backend verify → response { __result: {status, id, name, role, dept}, __jwt }
  → frontend: localStorage.pssms_user = ผลลัพธ์
  →           localStorage.pssms_jwt  = jwt
```

### Subsequent calls
```
POST /api/gas/<fnName>
Authorization: Bearer <jwt>
```
`routes/gas.js` verify ก่อน dispatcher (skip `PUBLIC_FNS`)

### LocalStorage keys
- `pssms_user` — session object (90-day)
- `pssms_user_savedAt` — timestamp (ms) สำหรับ expiry check
- `pssms_jwt` — JWT token
- `pssms_creds` — `btoa(user:pass)` สำหรับ silent re-auth
- `pssms_last_page` — restore page on reload
- `pssms_theme` — light/dark
- `pssms_saved_accounts` — autofill dropdown

---

## Caching (`lib/cache.js`)

In-memory TTL cache (process-local, resets on restart). ใช้ `cache.get/set/del/delPrefix`.

| Cache key pattern | TTL | Invalidated by |
|---|---|---|
| `system_config` | 300s | — (manual restart) |
| `all_users_admin` / `all_users_redacted` | 60s | `USER_WRITE_FNS` |
| `tt_own_{teacherId}_{subjectCode}_{term}_{year}` | 300s | `TIMETABLE_WRITE_FNS` |
| `tt_date_{teacherId}_{dateStr}` | 60s | `TIMETABLE_WRITE_FNS` |
| `tt_status_{teacherId}_{dateStr}` | 60s | `TIMETABLE_WRITE_FNS` (รวม `saveAttendanceBatch`) |
| `students_{normClass}_{year}` | 300s | `USER_WRITE_FNS` |
| `progress_board_{term}_{year}` | 600s | — (ปล่อยหมดอายุเอง โดยตั้งใจ) |
| `student_rank_{term}_{year}_{days}` | 600s | — (ปล่อยหมดอายุเอง โดยตั้งใจ) |

Cache invalidation เกิดอัตโนมัติใน `routes/gas.js` หลัง handler สำเร็จ:
```js
TIMETABLE_WRITE_FNS → cache.delPrefix('tt_date_'), cache.delPrefix('tt_own_'), cache.delPrefix('tt_status_')
USER_WRITE_FNS       → cache.delPrefix('students_'), cache.del('all_users_*')
```

**ห้าม** cache ข้อมูลที่ vary ต่อ user role (เช่น admin vs teacher) ใน key เดียวกัน.

---

## DB Migrations

**รันเองตอน server boot** — `db/migrate.js` ไล่ไฟล์ใน `db/migrations/` ที่ยังไม่เคยรัน
เทียบกับตาราง `schema_migrations` · ไม่ต้องสั่งมือ deploy แล้ว migrate เอง

จำเป็นเพราะ 1 โรงเรียน = 1 DB — รันมือไหวแค่ตอนมีโรงเรียนเดียว

```bash
node db/migrate.js     # รันตรง ๆ ก็ได้ (dev / ตรวจสอบ)
```

**เขียน migration ใหม่:**

1. สร้าง `db/migrations/YYYY-MM-DD-ชื่อ.sql` (ชื่อเรียงตามตัวอักษร = เรียงตามเวลา)
2. ⚠️ **แก้ `db/schema.sql` ให้ตรงกันด้วยเสมอ** — DB เปล่าของโรงเรียนใหม่สร้างจาก
   `schema.sql` แล้ว baseline migration ทั้งกอง ไม่ได้ไล่รันทีละไฟล์
   ลืมแล้วโรงเรียนใหม่จะได้ schema ที่ขาดของ (เคยหลุดจริงกับ FK ของ `substitute_assignments`)
   `test/migrate.test.js` สร้าง DB ชั่วคราวดักไว้แล้ว
3. เขียนให้ idempotent (`IF NOT EXISTS`)

| สภาพ DB | ตัวรันทำอะไร |
|---|---|
| เปล่า (ไม่มีตาราง `users`) | รัน `schema.sql` แล้วบันทึกทุกไฟล์เป็น baseline |
| มีข้อมูลแต่ยังไม่มี `schema_migrations` | บันทึกทุกไฟล์เป็น baseline (DB ที่ migrate มือมาก่อน) |
| ปกติ | รันเฉพาะไฟล์ที่ยังไม่มีใน `schema_migrations` |

- แต่ละไฟล์รันใน transaction เดียว · `pg_advisory_lock` กันสอง instance ชนกัน
- **migration พัง = เซิร์ฟเวอร์ไม่ขึ้น** โดยตั้งใจ แอปที่ขึ้นพร้อมตารางผิดรูปแย่กว่าแอปที่ไม่ขึ้น

---

## License / วันหมดอายุการใช้งาน

ขายเป็น**แพ็กเกจโรงเรียน** วิธีจำกัดมีอย่างเดียวคือ**วันหมดอายุ** —
ไม่กั้นฟีเจอร์ ไม่กั้นจำนวนครู/นักเรียน โรงเรียนที่จ่ายแล้วได้ทุกอย่างเท่ากันหมด

เก็บที่ `system_settings` key=`license` subkey=`until` ค่าเป็น `YYYY-MM-DD`
ตั้งครั้งเดียวตอนส่งมอบ ไม่มี UI ไม่มี logic เริ่มนับเอง:

```bash
node scripts/set-license.js 2026-10-31    # ทดลองใช้ = วันส่งมอบ + 30
node scripts/set-license.js --show
node scripts/set-license.js --clear       # โรงเรียนเราเอง / เดโม = ไม่จำกัด
```

| สถานะ | เงื่อนไข | ผล |
|---|---|---|
| `none` | ไม่มีแถวเลย | ไม่จำกัด (dev, เดโม, โรงเรียนเรา) |
| `active` | เหลือ > 30 วัน | ไม่มีอะไรขึ้น |
| `warn` | เหลือ ≤ 30 วัน | แถบเตือน **เห็นเฉพาะ Admin** |
| `grace` | เลยกำหนด ≤ 14 วัน | แถบเตือนเห็นทุกคน ยังบันทึกได้ปกติ |
| `locked` | เลยกำหนด > 14 วัน | โหมดอ่านอย่างเดียว |

**บังคับที่เดียวคือ `READONLY_ALLOWED` ใน `routes/gas.js`** เป็น **allowlist ไม่ใช่ denylist**
ฟังก์ชันใหม่จึงถูกบล็อกโดยปริยาย → ลืมแล้วพังตอน dev ดีกว่าลืมแล้วโรงเรียนหมดสัญญาบันทึกได้เงียบ ๆ
เพิ่มฟังก์ชัน**อ่าน**ใหม่เมื่อไหร่ ต้องมาเติมชื่อในลิสต์นี้ด้วย

⚠️ **ห้ามเอา พิมพ์ ปพ.5 และ export ไปไว้หลังกำแพงเงินเด็ดขาด** —
เป็นเอกสารราชการที่ครูมีหน้าที่ต้องออก ผูกกับข้อพิพาทค่าบริการไม่ได้
`generatePP5Template`, `exportClubsForTerm`, `getPrintConfigData` อยู่ในลิสต์เสมอ
มีเทสต์ล็อกไว้ที่ `test/license.test.js`

เป็น honest-broker ไม่ใช่ DRM — โรงเรียนที่เข้า DB ได้ย่อมแก้วันเองได้
จุดประสงค์คือให้วันหมดอายุ**มองเห็นและตั้งใจ** ไม่ใช่แกะไม่ออก

**สถานะที่ผู้ให้บริการสั่งจาก ops (env ของ deployment ไม่ใช่ DB)** — `PSSMS_SERVICE_READONLY=1`
บล็อกการเขียนทั้งหมดใน `routes/gas.js` · ถ้ามี `PSSMS_SERVICE_SUSPENDED=1` ด้วยและไม่มี
`PSSMS_ARCHIVE_FREEZE_ID` แถบบอกว่า **พักการใช้งานชั่วคราว** (ย้อนได้) แทนข้อความสำรองเพื่อปิดบริการ
· ตัวตั้งค่าอยู่ใน repo `pssms-site` (`src/ops/lifecycle.js`) · เทส `test/service_suspend.test.js`

ฝั่งหน้าเว็บ: `checkLicenseBanner()` ใน `Scripts_Core.html` เรียก `getLicenseStatus`
เซิร์ฟเวอร์ตัดสินเองว่าใครเห็นอะไร — **ห้ามใช้ค่าที่ได้ไปปิดปุ่มหรือกันการบันทึกฝั่ง client**

---

## เดโมสาธารณะ

deployment แยกอีกตัวหนึ่งสำหรับให้คนกดลองจากเว็บขาย ใช้โค้ดชุดเดียวกันทั้งหมด
ข้อมูลจาก `db/seed-demo.js` (โรงเรียนสาธิตวิทยา ชื่อสมมติล้วน) ล้างกลับทุกคืนตี 3 เวลาไทย

**เครื่องหมายว่าเป็นเดโมอยู่ในฐานข้อมูล ไม่ใช่ใน env** — `system_settings` key=`instance` value=`demo`

```bash
node scripts/mark-demo.js --yes       # รันครั้งเดียวตอนตั้งเครื่องเดโม
node scripts/mark-demo.js --remove
```

เหตุผลอยู่ใน `lib/instance.js` — สคริปต์ที่ล้างข้อมูลเดิมกันไว้ด้วย "ต้องเป็น localhost"
พอมีเดโมบนคลาวด์ก็ต้องปลด ถ้าปลดเป็น env var แปลว่าสิทธิ์ล้าง DB ขึ้นกับตัวแปรฝั่งคนรัน
ชี้ `DATABASE_URL` ผิดหน้าต่างเดียว = ข้อมูลครูและนักเรียนจริงหาย ไม่มี undo
ย้ายมาให้ **ฐานข้อมูลปลายทางเป็นคนอนุญาตเอง** DB โรงเรียนจริงไม่มีแถวนี้จึงล้างไม่ได้เลย
ต่อให้ env ถูกทุกตัว · `mark-demo` ยังปฏิเสธถ้า DB มีผู้ใช้เกิน 60 คน (ดูเหมือนโรงเรียนจริง)

- ทั้ง `seed-dev.js` และ `seed-demo.js` ผ่าน `assertSafeToWipe()` ด่านเดียวกัน
- **`CURRICULUM` ใน `db/demo-content.js` ต้องมีครบทุกรหัสวิชาใน `SUBJECTS`** — คลังว่าง
  แปลว่าปุ่ม "ดึงจากคลัง" ในหน้าตั้งค่าโครงสร้างวิชาขึ้น "ไม่พบตัวชี้วัดของวิชา …"
  ให้คนที่กดดูจากเว็บขาย · `test/demo.test.js` ตรวจสองทาง (วิชาที่ไม่มีตัวชี้วัด และ
  ตัวชี้วัดที่ผูกกับรหัสวิชาที่ไม่มีใครสอน = พิมพ์รหัสผิด)
  ⚠️ ล้างเฉพาะรหัสวิชาของเดโม ไม่ใช่ `DELETE FROM curriculum` ทั้งตาราง — คลังไม่มี
  คอลัมน์เทอม/ปี เป็นของกลางที่สะสมข้ามปี
- ตัวตั้งเวลาอยู่ใน `lib/demoReset.js` เรียกจาก `server.js` — **ไม่ทำอะไรเลยถ้า DB ไม่ใช่เดโม**
  บูตขึ้นมาถือว่าวันนี้ล้างแล้ว กัน deploy ตอนตี 3 แล้วล้างทับคนที่กำลังลองอยู่
- แถบสีฟ้าบนหัวเว็บบอกว่าข้อมูลจะถูกล้าง — มาจาก `getLicenseStatus` ตัวเดียวกับแถบ licence
- เดโมไม่ตั้งวันหมดอายุ (`licenseUntil` ว่าง = ไม่จำกัด)

**ตั้งเครื่องเดโมครั้งแรก** — ฐานข้อมูลบนคลาวด์ไม่เปิดออกอินเทอร์เน็ต จะรัน `mark-demo`
จากเครื่องตัวเองไม่ได้ ใช้ `lib/demoBootstrap.js` แทน: ตั้ง `DEMO_BOOTSTRAP=1` ที่ service
แล้วตอน boot มันจะทำเครื่องหมาย + seed ให้เอง **เฉพาะเมื่อฐานข้อมูลยังว่างเปล่า**

ด่าน "ต้องว่างเปล่า" คือตัวที่ทำให้ปลอดภัยจริง ไม่ใช่ตัว env — ตั้ง env ผิดเครื่องก็ไม่เกิดอะไร
เพราะ DB ที่โรงเรียนใช้อยู่มีผู้ใช้เต็ม และการล้างของที่ว่างอยู่แล้วไม่ได้ทำให้ใครเสียอะไร
ถ้า seed พังกลางคัน จะถอนเครื่องหมายคืน ไม่ปล่อยให้เหลือ DB ที่โดนล้างทุกคืนโดยไม่มีใครดู

⚠️ **ห้ามใช้ข้อมูล production ทำเดโม** และห้ามถ่ายภาพหน้าจอจาก production ทุกกรณี

---

## Testing

`node:test` (built-in, ไม่มี dependency เพิ่ม) — เทสยิงผ่าน HTTP layer จริง
ทั้ง JWT verify, role check, ownership check เลยครอบด้วย

```bash
npm test                          # pretest reseed dev DB → รันทุกไฟล์ใน test/
npm run test:only test/scores.test.js
```

```
test/
├── helpers/api.js       boot app in-process (port 0) + call/ok/denied + tokens
│                        TOKENS: admin / teacher1 / teacher2 / student / executive
├── helpers/fixtures.js  ค่าคงที่ที่ต้องตรงกับ db/seed-dev.js
├── student_access.test.js  นักเรียนเรียกได้เฉพาะ allowlist + ใบลา/todo ผูกกับเจ้าของ
├── permissions.test.js  auth, ADMIN_ONLY, ownership, admin bypass
├── attendance.test.js   session overwrite, teacher_id จาก JWT, getSemesterReport, 'โดด'
├── scores.test.js       ล้างคะแนน=ลบแถว, completeness gate, remark, leading zero
├── final_grades.test.js  สรุปเกรดท้ายเทอม — ช่องว่าง = 0, autosave ไม่ลบแถว final, แถว auto ไม่โดน
├── risk_watch.test.js  ป้ายเฝ้าระวังกลางเทอม — ขาดงานนับในห้องเดียวกัน, เกรดที่ตัดสินแล้วไม่มีป้ายซ้อน,
│                        id จาก JWT
├── auto_ms.test.js      มส. อัตโนมัติ — ครูชนะระบบ, ถอนคืนเมื่อ %กลับขึ้น, HR/CLUB ไม่โดน,
│                        เช็คชื่อยังสำเร็จแม้ขั้นนี้พัง (คืน attendance ของ seed ใน after())
├── student_watch.test.js  4 อาการ, อันดับสะสม, ช่วงเวลา/เดือน, วิชาที่หาย
├── progress_board.test.js กระดานติดตามงานครู (HR จาก morning_activity, สิทธิ์)
├── school_date.test.js  "วันนี้" ตามเวลาไทย — **ผ่านทุก TZ** (`TZ=UTC npm test`)
├── import.test.js       นำเข้าครู/นักเรียน/ตารางสอน + ห้าม hardcode ชื่อโรงเรียน
├── import_client.test.js  parser ฝั่งหน้าเว็บ + เทียบว่าตัดสินตรงกับ server
├── timetable_admin.test.js  แก้/ลบคาบเรียน — ช่องว่างต้องถูกปฏิเสธ ไม่ใช่เขียนทับเงียบ ๆ
├── notifications.test.js  การแจ้งเตือน — แต่ละเหตุการณ์แจ้งใคร, ไม่แจ้งซ้ำ, พังแล้วงานหลักยังสำเร็จ
├── notifications_client.test.js  กระดิ่งแจ้งเตือน — toast ไม่ซ้ำ, ทิ้งคำตอบเก่า/ของบัญชีก่อน, หยุดเมื่อไม่มี session
├── teacher_transfer.test.js  โอนคาบสอน — โอนเฉพาะเทอม, แบ่งรายคาบ/คาบชน, ล้มทั้งชุด, ปิดบัญชี, กันลบครู
├── student_clubs.test.js  ลงทะเบียนชุมนุม + ห้ามมี `<script>` ในไฟล์ Page_*.html
├── client_guards.test.js  กติกาฝั่งหน้าเว็บที่ไม่มีอะไรจับตอน build (ตัวเริ่มหน้ามีจริง,
│                          oninput ของช่องคะแนน, ไม่ยิงซ้ำ error สิทธิ์, หน้าล่าสุดผูกกับเจ้าของ,
│                          ป้าย มส. อัตโนมัติอ่านจาก field ไม่ใช่เดาจาก %)
├── setup_checklist.test.js  รายการตั้งค่าเริ่มต้นของโรงเรียนใหม่
├── print_config.test.js  หัวกระดาษ ปพ.5 — ฟิลด์หายเมื่อฟอร์มไม่ส่งมา
├── substitute_timetable.test.js  คาบสอนแทนในตารางวันนี้ + สิทธิ์เช็คชื่อของครูสอนแทน
├── substituteAuto.test.js  preview/apply จัดสอนแทนอัตโนมัติ
├── license.test.js      สถานะ licence + READONLY_ALLOWED (พิมพ์ ปพ.5 ต้องได้เสมอ)
├── media_cards.test.js / media_upload.test.js / storage.test.js
├── professional_development.test.js  เวลาไทย, ownership, atomic save, reminder, purge/restore
├── openai_pdf_scan.test.js  request contract ของ AI PDF scan + text scan
├── doc_scan.test.js     หาขอบกระดาษ / warp / ปรับสี / ประกอบ PDF ของ public/docScan.js
├── sarabun.test.js      สิทธิ์ทะเบียนสารบรรณ + ไฟล์แนบ
├── problem_reports.test.js  แจ้งปัญหา — สิทธิ์แนบไฟล์ + ปลายทางล่มต้องไม่พังทั้งคำขอ
├── dev_lock.test.js     ตัวกันสอง process แตะ DB dev พร้อมกัน
├── school_archive.test.js  เครื่องสำรอง/กู้คืนโรงเรียน — Postgres ชั่วคราวของตัวเอง สำรอง→กู้คืนครบวง
├── manual.test.js       หน้าคู่มือ /manual — ตัวเรนเดอร์ markdown + คู่มือจริงต้องไม่มี
│                        markdown หลุดออกมาเป็นข้อความ และต้องไม่มีค่า env/คีย์/คำสั่ง
├── migrate.test.js      schema.sql ต้องตรงกับ db/migrations/
└── demo.test.js         เครื่องหมายเดโม + ตัวกันล้างข้อมูล
```

⚠️ **รันด้วย `TZ=UTC npm test` อย่างน้อยหนึ่งรอบก่อน push** — production บน Railway
รันเป็น UTC ส่วนเครื่อง dev เป็นเวลาไทย บั๊กวันที่จะผ่านบนเครื่องแล้วไปพังบน production

**CI:** `.github/workflows/test.yml` รัน `npm test` ทุก PR และทุก push ขึ้น `main`/`production`
สองรอบ (`Asia/Bangkok` + `UTC`) บน Node 22 + Postgres 16 เปล่า (⚠️ `npm test` ต้อง Node ≥21 — Node 20 ไม่ขยาย glob `test/**/*.test.js` แล้วล้มด้วย `Could not find`) → `node db/migrate.js` สร้างจาก
`schema.sql` ก่อน seed · เทสแดงใน CI = อย่า merge ขึ้น `production`

### กติกา

- **`npm test` reseed dev DB ทุกครั้ง** (`pretest` → `db/seed-dev.js`) — ข้อมูลที่กดเทสมือไว้บนหน้าเว็บหายหมด
- ⚠️ **DB dev ตัวเดียวรันได้ทีละ process** — `lib/devLock.js` จับ `pg_try_advisory_lock`
  ทั้งตอน seed และตลอดที่ไฟล์เทสรัน · ชนเมื่อไหร่ **ล้มทันทีพร้อมบอกทางออก** ไม่ใช่รอคิว
  (รอคิวแล้วสองรอบจะสลับกันล้างข้อมูลกันเอง) · เกิดจริงตอนมี agent สองตัวทำงานพร้อมกัน
  แล้วอีกฝ่ายได้เทสแดงที่ไม่ใช่บั๊กของใครเลย ซึ่งไล่หาสาเหตุยากที่สุดเพราะโค้ดไม่ผิด
  · ทำงานพร้อมกันจริง ๆ ให้แยก DB: `createdb pssms_dev_<ชื่อ>` แล้วตั้ง `DATABASE_URL`
  เฉพาะหน้าต่างนั้น (ด่าน localhost ของ seed/เทสยังผ่านเหมือนเดิม)
  ⚠️ ล็อกครอบ**ทีละไฟล์เทส** ไม่ใช่ทั้ง `npm test` — `node --test` แยก process ต่อไฟล์
  ล็อกจึงหลุดชั่วขณะระหว่างไฟล์ ยังไม่ได้ปิดช่องนั้น
- `test/helpers/api.js` ปฏิเสธรันถ้า `DATABASE_URL` ไม่ได้ชี้ localhost (parse hostname เหมือน seed) — เทสเขียน DB จริง
- `--test-concurrency=1` เพราะทุกไฟล์ใช้ DB เดียวกัน รันขนานแล้วชนกัน
- `server.js` export `app` และ listen เฉพาะตอน `require.main === module` — เทสจึงไม่ชนกับ dev server บน :3000
- ทุกไฟล์ต้อง `after(stop)` ไม่งั้น process ค้างเพราะ pg pool ยังเปิด
- แก้ `db/seed-dev.js` → แก้ `test/helpers/fixtures.js` ตาม

### เทส endpoint เดี่ยว ๆ แบบเร็ว (ไม่ต้องเขียนไฟล์เทส)

`/test-fn <fnName> [args...]` — ยิง admin JWT ไปที่ dev server บน :3000

---

## วันที่ — ต้องคิดตามเวลาโรงเรียนเสมอ

`lib/schoolDate.js` — `schoolToday()` / `schoolDateStr(d)` / `schoolDayIndex(dateStr)`
ทั้งหมดผูก `timeZone: 'Asia/Bangkok'` ไว้ตรง ๆ

⚠️ **ห้ามหา "วันนี้" ด้วย 2 วิธีนี้:**

| วิธี | ได้อะไร | พังตอนไหน |
|---|---|---|
| `new Date().toISOString().slice(0,10)` | วัน **UTC** | เวลาไทย 00:00–07:00 ได้เมื่อวาน |
| `d.getFullYear()` / `d.getDay()` | วันตาม **TZ ของ process** | **บน Railway process รันเป็น UTC** (ไม่ได้ตั้ง `TZ` ที่ไหนเลย) |

แบบที่สองอันตรายกว่า เพราะเครื่อง dev เป็นเวลาไทยจึงผ่านเสมอ แล้วไปพลาดเฉพาะบน production
`_localDateStr` ใน `functions/timetable.js` เคยเป็นแบบนี้ ทั้งที่คอมเมนต์เขียนว่ากันบั๊ก TZ ไว้แล้ว

**วันที่กับวันในสัปดาห์ต้องมาจากวันเดียวกัน** — คิดสตริงวันที่ก่อนด้วย `schoolDateStr()`
แล้วค่อยหาวันในสัปดาห์ด้วย `schoolDayIndex(สตริงนั้น)` ห้ามเรียก `getDay()` บน Date คู่กัน
ไม่งั้นตารางสอนทั้งวันเลื่อนไปหนึ่งวันช่วงเช้ามืด

เทสต์ล็อกไว้ที่ `test/school_date.test.js` — รันผ่านทุก TZ (`TZ=UTC npm test` ต้องเขียว)

ที่เหลือใช้ `toISOString()` / `getDay()` **โดยถูกต้อง** ตรวจแล้วทั้งหมด — อย่าไปแก้:

| ที่ | ทำไมถูก |
|---|---|
| `functions/attendanceReport.js` | `d` มาจากคอลัมน์ `DATE` ของ Postgres = UTC midnight อยู่แล้ว |
| `functions/getLeaveBundle.js` | format ค่า `DATE` จาก DB เหมือนกัน |
| `functions/leave.js` (ลูปสร้างคาบสอนแทน) | `getDay()` กับ `toISOString()` อยู่ในลูปเดียว ตกลงกันได้ทั้ง UTC และ +07 |
| `lib/sessionCalendar.js` | ยึด UTC ทั้งลูปตั้งแต่ต้นจนจบ |

**`datetime-local` จาก browser ไม่มี timezone** — professional development ตีความ
`YYYY-MM-DDTHH:mm[:ss]` เป็น `Asia/Bangkok` (`+07:00`) ก่อนเก็บ `TIMESTAMPTZ`
เสมอ; ค่าที่มี offset/`Z` มาแล้วใช้ offset นั้นตรงๆ. การเทียบวันเตือน
ต้องแปล `TIMESTAMPTZ AT TIME ZONE 'Asia/Bangkok'` ก่อน cast เป็น `date`.

`functions/missing.js` `getAvailableSubstitutes` ใช้ `new Date(dateStr).getDay()` ซึ่ง
บังเอิญตรงทั้งบน UTC และ +07 (พังเฉพาะ TZ ฝั่งลบ) — ฟังก์ชันนี้เป็น legacy ที่รอรื้ออยู่แล้ว

---

## Conventions

- ปีการศึกษาเป็น **พ.ศ.** (2568, 2569) string ไม่ใช่ number
- เทอม: `"1"` หรือ `"2"` (string)
- ID เปรียบเทียบด้วย `String(x).trim()` เสมอ
- `normID(id)` — `String(id).replace(/[^a-zA-Z0-9]/g,'').replace(/^0+/,'') || '0'` (ใช้กับ student IDs)

⚠️ **รหัสนักเรียนมี 0 นำหน้าทุกคน (`01903`) — normID/parseInt ตัดทิ้ง (`1903`)**
ใช้ id ที่ตัดแล้วได้เฉพาะกับ **DOM element id** เท่านั้น (เลี่ยง selector พัง)
ส่วน **key ของ data map ที่มาจาก DB ต้องใช้ id ดิบเสมอ** เพราะ backend key ด้วย
`student_id` ตรง ๆ ผสมกันเมื่อไหร่ = lookup ไม่เจอ แล้ว fail เงียบ ไม่มี error

เคยพลาดมาแล้ว 2 ครั้ง:
- `saveMassiveGrid` lookup `attendance[cleanStdId]` → `origAtt` undefined ทุกแถว
  → ไม่ส่ง update เลย ครูกดบันทึกแล้วข้อมูลไม่เปลี่ยน แต่ขึ้น "บันทึกสำเร็จ"
- attendance report นับนักเรียนซ้ำเพราะ id ดิบกับ id ที่ normalize ปนกัน (commit `d25de40`)
- `normalize(str)` — keep Thai + alphanumeric only (ใช้กับ class names, subject codes match)
- ภาษาไทยทั้ง UI + error message
- Default admin: `admin` / `1234` — เปลี่ยนก่อน production
- **Never push** `.env`, `credentials.json`, service account JSONs

---

## Doc Update Rule

แก้ code → update doc พร้อมกันใน commit เดียว:
- Schema/migration → table section ในไฟล์นี้
- New endpoint → relevant section + frontend call example
- Function signature → "Function Signature Convention" examples list
- Bug fix ที่ behavior เปลี่ยน → conventions / relevant section
- ทุกข้อข้างบน → หน้าที่เกี่ยวข้องใน `docs/wiki/` ตาม `docs/wiki/rules.md`
  (`test/wiki.test.js` แดงเมื่อมีไฟล์ใน `functions/` หน้าเว็บ หรือตารางใหม่ที่ wiki ไม่ได้พูดถึง)
- **Migration → แก้ `db/schema.sql` ให้ตรงกันด้วย** ไม่ใช่แค่เพิ่มไฟล์ใน `db/migrations/`
  (DB ของโรงเรียนใหม่สร้างจาก `schema.sql` ไม่ได้ไล่รัน migration)
- เพิ่มตารางที่เก็บ **ชื่อคนซ้ำ** (denormalised) → เพิ่มใน `NAME_COPIES` ของ `db/seed-demo.js`
  ไม่งั้นภาพหน้าจอที่ใช้ขายจะมีชื่อเก่ากับใหม่ปนกัน

ห้าม split code commit กับ doc commit — กัน doc drift

---

## Karpathy-Inspired Behavioral Guidelines

Behavioral guidelines to reduce common LLM coding mistakes.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

### 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

### 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

### 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

### 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

---

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`NorthSKK/PSSMS-web`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default label vocabulary (needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context repo — `CONTEXT.md` at root + `docs/adr/`. See `docs/agents/domain.md`.

สคริปต์ operator `scripts/import-pw-physics-media.js` เป็นข้อยกเว้นเฉพาะจุดของการตรวจชื่อโรงเรียน:
ชื่อในสคริปต์ใช้ยืนยันฐานข้อมูลปลายทางและปฏิเสธโรงเรียนอื่น ไม่ใช่ค่า default หรือข้อความใน UI.
ข้อยกเว้นต้องตรงชื่อไฟล์นี้เท่านั้น; `src/`, `public/` และโค้ด runtime ยังห้าม hardcode เหมือนเดิม.
