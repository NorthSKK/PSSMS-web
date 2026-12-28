# หน้าเว็บ

กลับไป [สารบัญ](README.md) · เกี่ยวข้อง [architecture.md](architecture.md)

เป็นหน้าเดียว (SPA) ที่ `public/index.html` เนื้อหาของแต่ละหน้าอยู่ใน `src/Page_*.html`
โค้ดอยู่ใน `src/Scripts_*.html` สไตล์รวมอยู่ที่ `src/Styles.html` ใช้ Bootstrap 5 ไม่มีขั้นตอน build

## หน้าเปิดขึ้นมาอย่างไร

1. เมนูเรียก `loadPage('Page_X')` ใน `src/Scripts_Core.html`
2. ขอ HTML ผ่าน `getPage` (`functions/getPage.js`) มี cache ใน sessionStorage ที่ผูกกับเลข build
3. `setupPageContent` ใส่ HTML ลง `#page-content` แล้วเรียกฟังก์ชันเริ่มของหน้านั้น

`<script>` ใน `Page_*.html` **ไม่ทำงาน** เพราะใส่ด้วย `innerHTML` โค้ดต้องอยู่ใน `Scripts_*.html`

## หน้าทั้งหมด

| หน้า | ใช้ทำอะไร | โค้ดหลัก |
|---|---|---|
| `Page_Dashboard_Admin` | หน้าแรกของ Admin | `src/Scripts_Admin.html` |
| `Page_Dashboard_Executive` | หน้าแรกของ ผอ. | `src/Scripts_Core.html` |
| `Page_Dashboard_Teacher` | หน้าแรกของครู | `src/Scripts_Teacher.html` |
| `Page_Dashboard_Student` | หน้าแรกของนักเรียน | `src/Scripts_Core.html` |
| `Page_Academic` | เช็คชื่อ หน้าเสาธง บันทึกการสอน | `src/Scripts_Academic.html` |
| `Page_Academic_Report` | สถิติเวลาเรียน | `src/Scripts_Academic.html` |
| `Page_Lesson_History` | แฟ้มบันทึกหลังสอน | `src/Scripts_Academic.html` |
| `Page_Student_Watch` | ติดตามนักเรียนรายวันและสะสม | `src/Scripts_Academic.html` |
| `Page_Teacher_Progress` | ติดตามงานครู (พักไว้) | `src/Scripts_Academic.html` |
| `Page_Subject_Config` | โครงสร้างคะแนนของวิชา | `src/Scripts_Score.html` |
| `Page_Score_Entry` | กรอกคะแนนและพิมพ์ ปพ.5 | `src/Scripts_Score.html` |
| `Page_Admin_Timetable` | จัดตารางสอน แลก และโอนคาบ | `src/Scripts_Admin.html` |
| `Page_Admin_Timetable_Overview` | หน้าเก่า พาไป `Page_Admin_Timetable` | `src/Scripts_Core.html` |
| `Page_Teacher_Timetable` | ตารางสอนของครู | `src/Scripts_Teacher.html` |
| `Page_Admin_Users` | นักเรียน บุคลากร และครูที่ปรึกษา | `src/Scripts_Admin.html` |
| `Page_Admin_Settings` | ชื่อโรงเรียน โลโก้ เทอม | `src/Scripts_Admin.html` |
| `Page_Admin_Curriculum` | คลังตัวชี้วัด | `src/Scripts_Admin.html` |
| `Page_Admin_Clubs` | จัดการชุมนุม | `src/Scripts_Admin.html` |
| `Page_Teacher_Clubs` | ชุมนุมที่ครูดูแล | `src/Scripts_Teacher.html` |
| `Page_Student_Clubs` | นักเรียนลงชุมนุม | `src/Scripts_General.html` |
| `Page_Leave_Request` | ครูยื่นใบลา | `src/Scripts_General.html` |
| `Page_Leave_Admin` | พิจารณาและบันทึกการลา | `src/Scripts_General.html` |
| `Page_Substitute_Admin` | จัดสอนแทน | `src/Scripts_General.html` |
| `Page_General` | งานสารบรรณ | `src/Scripts_General.html` |
| `Page_Project_Documents` | เอกสารโครงการ | `src/Scripts_General.html` |
| `Page_Teaching_Media` | สื่อการสอน | `src/Scripts_General.html` |
| `Page_Professional_Development` | พัฒนาวิชาชีพ เปิดเป็นรายโรงเรียน | `src/Scripts_Professional_Development.html` |
| `Page_Calendar` | ปฏิทินปฏิบัติงาน | `src/Scripts_Calendar.html` |
| `Page_Savings` | บันทึกเงินออม | `src/Scripts_Savings.html` |
| `Page_Budget` | งบประมาณ ยังเป็นหน้าแจ้งว่ากำลังพัฒนา | ไม่มี |
| `Page_Personnel` | หน้ารวมลิงก์ของฝ่ายบุคคล | ไม่มี |
| `Page_Student_Academic` | ผลการเรียนของฉัน | `src/Scripts_Student.html` |
| `Page_Student_Timetable` | ตารางเรียนของฉัน | `src/Scripts_Student.html` |
| `Page_Student_Savings` | เงินออมของฉัน | `src/Scripts_Student.html` |
| `Page_Student_Calendar` | ปฏิทินของนักเรียน | `src/Scripts_Student.html` |

