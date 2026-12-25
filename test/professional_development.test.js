'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { ok, denied, stop, TOKENS, baseURL } = require('./helpers/api');
const { query } = require('../lib/db');
const storage = require('../lib/storage');

after(async () => { await query("DELETE FROM professional_development_activities WHERE title LIKE 'อบรมทดสอบ%'"); await stop(); });

const PDF = Buffer.from('%PDF-1.4\nprofessional development proof\n%%EOF', 'utf8');

async function uploadProof(activityId, filename) {
  const boundary = '----pssms-pd-' + Date.now() + Math.random().toString(16).slice(2);
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/pdf\r\n\r\n`, 'utf8'),
    PDF,
    Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
  ]);
  const base = await baseURL();
  return new Promise((resolve, reject) => {
    const req = http.request(`${base}/api/media/professional-development/${activityId}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${TOKENS.teacher1}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': body.length,
      },
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode, body: JSON.parse(raw) });
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('ตัวเลือกหลักฐานบอกสถานะ storage และ allowlist ชุดเดียวกับจุดอัปโหลด', async () => {
  const options = await ok('getProfessionalDevelopmentOptions', [], 'teacher1');
  assert.equal(options.uploadEnabled, true);
  assert.equal(options.uploadDisabledReason, '');
  assert.equal(options.maxUploadMB, 25);
  assert.equal(options.maxFilesPerActivity, 20);
  assert.deepEqual(options.allowedExts, ['pdf', 'jpg', 'png', 'webp', 'docx']);
  assert.match(options.allowedLabel, /PDF/);
});

test('ตัวเลือกบอกว่าเปิด AI อ่านเอกสารไหม โดยไม่ส่งค่า key ออกไป', async () => {
  const prevKey = process.env.OPENAI_API_KEY, prevUrl = process.env.PD_AI_SCAN_URL;
  try {
    delete process.env.OPENAI_API_KEY; delete process.env.PD_AI_SCAN_URL;
    let options = await ok('getProfessionalDevelopmentOptions', [], 'teacher1');
    assert.equal(options.scanEnabled, false);
    process.env.OPENAI_API_KEY = 'sk-test-secret-value';
    options = await ok('getProfessionalDevelopmentOptions', [], 'teacher1');
    assert.equal(options.scanEnabled, true);
    assert.doesNotMatch(JSON.stringify(options), /sk-test-secret-value/);
  } finally {
    if (prevKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevKey;
    if (prevUrl === undefined) delete process.env.PD_AI_SCAN_URL; else process.env.PD_AI_SCAN_URL = prevUrl;
  }
});

test('ไม่รับไฟล์เมื่อ storage ไม่ได้ตั้งค่า และส่งเหตุผลชุดเดียวให้หน้าเว็บ', async t => {
  const created = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบ storage ปิด', type: 'อบรม', startsAt: '2026-09-14T09:00', status: 'ร่าง',
  }], 'teacher1');
  t.mock.method(storage, 'isConfigured', () => false);

  const options = await ok('getProfessionalDevelopmentOptions', [], 'teacher1');
  assert.equal(options.uploadEnabled, false);
  assert.match(options.uploadDisabledReason, /ยังไม่เปิดให้อัปโหลดไฟล์/);

  const uploaded = await uploadProof(created.id, 'หลักฐาน.pdf');
  assert.equal(uploaded.status, 503);
  assert.equal(uploaded.body.__error, options.uploadDisabledReason);
  const activity = await ok('getProfessionalDevelopmentActivity', [created.id], 'teacher1');
  assert.equal(activity.attachments.length, 0);
});

test('กิจกรรมสถานะร่างแนบหลักฐานหลายไฟล์ที่มีชื่อไทยและเว้นวรรคได้', async () => {
  const created = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบแนบหลายไฟล์', type: 'อบรม', startsAt: '2026-09-14T09:00', status: 'ร่าง',
  }], 'teacher1');
  const names = ['11คลื่นกล 5.pdf', 'หลักฐาน ใบที่ 2.pdf'];
  for (const name of names) {
    const uploaded = await uploadProof(created.id, name);
    assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
    assert.equal(uploaded.body.__result.status, 'success');
  }
  const activity = await ok('getProfessionalDevelopmentActivity', [created.id], 'teacher1');
  assert.equal(activity.status, 'ร่าง');
  assert.deepEqual(activity.attachments.map(file => file.name), names);
});

