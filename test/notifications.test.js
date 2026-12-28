/**
 * การแจ้งเตือนในแอป (functions/notifications.js)
 * ใช้ผู้ใช้ของตัวเอง (tnotif_*) และลบเฉพาะแถวที่เทสนี้สร้าง
 */
'use strict';
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { ok, denied, stop, token } = require('./helpers/api');
const { query } = require('../lib/db');
const { schoolToday } = require('../lib/schoolDate');
const { thaiDate, thaiDateRange, notify } = require('../functions/notifications');

const A = 'tnotif_a', B = 'tnotif_B', C = 'tnotif_c', EXEC = 'tnotif_exec', LEFT = 'tnotif_left';
const as = (id, role = 'Teacher') => token({ id, role });
const FUTURE = '2099-03-02', PAST = '2020-03-02';   // ไกลพอที่จะไม่ชนโควตา/คาบใน seed

async function cleanup() {
  await query(`DELETE FROM notifications`);
  await query(`DELETE FROM substitute_assignments WHERE original_teacher_id LIKE 'tnotif_%'`);
  await query(`DELETE FROM leave_records WHERE teacher_id LIKE 'tnotif_%'`);
  await query(`DELETE FROM sarabun WHERE doc_type='เทสแจ้งเตือน'`);
  await query(`DELETE FROM users WHERE username LIKE 'tnotif_%'`);
}

before(async () => {
  await cleanup();
  for (const [u, n, role, status] of [
    [A, 'ครูเอ แจ้งเตือน', 'Teacher', 'ปกติ'], [B, 'ครูบี แจ้งเตือน', 'Teacher', 'ปกติ'],
    [C, 'ครูซี แจ้งเตือน', 'Teacher', 'ปกติ'], [EXEC, 'ผอ. แจ้งเตือน', 'Executive', null],
    [LEFT, 'รองผอ. ลาออก', 'Executive', 'ย้าย/ลาออก'],
  ]) {
    await query(`INSERT INTO users(username,password,full_name,role,department,status)
                 VALUES($1,'pw',$2,$3,'',$4)`, [u, n, role, status]);
  }
});
beforeEach(async () => {
  await query(`DELETE FROM notifications`);
  await query(`DELETE FROM substitute_assignments WHERE original_teacher_id LIKE 'tnotif_%'`);  // กันชนโควตาต่อวัน
});
after(async () => { await cleanup(); await stop(); });

const inbox = async (id, role) => (await ok('getNotifications', [], as(id, role))).items;
const leaveForm = (extra) => ({ type: 'ลาป่วย', startDate: '2027-01-05', endDate: '2027-01-06', reason: 'ความลับทางแพทย์', ...extra });

async function slot({ sub = null, status = 'รอจัด', date = FUTURE, period = '3', leaveId = null, orig = A } = {}) {
  const { rows } = await query(
    `INSERT INTO substitute_assignments(leave_id,date,period,day_of_week,original_teacher_id,sub_teacher_id,
       subject_code,subject_name,class,status)
     VALUES($1,$2,$3,'จันทร์',$4,$5,'ท99999','วิชาทดสอบ','ม.1/1',$6) RETURNING id`,
    [leaveId, date, period, orig, sub, status]);
  return rows[0].id;
}

test('วันที่ไทยแบบย่อ', () => {
  assert.equal(thaiDate('2027-01-05'), '5 ม.ค. 2570');
  assert.equal(thaiDateRange('2027-01-05', '2027-01-05'), '5 ม.ค. 2570');
  assert.equal(thaiDateRange('2027-01-05', '2027-01-06'), '5 ม.ค. 2570 – 6 ม.ค. 2570');
});

test('ยื่นใบลา → ฝ่ายบริหารทุกคนที่ยังอยู่ และไม่มีเหตุผลการลา', async () => {
  await ok('saveLeaveRequest', [leaveForm({ staffName: 'ชื่อปลอม' })], as(A));
  const { rows } = await query(`SELECT * FROM notifications`);
  const to = rows.map(r => r.user_id);
  assert.ok(to.includes('admin') && to.includes(EXEC));
  assert.ok(!to.includes(LEFT) && !to.includes(A));
  assert.ok(!JSON.stringify(rows).includes('ความลับ'));
  const [n] = await inbox(EXEC, 'Executive');
  assert.equal(n.kind, 'leave_request');
  assert.equal(n.page, 'Page_Leave_Admin');
  assert.equal(n.title, 'ครูเอ แจ้งเตือน ขอลาป่วย');
  assert.equal(n.body, '5 ม.ค. 2570 – 6 ม.ค. 2570');
  assert.equal(n.read, false);
});

