/**
 * เปลี่ยนครูกลางเทอม — โอนคาบ/ครูที่ปรึกษา/ชุมนุม แล้วปิดบัญชีครูเดิม (functions/teacherTransfer.js)
 *
 * บั๊กที่ล็อกไว้: `timetable.teacher_id` เป็น FK ON DELETE CASCADE — เดิมลบครูออกจากหน้า
 * จัดการผู้ใช้ทีเดียว คาบของครูคนนั้นทุกภาคเรียนหายตาม รายงานย้อนหลังหายวิชานั้นไปเงียบ ๆ
 *
 * เทสนี้สร้างครูของตัวเอง (tmove_*) ไม่แตะครูใน seed
 */
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ok, denied, call, stop, token } = require('./helpers/api');
const { query } = require('../lib/db');
const { schoolToday } = require('../lib/schoolDate');
const { TERM, YEAR } = require('./helpers/fixtures');

const A = 'tmove_a', B = 'tmove_b', C = 'tmove_c';
const OLD_TERM = '2', OLD_YEAR = String(Number(YEAR) - 1);

async function cleanup() {
  await query(`DELETE FROM substitute_assignments WHERE original_teacher_id LIKE 'tmove_%' OR sub_teacher_id LIKE 'tmove_%'`);
  await query(`DELETE FROM club_advisors WHERE teacher_id LIKE 'tmove_%'`);
  await query(`DELETE FROM clubs WHERE club_id='CLUB_TMOVE'`);
  await query(`DELETE FROM timetable WHERE teacher_id LIKE 'tmove_%'`);
  await query(`DELETE FROM users WHERE username LIKE 'tmove_%'`);
}

async function addRow(teacher, code, level, room, day, period, term = TERM, year = YEAR) {
  const { rows } = await query(
    `INSERT INTO timetable(subject_code,subject_name,level,room,location,teacher_id,day,period,term,year)
     VALUES($1,$2,$3,$4,'',$5,$6,$7,$8,$9) RETURNING id`,
    [code, code === 'HR' ? 'โฮมรูม' : 'วิชาทดสอบ', level, room, teacher, day, period, term, year]);
  return rows[0].id;
}

before(async () => {
  await cleanup();
  for (const [u, n] of [[A, 'ครูเดิม ย้ายออก'], [B, 'ครูใหม่ รับต่อ'], [C, 'ครูอีกคน']]) {
    await query(`INSERT INTO users(username,password,full_name,role,department,status)
                 VALUES($1,'pw',$2,'Teacher','',NULL)`, [u, n]);
  }
});
after(async () => { await cleanup(); await stop(); });

test('ครูทั่วไปเรียกไม่ได้', async () => {
  await denied('getTeacherLoad', [A, TERM, YEAR], 'teacher1');
  await denied('transferTeacherLoad', [{ fromId: A, term: TERM, year: YEAR, items: [] }], 'teacher1');
});

test('โอนบางวิชา — ย้ายเฉพาะแถวที่เลือก เทอมก่อนไม่ถูกแตะ', async () => {
  const s1 = [await addRow(A, 'ทด101', 'ม.1', '1', 'จันทร์', '1'), await addRow(A, 'ทด101', 'ม.1', '1', 'พุธ', '2')];
  const s2 = await addRow(A, 'ทด102', 'ม.1', '2', 'อังคาร', '3');
  const old = await addRow(A, 'ทด101', 'ม.1', '1', 'จันทร์', '1', OLD_TERM, OLD_YEAR);

  const load = await ok('getTeacherLoad', [A, TERM, YEAR], 'admin');
  const g = load.groups.find(x => x.subjectCode === 'ทด101');
  assert.deepStrictEqual(g.rowIds.sort(), s1.sort());
  assert.strictEqual(g.className, 'ม.1/1');

  const res = await ok('transferTeacherLoad', [{ fromId: A, term: TERM, year: YEAR,
    items: [{ kind: 'timetable', rowIds: g.rowIds, toId: B }] }], 'admin');
  assert.strictEqual(res.moved.periods, 2);

  const { rows } = await query(`SELECT id, teacher_id FROM timetable WHERE id = ANY($1::int[])`, [[...s1, s2, old]]);
  const by = Object.fromEntries(rows.map(r => [r.id, r.teacher_id]));
  assert.strictEqual(by[s1[0]], B);
  assert.strictEqual(by[s2], A, 'วิชาที่ไม่ได้เลือกต้องอยู่กับครูเดิม');
  assert.strictEqual(by[old], A, 'ภาคเรียนที่ผ่านมาต้องไม่ถูกแตะ');
});