test('พัฒนาวิชาชีพเป็นข้อมูลส่วนตัวครูและ snapshot ผู้ร่วมกิจกรรม', async () => {
  const created = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบสิทธิ์', type: 'อบรม', startsAt: '2026-09-14T09:00:00+07:00',
    endsAt: '2026-09-14T16:00:00+07:00', participants: [
      { kind: 'teacher', referenceId: 'teacher2', role: 'วิทยากร' },
      { kind: 'student', referenceId: '01901' }, { kind: 'external', label: 'นายภายนอก' },
    ],
  }], 'teacher1');
  const mine = await ok('getProfessionalDevelopmentActivity', [created.id], 'teacher1');
  assert.equal(mine.participants.length, 3);
  assert.match(await denied('getProfessionalDevelopmentActivity', [created.id], 'teacher2'), /ไม่พบกิจกรรม/);
  assert.match(await denied('getProfessionalDevelopmentActivities', [], 'student'), /เฉพาะบุคลากร/);
  // Admin/Executive ใช้พอร์ตของตัวเองได้ แต่ไม่เห็นของครูคนอื่น
  assert.match(await denied('getProfessionalDevelopmentActivity', [created.id], 'admin'), /ไม่พบกิจกรรม/);
  assert.match(await denied('getProfessionalDevelopmentActivity', [created.id], 'executive'), /ไม่พบกิจกรรม/);
  assert.ok(!(await ok('getProfessionalDevelopmentActivities', [], 'admin')).some(x => x.id === created.id));
  const adminOwn = await ok('saveProfessionalDevelopmentActivity', [{ title: 'ผอ. ไปประชุม', type: 'ประชุม', startsAt: '2026-09-15T09:00' }], 'executive');
  assert.ok((await ok('getProfessionalDevelopmentActivities', [], 'executive')).some(x => x.id === adminOwn.id));
  assert.ok(!(await ok('getProfessionalDevelopmentActivities', [], 'teacher1')).some(x => x.id === adminOwn.id));
});

test('ถังขยะและ ICS อยู่ในขอบเขตเจ้าของ', async () => {
  const created = await ok('saveProfessionalDevelopmentActivity', [{ title: 'อบรมทดสอบ ICS', type: 'สัมมนา', startsAt: '2026-09-14T09:00:00+07:00' }], 'teacher1');
  const exported = await ok('getProfessionalDevelopmentExport', [created.id], 'teacher1');
  assert.match(exported.ics, /BEGIN:VCALENDAR/);
  await ok('deleteProfessionalDevelopmentActivity', [created.id], 'teacher1');
  assert.ok((await ok('getDeletedProfessionalDevelopmentActivities', [], 'teacher1')).some(x => x.id === created.id));
  await ok('restoreProfessionalDevelopmentActivity', [created.id], 'teacher1');
});

test('datetime-local ที่ไม่มี timezone ถูกตีความเป็นเวลาไทยเสมอ', async () => {
  const created = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบเวลาไทย', type: 'อบรม', startsAt: '2026-09-14T09:00',
  }], 'teacher1');
  const activity = await ok('getProfessionalDevelopmentActivity', [created.id], 'teacher1');
  assert.equal(new Date(activity.startsAt).toISOString(), '2026-09-14T02:00:00.000Z');
});

test('คำนวณจำนวนชั่วโมงจากช่วงเวลาเมื่อเว้นว่าง และเก็บค่าที่ครูกรอกเองเพื่อหักเวลาพัก', async () => {
  const created = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบคำนวณชั่วโมง', type: 'อบรม', startsAt: '2026-09-14T09:00',
    endsAt: '2026-09-14T09:35:00Z', hours: '',
  }], 'teacher1');
  const calculated = await ok('getProfessionalDevelopmentActivity', [created.id], 'teacher1');
  assert.equal(calculated.hours, 7.58);

  await ok('saveProfessionalDevelopmentActivity', [{
    id: created.id, title: calculated.title, type: calculated.type,
    startsAt: calculated.startsAt, endsAt: calculated.endsAt, hours: 6.5,
  }], 'teacher1');
  const overridden = await ok('getProfessionalDevelopmentActivity', [created.id], 'teacher1');
  assert.equal(overridden.hours, 6.5);
});

test('แก้กิจกรรมและผู้ร่วมเป็น atomic เมื่อผู้ร่วมไม่ถูกต้อง', async () => {
  const created = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบ atomic', type: 'อบรม', startsAt: '2026-09-14T09:00',
    participants: [{ kind: 'external', label: 'ผู้ร่วมเดิม' }],
  }], 'teacher1');
  await denied('saveProfessionalDevelopmentActivity', [{
    id: created.id, title: 'ชื่อที่ห้ามติด', type: 'อบรม', startsAt: '2026-09-14T10:00',
    participants: [{ kind: 'student', referenceId: 'student-does-not-exist' }],
  }], 'teacher1');
  const unchanged = await ok('getProfessionalDevelopmentActivity', [created.id], 'teacher1');
  assert.equal(unchanged.title, 'อบรมทดสอบ atomic');
  assert.deepEqual(unchanged.participants.map(p => p.label), ['ผู้ร่วมเดิม']);
});