test('ฝ่ายบริหารยื่นลาเอง ไม่แจ้งตัวเอง', async () => {
  await ok('saveLeaveRequest', [leaveForm()], as(EXEC, 'Executive'));
  assert.equal((await inbox(EXEC, 'Executive')).length, 0);
  assert.equal((await inbox('admin', 'Admin')).length, 1);
});

test('ผลพิจารณา → เจ้าของใบลา ผลเดิมซ้ำไม่แจ้งอีก', async () => {
  const { id } = await ok('saveLeaveRequest', [leaveForm()], as(A));
  await ok('reviewLeave', [id, 'อนุมัติ', 'หายไว ๆ'], 'admin');
  await ok('approveLeave', [id, '', 'หายไว ๆ'], 'admin');
  let list = await inbox(A);
  assert.equal(list.length, 1);
  assert.equal(list[0].kind, 'leave_result');
  assert.equal(list[0].page, 'Page_Leave_Request');
  assert.equal(list[0].title, 'ใบลาได้รับอนุมัติ');
  assert.match(list[0].body, /หายไว ๆ/);
  await ok('rejectLeave', [id, '', ''], 'admin');
  list = await inbox(A);
  assert.equal(list.length, 2);
  assert.equal(list[0].title, 'ใบลาไม่ได้รับอนุมัติ');
});

test('แอดมินบันทึกการลาแทน: อนุมัติแล้วเท่านั้นที่แจ้งครู', async () => {
  await ok('adminCreateLeave', [leaveForm({ teacherId: A, status: 'รอพิจารณา' })], 'admin');
  assert.equal((await inbox(A)).length, 0);
  await ok('adminCreateLeave', [leaveForm({ teacherId: A, status: 'อนุมัติ' })], 'admin');
  assert.equal((await inbox(A)).length, 1);
});

test('จัด เปลี่ยนครู และถอดครูสอนแทน', async () => {
  const id = await slot();
  await ok('assignSubstitute', [id, B, ''], 'admin');
  let [n] = await inbox(B);          // username มีตัวพิมพ์ใหญ่ — ต้องยังเจอ
  assert.equal(n.kind, 'substitute_assigned');
  assert.equal(n.page, 'Page_Dashboard_Teacher');
  assert.equal(n.body, '2 มี.ค. 2642 คาบ 3 วิชาทดสอบ ม.1/1');

  await ok('assignSubstitute', [id, B, 'แก้หมายเหตุ'], 'admin');
  assert.equal((await inbox(B)).length, 1, 'ครูคนเดิมไม่แจ้งซ้ำ');

  await ok('assignSubstitute', [id, C, ''], 'admin');
  assert.equal((await inbox(B))[0].kind, 'substitute_cancelled');
  assert.equal((await inbox(C))[0].kind, 'substitute_assigned');

  await ok('unassignSubstitute', [id], 'admin');
  await ok('unassignSubstitute', [id], 'admin');
  assert.deepEqual((await inbox(C)).map(x => x.kind), ['substitute_cancelled', 'substitute_assigned']);
});

test('ผู้บริหารที่ถูกจัดสอนแทนได้หน้าที่อยู่ในเมนูตัวเอง', async () => {
  await ok('assignSubstitute', [await slot(), EXEC, ''], 'admin');
  assert.equal((await inbox(EXEC, 'Executive'))[0].page, 'Page_Substitute_Admin');
});

test('saveSubstituteAssignment แจ้งครูสอนแทน', async () => {
  await ok('saveSubstituteAssignment', [{ date: FUTURE, period: '1', originalTeacherId: A, subTeacherId: B, subjectCode: 'ท99999' }], 'admin');
  assert.equal((await inbox(B))[0].kind, 'substitute_assigned');
});

test('จัดอัตโนมัติรวมเป็นรายการเดียวต่อครู เรียงตามคาบ', async () => {
  const picks = [];
  for (const period of ['5', '2']) picks.push({ assignmentId: await slot({ period }), subTeacherId: B });
  const res = await ok('applyAutoAssign', [picks], 'admin');
  assert.equal(res.applied.length, 2, JSON.stringify(res.failed));
  const list = await inbox(B);
  assert.equal(list.length, 1);
  assert.match(list[0].title, /2 คาบ/);
  assert.ok(list[0].body.indexOf('คาบ 2') < list[0].body.indexOf('คาบ 5'));
});

test('ลบใบลา แจ้งเฉพาะคาบที่ยังไม่ผ่านและยังไม่ถูกยกเลิก', async () => {
  const { id } = await ok('saveLeaveRequest', [leaveForm()], as(A));
  await query(`DELETE FROM notifications`);
  await slot({ leaveId: id, sub: B, status: 'จัดแล้ว', date: schoolToday() });
  await slot({ leaveId: id, sub: B, status: 'จัดแล้ว', date: PAST });
  await slot({ leaveId: id, sub: C, status: 'ยกเลิก' });
  await ok('deleteLeave', [id], as(A));
  const list = await inbox(B);
  assert.equal(list.length, 1);
  assert.equal(list[0].title, 'ยกเลิกคาบสอนแทนของคุณ 1 คาบ');
  assert.equal((await inbox(C)).length, 0);
});