test('แถวที่ไม่ใช่ของครูเดิมแล้ว → ล้มทั้งชุด ไม่มีอะไรถูกเขียน', async () => {
  const mine = await addRow(A, 'ทด103', 'ม.3', '1', 'ศุกร์', '4');
  const notMine = await addRow(C, 'ทด104', 'ม.3', '2', 'ศุกร์', '5');
  const msg = await denied('transferTeacherLoad', [{ fromId: A, term: TERM, year: YEAR,
    items: [{ kind: 'timetable', rowIds: [mine], toId: B }, { kind: 'timetable', rowIds: [notMine], toId: B }] }], 'admin');
  assert.match(msg, /เปลี่ยนไประหว่างนี้/);
  const { rows } = await query(`SELECT teacher_id FROM timetable WHERE id=$1`, [mine]);
  assert.strictEqual(rows[0].teacher_id, A, 'แถวแรกต้อง rollback');
});

test('รับต่อด้วยครูคนเดิมหรือครูที่ปิดบัญชีแล้วไม่ได้', async () => {
  const id = await addRow(A, 'ทด105', 'ม.4', '1', 'จันทร์', '5');
  await denied('transferTeacherLoad', [{ fromId: A, term: TERM, year: YEAR,
    items: [{ kind: 'timetable', rowIds: [id], toId: A }] }], 'admin');
  await query(`UPDATE users SET status='ย้าย/ลาออก' WHERE username=$1`, [C]);
  const msg = await denied('transferTeacherLoad', [{ fromId: A, term: TERM, year: YEAR,
    items: [{ kind: 'timetable', rowIds: [id], toId: C }] }], 'admin');
  assert.match(msg, /ย้าย\/ลาออก/);
  await query(`UPDATE users SET status=NULL WHERE username=$1`, [C]);
});

test('แบ่งรายคาบให้หลายคน + ครูที่รับต่อมีคาบชน → ปฏิเสธ เว้นแต่ยืนยัน allowClash', async () => {
  const p1 = await addRow(A, 'ทด105', 'ม.4', '1', 'จันทร์', '6');
  const p2 = await addRow(A, 'ทด105', 'ม.4', '1', 'อังคาร', '6');
  const busy = await addRow(C, 'ทด106', 'ม.4', '2', 'อังคาร', '6');

  // แยกรายคาบ: คาบจันทร์ไป B, คาบอังคารไป C ซึ่งมีสอนอยู่แล้ว
  const items = [{ kind: 'timetable', rowIds: [p1], toId: B }, { kind: 'timetable', rowIds: [p2], toId: C }];
  const msg = await denied('transferTeacherLoad', [{ fromId: A, term: TERM, year: YEAR, items }], 'admin');
  assert.match(msg, /คาบชน 1 คาบ/);
  assert.match(msg, /ม\.4\/1 กับ ม\.4\/2/);
  const before = await query(`SELECT teacher_id FROM timetable WHERE id = ANY($1::int[]) ORDER BY id`, [[p1, p2]]);
  assert.deepStrictEqual(before.rows.map(r => r.teacher_id), [A, A], 'ชนแล้วต้องไม่มีอะไรถูกเขียน');

  const res = await ok('transferTeacherLoad', [{ fromId: A, term: TERM, year: YEAR, items, allowClash: true }], 'admin');
  assert.strictEqual(res.moved.periods, 2);
  const after = await query(`SELECT id, teacher_id FROM timetable WHERE id = ANY($1::int[])`, [[p1, p2, busy]]);
  const by = Object.fromEntries(after.rows.map(r => [r.id, r.teacher_id]));
  assert.deepStrictEqual([by[p1], by[p2], by[busy]], [B, C, C]);
});

