/**
 * สถานะบุคลากรที่ย้าย/ลาออกแล้ว — ปิดบัญชีแทนการลบ
 *
 * ⚠️ ห้ามลบครูที่เคยมีตารางสอน: `timetable.teacher_id` เป็น FK `ON DELETE CASCADE`
 * ลบผู้ใช้ทีเดียว = คาบสอนของครูคนนั้น **ทุกภาคเรียน** หายตาม รายงานเวลาเรียน/ปพ.5
 * ของเทอมที่ผ่านมาก็หายวิชานั้นไปด้วย · ครูที่ย้าย/ลาออกจึงเก็บแถวไว้ แล้วตั้งสถานะนี้
 *
 * ผล: ล็อกอินไม่ได้ (checkLogin) · token เดิมใช้ไม่ได้ (routes/gas.js เรียก isLeft)
 * · ไม่ขึ้นเป็นตัวเลือกครูสอนแทน (ทั้งสองตัวกรอง status='ปกติ' อยู่แล้ว)
 */
const { query } = require('./db');

const STAFF_LEFT = 'ย้าย/ลาออก';
const TTL_MS = 60 * 1000;
let snapshot = { at: 0, ids: new Set() };

async function isLeft(username) {
  const id = String(username || '').trim().toLowerCase();
  if (!id) return false;
  if (Date.now() - snapshot.at > TTL_MS) {
    const { rows } = await query(
      `SELECT LOWER(username) AS id FROM users
        WHERE UPPER(role) <> 'STUDENT' AND status=$1`, [STAFF_LEFT]);
    snapshot = { at: Date.now(), ids: new Set(rows.map(r => r.id)) };
  }
  return snapshot.ids.has(id);
}

function invalidate() { snapshot = { at: 0, ids: new Set() }; }

module.exports = { STAFF_LEFT, isLeft, invalidate };
