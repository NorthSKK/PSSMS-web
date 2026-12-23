'use strict';
/**
 * นักเรียนเรียกได้เฉพาะชื่อในลิสต์นี้ — ที่เหลือถูกปฏิเสธโดยปริยาย
 * เพิ่มชื่อในลิสต์ต้องตั้งใจ: ถ้าคืนข้อมูลรายคน ต้องผ่าน resolveStudentId ก่อน
 */
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { call, ok, denied, stop } = require('./helpers/api');
const { query } = require('../lib/db');

after(stop);

const ALLOWED = new Set([
  'checkLogin', 'getSystemConfig', 'getDemoAccounts',
  'createProblemReport', 'getLicenseStatus', 'getAvailableTerms', 'getPage',
  'getStudentDashboardBundle', 'getStudentWeeklyTimetable', 'getStudentAcademicSummary',
  'getClubList', 'getMyClub', 'registerToClub', 'unregisterFromClub',
  'getSavingsBalance', 'getSavingsHistory', 'getCalendarEvents',
  'getMediaCards', 'getMediaCardOptions', 'getMediaCardFiles', 'getMediaFileTicket',
]);

const source = fs.readFileSync(path.join(__dirname, '../routes/gas.js'), 'utf8');
const names = [...source.match(/const handlers = \{([\s\S]*?)\n\};/)[1].matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]);

test('คำสั่งนอกลิสต์ของนักเรียนถูกปฏิเสธทุกตัว', async () => {
  assert.ok(names.length > 100);
  const open = [];
  for (const fn of names.filter((n) => !ALLOWED.has(n))) {
    const res = await call(fn, [], 'student');
    // ฟีเจอร์พัฒนาวิชาชีพที่ปิดอยู่ตอบว่ายังไม่เปิดก่อนถึงด่านบทบาท
    if (!/สงวนสิทธิ์|ยังไม่(ได้)?เปิด|ไม่เปิดใช้/.test(res.__error || '')) open.push(`${fn}: ${JSON.stringify(res).slice(0, 80)}`);
  }
  assert.deepEqual(open, []);
});

test('ใบลาทั้งโรงเรียนและการพิจารณาเป็นของฝ่ายบริหาร', async () => {
  for (const [fn, args] of [['getAllLeaves', ['2569', 'all']], ['getPendingLeaves', []],
    ['getPendingSubstitutes', []], ['getAdminDashboardBundle', []], ['reviewLeave', ['x', 'อนุมัติ', '']]]) {
    await denied(fn, args, 'teacher1');
  }
  for (const who of ['admin', 'executive']) assert.ok(Array.isArray(await ok('getAllLeaves', ['2569', 'all'], who)));
});

test('ครูเห็นประวัติการลาของตัวเองเท่านั้น แม้ส่งรหัสคนอื่นมา', async () => {
  const other = await ok('getLeaveRequestBundle', ['teacher4'], 'admin');
  assert.ok(other.history.length > 0);
  const mine = await ok('getLeaveRequestBundle', ['teacher4'], 'teacher1');
  assert.ok(mine.history.every((r) => r.teacherId === 'teacher1'));
});

test('รายการสิ่งที่ต้องทำผูกกับคนที่ล็อกอิน ไม่ใช่รหัสที่ส่งมา', async () => {
  try {
    await ok('saveTodoList', ['teacher2', '[{"t":"ของครู 1"}]'], 'teacher1');
    assert.equal(await ok('getTodoList', ['teacher1'], 'teacher2'), '[]');
    assert.match(await ok('getTodoList', ['teacher2'], 'teacher1'), /ของครู 1/);
  } finally {
    await query(`DELETE FROM system_settings WHERE key='todo' AND subkey IN ('teacher1','teacher2')`);
  }
});

test('หน้าของนักเรียนยังโหลดข้อมูลได้', async () => {
  for (const [fn, args] of [['getStudentDashboardBundle', ['', '1', '2569']], ['getStudentWeeklyTimetable', ['', '1', '2569']],
    ['getStudentAcademicSummary', ['', '1', '2569']], ['getClubList', ['1', '2569']], ['getMyClub', ['', '1', '2569']],
    ['getSavingsBalance', ['']], ['getSavingsHistory', ['']], ['getCalendarEvents', []], ['getMediaCards', []],
    ['getMediaCardOptions', []], ['getAvailableTerms', []], ['getLicenseStatus', []], ['getPage', ['Page_Dashboard_Student']]]) {
    await ok(fn, args, 'student');
  }
});