test('ลบครูที่มีตารางสอนไม่ได้ — ชี้ไปที่การโอนแทน', async () => {
  const msg = await denied('deleteUser', [A], 'admin');
  assert.match(msg, /โอนคาบสอน/);
  const { rows } = await query(`SELECT 1 FROM users WHERE username=$1`, [A]);
  assert.strictEqual(rows.length, 1);
});

test('ปิดบัญชีทั้งที่ยังโอนไม่ครบ → ปฏิเสธ', async () => {
  const msg = await denied('transferTeacherLoad', [{ fromId: A, term: TERM, year: YEAR, items: [], deactivate: true }], 'admin');
  assert.match(msg, /ยังโอนไม่ครบ/);
  const edit = await denied('editUser', [{ username: A, password: 'pw', fullname: 'ครูเดิม ย้ายออก',
    role: 'Teacher', dept: '', email: '', status: 'ย้าย/ลาออก' }], 'admin');
  assert.match(edit, /โอนให้ครูคนอื่นก่อน/);
});

test('โอนทั้งหมด + ครูที่ปรึกษา + ชุมนุม แล้วปิดบัญชี', async () => {
  // ครูที่ปรึกษา ม.5/1 (A คนเดียว) และ ม.5/2 (A + B ร่วม)
  for (const d of ['จันทร์', 'อังคาร']) {
    await addRow(A, 'HR', 'ม.5', '1', d, '0');
    await addRow(A, 'HR', 'ม.5', '2', d, '0');
    await addRow(B, 'HR', 'ม.5', '2', d, '0');
  }
  await query(`INSERT INTO clubs(club_id,club_name,term,year) VALUES('CLUB_TMOVE','ชุมนุมทดสอบ',$1,$2)`, [TERM, YEAR]);
  await query(`INSERT INTO club_advisors(club_id,teacher_id,teacher_name,term,year) VALUES('CLUB_TMOVE',$1,'ครูเดิม',$2,$3)`, [A, TERM, YEAR]);
  const today = schoolToday();
  // A รับสอนแทนไว้ล่วงหน้า 1 คาบ และมีคาบรอจัดจากใบลาของตัวเอง 1 คาบ
  await query(`INSERT INTO substitute_assignments(date,period,original_teacher_id,sub_teacher_id,sub_teacher_name,status)
               VALUES($1::date,'2',$2,$3,'ครูเดิม','จัดแล้ว'), ($1::date,'3',$3,NULL,NULL,'รอจัด')`, [today, C, A]);

  const load = await ok('getTeacherLoad', [A, TERM, YEAR], 'admin');
  assert.deepStrictEqual(load.homeroom.map(h => h.className).sort(), ['ม.5/1', 'ม.5/2']);
  assert.strictEqual(load.clubs[0].clubId, 'CLUB_TMOVE');
  assert.strictEqual(load.futureSubs.asSubstitute, 1);

  const oldToken = token({ id: A, role: 'Teacher' });
  assert.ok(!(await call('getTeachersForTimetable', [], oldToken)).__error, 'ก่อนปิดบัญชี token ยังใช้ได้');

  const items = [
    ...load.groups.map(g => ({ kind: 'timetable', rowIds: g.rowIds, toId: g.subjectCode === 'ทด102' ? C : B })),
    ...load.homeroom.map(h => ({ kind: 'homeroom', className: h.className, toId: B })),
    { kind: 'club', clubId: 'CLUB_TMOVE', toId: C },
  ];
  const res = await ok('transferTeacherLoad', [{ fromId: A, term: TERM, year: YEAR, items, deactivate: true }], 'admin');
  assert.strictEqual(res.moved.homeroom, 2);
  assert.strictEqual(res.subs.reopened, 1);
  assert.strictEqual(res.subs.cancelled, 1);

  const hr = await query(`SELECT level, room, teacher_id FROM timetable WHERE subject_code='HR' AND level='ม.5' AND term=$1 AND year=$2`, [TERM, YEAR]);
  assert.strictEqual(hr.rows.filter(r => r.room === '1' && r.teacher_id === B).length, 2, 'ม.5/1 ย้ายไป B');
  assert.strictEqual(hr.rows.filter(r => r.room === '2').length, 2, 'ม.5/2 ไม่เกิดโฮมรูมซ้อน');
  const club = await query(`SELECT teacher_id, teacher_name FROM club_advisors WHERE club_id='CLUB_TMOVE'`);
  assert.deepStrictEqual(club.rows, [{ teacher_id: C, teacher_name: 'ครูอีกคน' }]);
  const sub = await query(`SELECT status, sub_teacher_id FROM substitute_assignments WHERE original_teacher_id=$1`, [C]);
  assert.deepStrictEqual(sub.rows, [{ status: 'รอจัด', sub_teacher_id: null }]);

  const u = await query(`SELECT status FROM users WHERE username=$1`, [A]);
  assert.strictEqual(u.rows[0].status, 'ย้าย/ลาออก');
  // ภาคเรียนที่ผ่านมายังอยู่ครบ
  const old = await query(`SELECT COUNT(*)::int n FROM timetable WHERE teacher_id=$1 AND term=$2 AND year=$3`, [A, OLD_TERM, OLD_YEAR]);
  assert.strictEqual(old.rows[0].n, 1);

  const login = await ok('checkLogin', [A, 'pw']);
  assert.strictEqual(login.status, 'fail');
  assert.match(login.message, /ย้าย\/ลาออก/);
  assert.match((await call('getTeachersForTimetable', [], oldToken)).__error, /ถูกปิดแล้ว/);

  const list = await ok('getTeachersForTimetable', [], 'admin');
  assert.strictEqual(list.find(t => t.id === A).active, false);
  assert.strictEqual(list.find(t => t.id === B).active, true);
});