บางไฟล์ลงท้าย `.html.html` เป็นชื่อที่ติดมาจากระบบเดิม ไม่ใช่ไฟล์ซ้ำ
แม่แบบพิมพ์ ปพ.5 อยู่ที่ `src/Template_PP5.html`

## หน้าแรกโหลดเป็นชุด

`getTeacherDashboardBundle` `getAdminDashboardBundle` และ `getExecutiveDashboardBundle`
รวมหลายส่วนในคำขอเดียว ส่วนไหนล้มก็คืน error เฉพาะส่วนนั้น
สองตัวแรกอยู่ใน `functions/getTeacherDashboardBundle.js` และ `functions/getAdminDashboardBundle.js`
ตัวของ ผอ. และของนักเรียนอยู่ใน `functions/missing.js`

## กระดิ่งแจ้งเตือน

อยู่บนแถบบนของบุคลากรทุกหน้า (นักเรียนไม่มี) โค้ดคือกลุ่ม `_nt*` ใน `src/Scripts_Core.html`
ดึงใหม่ตอนล็อกอิน ตอนกดเปิด ตอนกลับมาที่แท็บ และทุก 60 วินาทีขณะแท็บเปิดอยู่
กดรายการแล้วไปหน้าที่ระบุใน `page` ส่วนเรื่องที่แจ้งและผู้รับอยู่ใน `functions/notifications.js`

## กติกาเวลาแก้หน้า

- ทุกไฟล์ `Scripts_*.html` อยู่ใน global scope เดียวกัน ชื่อซ้ำจะทับกันเงียบ ๆ
- ตั้งค่าช่องวันที่ด้วย `setDateValue()` และช่องเลือกด้วย `setSelectValue()` ห้ามใส่ `.value` ตรง ๆ
- ทุกคำสั่งเขียนต้องมี `withFailureHandler` ไม่อย่างนั้นปุ่มจะหมุนค้าง
- ใช้สีจากตัวแปร `--p-*` เพื่อให้โหมดมืดอ่านออก
- ข้อความที่ผู้ใช้พิมพ์ต้องใส่ด้วย `textContent` หรือ escape ก่อน
- ห้ามมีแท็ก `<script>` อยู่ในข้อความ JavaScript เพราะ `routes/assets.js` จะตัดออก

## เพิ่มหน้าใหม่

สร้างไฟล์ `Page_*.html` ใน `src/` → เขียนฟังก์ชันเริ่มใน `Scripts_*.html` → เพิ่มใน `setupPageContent`
และ `PAGE_DEPT` → เพิ่มเมนูใน `_renderAppWithConfig` → ตรวจว่าทุกบทบาทที่เห็นเมนูมีสิทธิ์เรียก
ฟังก์ชันของหน้านั้น → เพิ่มแถวในตารางข้างบน