test('รายการกิจกรรมมียอดผู้ร่วม/ไฟล์ และ selector ได้ห้องนักเรียนที่ใช้งานอยู่', async () => {
  const created = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบตัวนับ', type: 'สัมมนา', startsAt: '2026-09-14T09:00',
    participants: [{ kind: 'student', referenceId: '01901' }],
  }], 'teacher1');
  const card = (await ok('getProfessionalDevelopmentActivities', [], 'teacher1')).find(x => x.id === created.id);
  assert.equal(card.participantCount, 1);
  assert.equal(card.attachmentCount, 0);
  const people = await ok('getProfessionalDevelopmentPeople', [[]], 'teacher1');
  assert.ok(people.classes.includes('ม.6/1'));
  assert.ok(people.classes.includes('ม.2/1'));
});

test('เตือนหลังกิจกรรมเฉพาะรายการที่ยังต้องติดตาม', async () => {
  const make = (title, status, details) => ok('saveProfessionalDevelopmentActivity', [{
    title, type: 'อบรม', startsAt: '2020-01-01T23:30', status, details,
  }], 'teacher1');
  const draft = await make('อบรมทดสอบเตือนร่าง', 'ร่าง', '');
  const incomplete = await make('อบรมทดสอบเตือนขาดผล', 'เสร็จสิ้น', '');
  const complete = await make('อบรมทดสอบเตือนครบ', 'เสร็จสิ้น', 'สรุปผลแล้ว');
  const cancelled = await make('อบรมทดสอบเตือนยกเลิก', 'ยกเลิก', '');
  const ids = new Set((await ok('getProfessionalDevelopmentNotifications', [], 'teacher1')).map(n => n.activityId));
  assert.equal(ids.has(draft.id), true);
  assert.equal(ids.has(incomplete.id), true);
  assert.equal(ids.has(complete.id), false);
  assert.equal(ids.has(cancelled.id), false);
});

test('ล้างถังขยะเก็บแถว DB ไว้ลองใหม่ถ้าลบ storage ล้ม และห้ามกู้คืนเกิน 30 วัน', async t => {
  const created = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบ purge', type: 'อบรม', startsAt: '2020-01-01T09:00',
  }], 'teacher1');
  await query("UPDATE professional_development_activities SET deleted_at=NOW()-INTERVAL '31 days' WHERE id=$1", [created.id]);
  await query(`INSERT INTO professional_development_attachments(activity_id,file_key,file_name,file_size)
    VALUES($1,$2,'proof.pdf',10)`, [created.id, 'a'.repeat(32) + '.pdf']);
  t.mock.method(storage, 'remove', async () => { throw new Error('ที่เก็บไฟล์ล้ม'); });
  await ok('getDeletedProfessionalDevelopmentActivities', [], 'teacher1');
  assert.equal((await query('SELECT count(*)::int n FROM professional_development_activities WHERE id=$1', [created.id])).rows[0].n, 1);
  assert.match(await denied('restoreProfessionalDevelopmentActivity', [created.id], 'teacher1'), /30 วัน/);
});

