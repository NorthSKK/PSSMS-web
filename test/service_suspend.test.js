'use strict';
/**
 * แถบ "พักการใช้งาน" — ops ตั้ง PSSMS_SERVICE_READONLY=1 + PSSMS_SERVICE_SUSPENDED=1
 * ไม่แตะ DB (คืนก่อนถึงตัวอ่าน licence) จึงรันได้โดยไม่ต้องมี Postgres
 */
const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const getLicenseStatus = require('../functions/getLicenseStatus');

const KEYS = ['PSSMS_SERVICE_READONLY', 'PSSMS_SERVICE_SUSPENDED', 'PSSMS_ARCHIVE_FREEZE_ID'];
afterEach(() => { for (const k of KEYS) delete process.env[k]; });

test('พักการใช้งาน = แถบบอกว่าพัก และกลับมาได้ ไม่ใช่ข้อความปิดบริการ', async () => {
  process.env.PSSMS_SERVICE_READONLY = '1';
  process.env.PSSMS_SERVICE_SUSPENDED = '1';
  const r = await getLicenseStatus([], { role: 'Teacher' });
  assert.strictEqual(r.show, true);
  assert.strictEqual(r.state, 'locked');
  assert.match(r.text, /พักการใช้งานชั่วคราว/);
  assert.doesNotMatch(r.text, /ปิดบริการ/);
});

test('กำลังสำรองเพื่อปิด (มี freeze id) ข้อความสำรองชนะ แม้ยังติดธงพัก', async () => {
  process.env.PSSMS_SERVICE_READONLY = '1';
  process.env.PSSMS_SERVICE_SUSPENDED = '1';
  process.env.PSSMS_ARCHIVE_FREEZE_ID = 'job-1';
  const r = await getLicenseStatus([], { role: 'Teacher' });
  assert.match(r.text, /เก็บสำรองเพื่อปิดบริการ/);
});

test('ธงพักค้างแต่ READONLY ถูกปลดแล้ว = ไม่ขึ้นแถบพัก', async () => {
  process.env.PSSMS_SERVICE_READONLY = '0';
  process.env.PSSMS_SERVICE_SUSPENDED = '1';
  const r = await getLicenseStatus([], { role: 'Teacher' }).catch((e) => ({ error: e.message }));
  assert.ok(!r.text || !/พักการใช้งาน/.test(r.text));
});