test('ปิดบัญชีครูเจ้าของคาบ แจ้งครูที่รับสอนแทนไว้ล่วงหน้า', async () => {
  await slot({ orig: C, sub: B, status: 'ยืนยันแล้ว' });
  await ok('transferTeacherLoad', [{ fromId: C, term: '1', year: '2569', deactivate: true, items: [] }], 'admin');
  assert.equal((await inbox(B))[0].kind, 'substitute_cancelled');
});

test('สารบรรณ: แจ้งเมื่อตั้งหรือเปลี่ยนผู้รับผิดชอบเป็นคนอื่น', async () => {
  const doc = { docType: 'เทสแจ้งเตือน', docNumber: '1/2570', subject: 'ทดสอบ', year: '2570' };
  await ok('saveSarabun', [{ ...doc, requester: 'ครูเอ แจ้งเตือน' }], 'admin');
  const [n] = await inbox(A);
  assert.equal(n.kind, 'sarabun_assigned');
  assert.equal(n.page, 'Page_General');
  assert.equal(n.body, 'เทสแจ้งเตือน 1/2570 · ทดสอบ');

  const { rows } = await query(`SELECT id FROM sarabun WHERE doc_type='เทสแจ้งเตือน'`);
  const id = rows[0].id;
  await ok('saveSarabun', [{ ...doc, id, status: 'เสร็จสิ้น', requester: 'ครูเอ แจ้งเตือน' }], 'admin');
  assert.equal((await inbox(A)).length, 1, 'คนเดิมไม่แจ้งซ้ำ');
  await ok('saveSarabun', [{ ...doc, id, requester: 'ครูบี แจ้งเตือน' }], 'admin');
  assert.equal((await inbox(B)).length, 1);

  await ok('saveSarabun', [doc], as(A));
  assert.equal((await inbox(A)).length, 1, 'สร้างของตัวเองไม่แจ้ง');
  await ok('requestSarabunNumber', [{ docType: 'เทสแจ้งเตือน', amount: 3, year: '2570', requester: 'ครูบี แจ้งเตือน' }], 'admin');
  assert.equal((await inbox(B)).length, 2, 'ขอเลขเป็นชุดแจ้งครั้งเดียว');
});

test('กดอ่านได้เฉพาะของตัวเอง · [] ไม่ทำอะไร · ไม่ส่ง = ทั้งหมด', async () => {
  await notify([A, A, '', null, B], { kind: 'x', title: 'หนึ่ง' });
  await notify(A, { kind: 'x', title: 'สอง' });
  const mine = await inbox(A);
  assert.equal(mine.length, 2, 'ไม่ซ้ำและไม่มีค่าว่าง');
  await denied('markNotificationsRead', [[mine[0].id]], as(B));
  assert.equal((await ok('getNotifications', [], as(A))).unread, 2);
  await ok('markNotificationsRead', [[]], as(A));
  assert.equal((await ok('getNotifications', [], as(A))).unread, 2);
  await ok('markNotificationsRead', [[mine[0].id]], as(A));
  assert.equal((await ok('getNotifications', [], as(A))).unread, 1);
  const res = await ok('markNotificationsRead', [], as(A));
  assert.equal(res.status, 'success');
  assert.equal((await ok('getNotifications', [], as(A))).unread, 0);
  assert.equal((await ok('getNotifications', [], as(B))).unread, 1);
});

test('รายการเก่ากว่า 90 วันถูกลบ', async () => {
  await query(`INSERT INTO notifications(user_id,kind,title,created_at) VALUES($1,'x','เก่า',NOW()-INTERVAL '91 days')`, [A]);
  await notify(A, { kind: 'x', title: 'ใหม่' });
  assert.deepEqual((await inbox(A)).map(n => n.title), ['ใหม่']);
});

test('นักเรียนเรียกไม่ได้', async () => {
  await denied('getNotifications', [], 'student');
  await denied('markNotificationsRead', [], 'student');
});

test('ระบบแจ้งเตือนพัง ครูยังยื่นใบลาได้', async () => {
  await query(`ALTER TABLE notifications RENAME TO notifications_broken`);
  try {
    const res = await ok('saveLeaveRequest', [leaveForm()], as(A));
    assert.equal(res.status, 'success');
    const { rows } = await query(`SELECT 1 FROM leave_records WHERE id=$1`, [res.id]);
    assert.equal(rows.length, 1);
  } finally {
    await query(`ALTER TABLE notifications_broken RENAME TO notifications`);
  }
});
