const { query } = require('../lib/db');
const getSystemConfig = require('./getSystemConfig');
const { STAFF_LEFT } = require('../lib/staffStatus');

module.exports = async function checkLogin([username, password]) {
  const [result, config] = await Promise.all([
    query(
      `SELECT username, full_name, role, department, status FROM users WHERE username=$1 AND password=$2`,
      [String(username || '').trim(), String(password || '').trim()]
    ),
    getSystemConfig(),
  ]);

  const user = result.rows[0];
  if (!user) return { status: 'fail', message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' };
  if (String(user.role).toUpperCase() !== 'STUDENT' && user.status === STAFF_LEFT) {
    return { status: 'fail', message: 'บัญชีนี้ถูกปิดแล้ว (ย้าย/ลาออก) — ติดต่อผู้ดูแลระบบ' };
  }

  return {
    status: 'success',
    id: user.username,
    name: user.full_name,
    role: user.role,
    dept: user.department || '',
    currentTerm: config.term,
    currentYear: config.year,
  };
};