test('ปฏิทิน: เจ้าของเห็นของตัวเอง แอดมิน/ผอ. เห็นทุกคน ครูคนอื่นไม่เห็น และเวลาเป็นเวลาไทย', async () => {
  const oneDay = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบปฏิทิน', type: 'อบรม', startsAt: '2026-12-22T13:00', endsAt: '2026-12-22T16:00', location: 'หอประชุม',
  }], 'teacher1');
  const cancelled = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบปฏิทินยกเลิก', type: 'อบรม', startsAt: '2026-12-23T09:00', status: 'ยกเลิก',
  }], 'teacher1');
  const trashed = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบปฏิทินถังขยะ', type: 'อบรม', startsAt: '2026-12-24T09:00',
  }], 'teacher1');
  await ok('deleteProfessionalDevelopmentActivity', [trashed.id], 'teacher1');

  const mine = await ok('getProfessionalDevelopmentCalendar', [], 'teacher1');
  const ev = mine.find(x => x.id === oneDay.id);
  assert.ok(ev, 'เจ้าของต้องเห็นกิจกรรมของตัวเอง');
  assert.equal(ev.start, '2026-12-22T13:00');
  assert.equal(ev.end, '2026-12-22T16:00');
  assert.equal(ev.mine, true);
  assert.equal(ev.location, 'หอประชุม');
  assert.ok(!mine.some(x => x.id === cancelled.id), 'กิจกรรมที่ยกเลิกไม่ขึ้นปฏิทิน');
  assert.ok(!mine.some(x => x.id === trashed.id), 'กิจกรรมในถังขยะไม่ขึ้นปฏิทิน');
  // ส่งแค่ข้อมูลที่ปฏิทินใช้ ไม่มีรายละเอียด/ผู้ร่วม/ไฟล์
  assert.deepEqual(Object.keys(ev).sort(), ['end', 'id', 'location', 'mine', 'ownerName', 'start', 'status', 'title', 'type']);

  assert.ok(!(await ok('getProfessionalDevelopmentCalendar', [], 'teacher2')).some(x => x.id === oneDay.id), 'ครูคนอื่นไม่เห็น');
  for (const who of ['admin', 'executive']) {
    const seen = (await ok('getProfessionalDevelopmentCalendar', [], who)).find(x => x.id === oneDay.id);
    assert.ok(seen, `${who} ต้องเห็นกิจกรรมของครูในปฏิทิน`);
    assert.equal(seen.mine, false);
    assert.ok(seen.ownerName, 'ต้องมีชื่อเจ้าของให้แอดมิน/ผอ. รู้ว่าเป็นของใคร');
  }
  // แอดมินเห็นในปฏิทินได้ แต่ยังเปิดรายละเอียดพอร์ตของครูไม่ได้
  assert.match(await denied('getProfessionalDevelopmentActivity', [oneDay.id], 'admin'), /ไม่พบกิจกรรม/);
  assert.match(await denied('getProfessionalDevelopmentCalendar', [], 'student'), /เฉพาะบุคลากร/);
});

test('ข้อความ / ลิงก์ที่ได้รับ (เช่นจาก LINE) บันทึกกับกิจกรรมและอ่านคืนได้ · สแกนข้อความเฉพาะบุคลากร', async () => {
  const note = 'แจ้งครูเข้าอบรม 15 ธ.ค. 2569 ณ สพม.\nรายละเอียด https://example.com/order.pdf';
  const created = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบข้อความไลน์', type: 'อบรม', startsAt: '2026-12-15T09:00', status: 'ร่าง', sourceNote: note,
  }], 'teacher1');
  let got = await ok('getProfessionalDevelopmentActivity', [created.id], 'teacher1');
  assert.equal(got.sourceNote, note);
  await ok('saveProfessionalDevelopmentActivity', [{ id: created.id, title: 'อบรมทดสอบข้อความไลน์', type: 'อบรม', startsAt: '2026-12-15T09:00', status: 'ร่าง', sourceNote: '' }], 'teacher1');
  got = await ok('getProfessionalDevelopmentActivity', [created.id], 'teacher1');
  assert.equal(got.sourceNote, '');
  const prevKey = process.env.OPENAI_API_KEY;
  try {
    process.env.OPENAI_API_KEY = 'sk-test';
    assert.equal((await ok('getProfessionalDevelopmentOptions', [], 'teacher1')).textScanEnabled, true);
    delete process.env.OPENAI_API_KEY;
    assert.equal((await ok('getProfessionalDevelopmentOptions', [], 'teacher1')).textScanEnabled, false);
  } finally {
    if (prevKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevKey;
  }
  await denied('scanProfessionalDevelopmentText', [note], 'student');
});