test('หน้าเว็บ: แท็บโอนคาบสอนมีจริง และฟังก์ชันที่เรียกมีอยู่', () => {
  const page = fs.readFileSync(path.join(__dirname, '../src/Page_Admin_Timetable.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../src/Scripts_Admin.html'), 'utf8');
  assert.match(page, /id="ttoTabTransfer"/);
  assert.match(page, /<\/i>โอนคาบสอน\s*</);
  for (const fn of ['ttoTransferLoad', 'ttoTransferSubmit', 'ttoTransferSetAll', 'ttoTransferToggleSplit', '_ttoTransferMarkClash']) {
    assert.match(js, new RegExp(`function ${fn}\\(`), fn);
  }
});

test('หน้าเว็บ: ตัวเลือกครูต่อท้ายบทบาท แยกบัญชีแอดมินกับบัญชีครูชื่อเดียวกันได้', () => {
  const vm = require('vm');
  const js = fs.readFileSync(path.join(__dirname, '../src/Scripts_Admin.html'), 'utf8');
  const grab = (name) => {
    const i = js.indexOf(name);
    const start = js.lastIndexOf('\n', i) + 1;
    let depth = 0, j = js.indexOf('{', i);
    for (; j < js.length; j++) { if (js[j] === '{') depth++; else if (js[j] === '}' && --depth === 0) break; }
    return js.slice(start, j + 2);
  };
  const ctx = { _ttoTeachers: [
    { id: 'u1', name: 'ครูเอ', role: 'ADMIN' }, { id: 'u2', name: 'ครูเอ', role: 'TEACHER' },
    { id: 'u3', name: 'ครูบี', role: 'TEACHER' }, { id: 'u4', name: 'ครูบี', role: 'TEACHER' },
  ] };
  vm.runInNewContext(grab('var _TTO_ROLE_TH') + grab('function _ttoStaffLabel('), ctx);
  assert.strictEqual(ctx._ttoStaffLabel(ctx._ttoTeachers[0]), 'ครูเอ · แอดมิน');
  assert.strictEqual(ctx._ttoStaffLabel(ctx._ttoTeachers[1]), 'ครูเอ · ครู');
  assert.strictEqual(ctx._ttoStaffLabel(ctx._ttoTeachers[2]), 'ครูบี · ครู (u3)');
  // ตัวเลือกครูที่รับต่อในแต่ละแถวใช้ป้ายนี้ ไม่ใช่ชื่อเปล่า
  assert.match(js, /_ttoEsc\(_ttoStaffLabel\(t\)\)/);
});
