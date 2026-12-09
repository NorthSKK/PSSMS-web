const { query } = require('../lib/db');

module.exports = async function getTeachersForTimetable() {
  const { rows } = await query(
    `SELECT username, full_name, role, status FROM users
     WHERE UPPER(role) IN ('TEACHER','ADMIN','EXECUTIVE')
     ORDER BY username`
  );
  // active=false = ย้าย/ลาออกแล้ว — ยังส่งมาเพื่อให้ตารางสอนภาคเรียนก่อน ๆ แสดงชื่อได้
  // ตัวเลือก "ครูที่รับต่อ" ต้องกรองออกเอง
  return rows.map(r => ({ id: r.username, name: r.full_name, role: r.role.toUpperCase(),
    active: !r.status || r.status === 'ปกติ' }));
};