test('ลิงก์หลักฐาน: บันทึก อ่านคืน คงค่าเดิมเมื่อไม่ส่ง และล้างได้ แม้ยังไม่เปิดอัปโหลดไฟล์', async t => {
  t.mock.method(storage, 'isConfigured', () => false);
  assert.equal((await ok('getProfessionalDevelopmentOptions', [], 'teacher1')).maxLinksPerActivity, 20);
  const base = { title: 'อบรมทดสอบลิงก์หลักฐาน', type: 'อบรม', startsAt: '2026-12-15T09:00', status: 'ร่าง' };
  const created = await ok('saveProfessionalDevelopmentActivity', [{ ...base, evidenceLinks: [
    { url: ' https://example.com/cert?id=1 ', label: ' เกียรติบัตร ' },
    { url: 'drive.google.com/file/d/abc', label: '' },
    { url: 'https://example.com/cert?id=1', label: 'ซ้ำ' },
  ] }], 'teacher1');
  const want = [
    { url: 'https://example.com/cert?id=1', label: 'เกียรติบัตร' },
    { url: 'https://drive.google.com/file/d/abc', label: '' },
  ];
  const read = async () => (await ok('getProfessionalDevelopmentActivity', [created.id], 'teacher1')).evidenceLinks;
  assert.deepEqual(await read(), want);
  const listed = (await ok('getProfessionalDevelopmentActivities', [], 'teacher1')).find(a => a.id === created.id);
  assert.deepEqual(listed.evidenceLinks, want);
  const exported = await ok('getProfessionalDevelopmentExport', [created.id], 'teacher1');
  assert.deepEqual(exported.activity.evidenceLinks, want);
  assert.match(exported.ics, /drive\.google\.com\/file\/d\/abc/);

  // หน้าเว็บรุ่นเก่าที่เปิดค้างไว้ไม่ส่ง field นี้ — ต้องไม่ล้างลิงก์
  await ok('saveProfessionalDevelopmentActivity', [{ ...base, id: created.id }], 'teacher1');
  assert.deepEqual(await read(), want);
  await ok('saveProfessionalDevelopmentActivity', [{ ...base, id: created.id, evidenceLinks: [] }], 'teacher1');
  assert.deepEqual(await read(), []);
  const plain = await ok('saveProfessionalDevelopmentActivity', [base], 'teacher1');
  assert.deepEqual((await ok('getProfessionalDevelopmentActivity', [plain.id], 'teacher1')).evidenceLinks, []);
});

test('ลิงก์หลักฐานที่ไม่ปลอดภัยหรือเกินจำนวนถูกปฏิเสธ โดยไม่เขียนอะไรลงฐานข้อมูล', async () => {
  const title = 'อบรมทดสอบลิงก์ต้องไม่ถูกบันทึก';
  const save = evidenceLinks => denied('saveProfessionalDevelopmentActivity', [{ title, type: 'อบรม', startsAt: '2026-12-15T09:00', evidenceLinks }], 'teacher1');
  for (const url of ['javascript:alert(1)', 'data:text/html,<script>1</script>', 'ftp://example.com/a', 'ไม่ใช่ลิงก์', 'https://a b.com/x']) {
    assert.match(await save([{ url }]), /ลิงก์หลักฐานไม่ถูกต้อง/, url);
  }
  assert.match(await save([{ url: 'https://user:pass@example.com/' }]), /รหัสผ่าน/);
  assert.match(await save([{ url: '  ' }]), /กรุณาวางลิงก์/);
  assert.match(await save('https://example.com'), /รูปแบบ/);
  assert.match(await save([{ url: 'https://example.com/' + 'a'.repeat(2000) }]), /ยาวเกิน/);
  assert.match(await save(Array.from({ length: 21 }, (_, i) => ({ url: `https://example.com/${i}` }))), /ไม่เกิน 20 ลิงก์/);
  const { rows } = await query('SELECT count(*)::int n FROM professional_development_activities WHERE title=$1', [title]);
  assert.equal(rows[0].n, 0);
});

test('ประเภท "กิจกรรม" บันทึกได้ และรายการประเภทในหน้าเว็บตรงกับที่ฐานข้อมูลรับ', async () => {
  const created = await ok('saveProfessionalDevelopmentActivity', [{
    title: 'อบรมทดสอบประเภทกิจกรรม', type: 'กิจกรรม', startsAt: '2026-12-25T09:00', status: 'ร่าง',
  }], 'teacher1');
  assert.equal((await ok('getProfessionalDevelopmentActivity', [created.id], 'teacher1')).type, 'กิจกรรม');
  await denied('saveProfessionalDevelopmentActivity', [{ title: 'อบรมทดสอบประเภทผิด', type: 'ไม่มีประเภทนี้', startsAt: '2026-12-25T09:00' }], 'teacher1');

  const { rows } = await query(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
    WHERE conname='professional_development_activities_activity_type_check'`);
  const allowed = [...rows[0].def.matchAll(/'([^']+)'/g)].map(m => m[1]);
  const html = require('fs').readFileSync(require('path').join(__dirname, '../src/Page_Professional_Development.html'), 'utf8');
  for (const id of ['pdType', 'pdTypeFilter']) {
    const select = new RegExp(`<select id="${id}"[^>]*>(.*?)</select>`, 's').exec(html)[1];
    const options = [...select.matchAll(/<option(?: value="[^"]*")?>([^<]+)</g)].map(m => m[1]).filter(x => x !== 'ทุกประเภท');
    assert.deepEqual(options, allowed, id);
  }
});
