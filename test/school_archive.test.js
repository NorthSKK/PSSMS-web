'use strict';
// เครื่องสำรอง/กู้คืนโรงเรียน (tools/school-archive) — ตัวที่ระบบหลังบ้านสั่งรันตอน
// "ยุติให้บริการ" ก่อนลบ Railway · พังเงียบ = ข้อมูลโรงเรียนหายถาวร จึงเทสครบวง:
// สำรองจาก Postgres จริง → เข้ารหัสขึ้นที่เก็บ → ทดลองกู้คืน → กู้คืนลงฐานใหม่
//
// ใช้ Postgres ชั่วคราวของเทสเอง (initdb) ไม่แตะ DB dev · ที่เก็บ R2 กับเว็บโรงเรียน
// เป็นของปลอมในหน่วยความจำ · initdb รันด้วย root ไม่ได้ และต้องมีใน PATH
// (CI เติม /usr/lib/postgresql/<ver>/bin ให้) ไม่มี = ข้ามเฉพาะเทสที่ต้องใช้ฐานจริง
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { Client } = require('pg');

const runnerPath = path.join(__dirname, '..', 'tools', 'school-archive');
const { run, settings, stripUnsupportedSettings } = require(path.join(runnerPath, 'runner.cjs'));
const format = require(path.join(runnerPath, 'format.cjs'));

const SLUG = 'testschool';
const PORT = 15532; // isolatedDatabase() ของ runner จอง 15432 ไว้แล้ว

function hasPostgres() {
  if (process.getuid && process.getuid() === 0) return 'initdb รันด้วย root ไม่ได้';
  try { execFileSync('initdb', ['--version'], { stdio: 'ignore' }); return ''; }
  catch { return 'ไม่พบ initdb ใน PATH'; }
}
const skipDb = hasPostgres();

/** ที่เก็บแบบ R2 ปลอม — อินเทอร์เฟซเดียวกับ store.cjs */
function memoryStore(initial = {}) {
  const objects = new Map(Object.entries(initial).map(([k, v]) => [k, Buffer.from(v)]));
  const etag = buf => '"' + crypto.createHash('md5').update(buf).digest('hex') + '"';
  return {
    objects,
    async list() {
      return [...objects.entries()].map(([key, buf]) => ({ key, size: buf.length, etag: etag(buf) }))
        .sort((a, b) => a.key.localeCompare(b.key));
    },
    async get(key, file, headers = {}) {
      const buf = objects.get(key);
      if (!buf) throw new Error('R2 request failed (404)');
      if (headers['If-Match'] && headers['If-Match'] !== etag(buf)) throw new Error('R2 request failed (412)');
      await fs.writeFile(file, buf, { mode: 0o600 });
    },
    async json(key) {
      const buf = objects.get(key);
      if (!buf) throw new Error('R2 request failed (404)');
      return JSON.parse(buf.toString('utf8'));
    },
    async putJson(key, value) {
      if (objects.has(key)) throw new Error('R2 request failed (412)');
      objects.set(key, Buffer.from(JSON.stringify(value)));
    },
    // R2 จริงตั้ง If-None-Match: * ทุก PUT (store.cjs) — ของปลอมต้องเขียนทับไม่ได้เหมือนกัน
    async put(key, file) {
      if (objects.has(key)) throw new Error('R2 request failed (412)');
      objects.set(key, await fs.readFile(file));
    },
    async putSingle(key, file) {
      if (objects.has(key)) throw new Error('R2 request failed (412)');
      objects.set(key, await fs.readFile(file));
    },
  };
}

/** fetch ปลอม: สถานะเว็บโรงเรียน + ปลายทางรับรายงานของหลังบ้าน */
function fakeNet(state) {
  const reports = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (u === `https://${SLUG}.pssms.app/api/service-status`) {
      return new Response(JSON.stringify(state()), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (/^https:\/\/pssms\.app\/api\/service-jobs\/[^/]+\/report$/.test(u)) {
      reports.push({ url: u, auth: init.headers?.Authorization, body: JSON.parse(init.body) });
      return new Response('{"ok":true}', { status: 200 });
    }
    throw new Error('unexpected fetch ' + u);
  };
  return { fetchImpl, reports };
}

function baseEnv(jobId, extra = {}) {
  return {
    ARCHIVE_MODE: 'backup',
    ARCHIVE_SLUG: SLUG,
    ARCHIVE_JOB_ID: jobId,
    ARCHIVE_PREFIX: jobId,
    ARCHIVE_KEY_BASE64: KEY,
    ARCHIVE_CALLBACK_URL: `https://pssms.app/api/service-jobs/${jobId}/report`,
    ARCHIVE_JOB_TOKEN: 'a'.repeat(64),
    ARCHIVE_BUCKET: 'pssms-archive-' + SLUG,
    ARCHIVE_SCHOOL_URL: `https://${SLUG}.pssms.app`,
    SOURCE_S3_BUCKET: 'pssms-' + SLUG,
    SNAPSHOT_MEDIA_QUOTA_GB: '5',
    PATH: process.env.PATH,
    ...extra,
  };
}
const KEY = crypto.randomBytes(32).toString('base64');

describe('format: เข้ารหัสไฟล์และลายเซ็นรายการสำรอง', () => {
  let dir;
  before(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'archive-format-')); });
  after(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  test('เข้ารหัสแล้วถอดกลับได้ตรงไบต์ และไม่มีข้อความเดิมหลุดในไฟล์ที่เข้ารหัส', async () => {
    const key = format.archiveKey(KEY);
    const src = path.join(dir, 'plain'), enc = path.join(dir, 'enc'), out = path.join(dir, 'out');
    await fs.writeFile(src, 'ด.ช.ทดสอบ รหัส 01903');
    const entry = await format.encryptFile(src, enc, key, SLUG, 'p/x.enc');
    const cipher = await fs.readFile(enc);
    assert.ok(!cipher.includes(Buffer.from('01903')));
    await format.decryptFile(enc, out, key, SLUG, 'p/x.enc', entry);
    assert.equal(await fs.readFile(out, 'utf8'), 'ด.ช.ทดสอบ รหัส 01903');
  });

  test('ไฟล์ว่างก็เข้ารหัส/ถอดได้', async () => {
    const key = format.archiveKey(KEY);
    const src = path.join(dir, 'empty'), enc = path.join(dir, 'empty.enc'), out = path.join(dir, 'empty.out');
    await fs.writeFile(src, '');
    const entry = await format.encryptFile(src, enc, key, SLUG, 'p/e.enc');
    await format.decryptFile(enc, out, key, SLUG, 'p/e.enc', entry);
    assert.equal((await fs.readFile(out)).length, 0);
  });

  test('ไฟล์ถูกแก้ · ย้ายไปตำแหน่งอื่น · ใช้กับโรงเรียนอื่น = ถอดไม่ผ่าน', async () => {
    const key = format.archiveKey(KEY);
    const src = path.join(dir, 'p2'), enc = path.join(dir, 'p2.enc'), out = path.join(dir, 'p2.out');
    await fs.writeFile(src, 'คะแนน 80');
    const entry = await format.encryptFile(src, enc, key, SLUG, 'p/a.enc');
    await assert.rejects(format.decryptFile(enc, out, key, SLUG, 'p/b.enc', entry));
    await assert.rejects(format.decryptFile(enc, out, key, 'other', 'p/a.enc', entry));
    const buf = await fs.readFile(enc); buf[25] ^= 1; await fs.writeFile(enc, buf);
    await assert.rejects(format.decryptFile(enc, out, key, SLUG, 'p/a.enc', entry));
    await assert.rejects(fs.stat(out)); // ถอดไม่ผ่านต้องไม่ทิ้งไฟล์ครึ่ง ๆ ไว้
  });

  test('กุญแจต้องเป็น base64 32 ไบต์พอดี', () => {
    assert.throws(() => format.archiveKey(''), /Invalid archive encryption key/);
    assert.throws(() => format.archiveKey(crypto.randomBytes(16).toString('base64')), /Invalid/);
  });

  test('รายการสำรอง: ลายเซ็นผิด ตัวตนผิด ขนาดรวมไม่ตรง = ปฏิเสธ', () => {
    const key = format.archiveKey(KEY);
    const item = (k, n) => ({ key: `job-0000000000000001/${k}`, sha256: 'a'.repeat(64), bytes: n });
    const payload = { version: 1, slug: SLUG, job_id: 'job-0000000000000001', prefix: 'job-0000000000000001',
      freeze_id: 'job-0000000000000001', restore_verified: true, database: item('db', 10), config: item('cfg', 2),
      files: [item('files/0', 3)], files_count: 1, total_bytes: 15 };
    const signed = format.signManifest(payload, key);
    assert.equal(format.verifyManifest(signed, key, SLUG, payload.prefix).total_bytes, 15);
    assert.throws(() => format.verifyManifest({ ...signed, total_bytes: 16 }, key, SLUG, payload.prefix), /authentication/);
    assert.throws(() => format.verifyManifest(signed, key, 'other', payload.prefix), /identity/);
    assert.throws(() => format.verifyManifest(format.signManifest({ ...payload, total_bytes: 99 }, key), key, SLUG, payload.prefix), /size/);
    assert.throws(() => format.verifyManifest(format.signManifest({ ...payload, files: [item('../x', 1)], total_bytes: 13 }, key), key, SLUG, payload.prefix), /item/);
    assert.throws(() => format.verifyManifest(signed, format.archiveKey(crypto.randomBytes(32).toString('base64')), SLUG, payload.prefix), /authentication/);
  });
});

describe('กู้คืนลง PostgreSQL ที่เก่ากว่าเครื่องสำรอง', () => {
  // เครื่องสำรองใช้ client รุ่น 18 ซึ่งใส่ SET transaction_timeout ลงในชุดคำสั่งกู้คืน
  // แต่ Postgres ของ Railway เป็นรุ่น 16 ที่ไม่รู้จักค่านี้ เคยทำให้กู้คืนโรงเรียนทดสอบล้มทั้งชุด
  const sql = 'SET statement_timeout = 0;\nSET transaction_timeout = 0;\nSET lock_timeout = 0;\nCREATE TABLE t (a int);\n';

  test('ปลายทางรุ่น 16 ตัดเฉพาะ transaction_timeout ทิ้ง', () => {
    const out = stripUnsupportedSettings(sql, 160016);
    assert.doesNotMatch(out, /transaction_timeout/);
    assert.match(out, /SET statement_timeout = 0;/);
    assert.match(out, /SET lock_timeout = 0;/);
    assert.match(out, /CREATE TABLE t \(a int\);/);
  });

  test('ปลายทางรุ่น 17 ขึ้นไปไม่แตะอะไรเลย', () => {
    assert.equal(stripUnsupportedSettings(sql, 170000), sql);
    assert.equal(stripUnsupportedSettings(sql, 180001), sql);
  });

  test('ตัดเฉพาะส่วนหัวก่อนวัตถุแรก ข้อมูลในตารางที่บังเอิญตรงกันไม่โดนตัด', () => {
    const data = "SET transaction_timeout = 0;\nCOPY t (a) FROM stdin;\nSET transaction_timeout = 0;\n\\.\n";
    assert.equal(stripUnsupportedSettings(data, 160016),
      "\nCOPY t (a) FROM stdin;\nSET transaction_timeout = 0;\n\\.\n");
  });
});

describe('settings: ค่าที่หลังบ้านส่งมาต้องอยู่ในรูปที่คาด', () => {
  const id = crypto.randomUUID();
  test('ค่าครบถูกต้องผ่าน', () => { assert.equal(settings(baseEnv(id)).slug, SLUG); });
  test('ปลายทางรายงานต้องเป็น pssms.app และ path ของงานนี้เท่านั้น', () => {
    assert.throws(() => settings(baseEnv(id, { ARCHIVE_CALLBACK_URL: `https://evil.example/api/service-jobs/${id}/report` })), /callback/);
    assert.throws(() => settings(baseEnv(id, { ARCHIVE_CALLBACK_URL: `https://pssms.app/api/service-jobs/${crypto.randomUUID()}/report` })), /callback/);
    assert.throws(() => settings(baseEnv(id, { ARCHIVE_CALLBACK_URL: `http://pssms.app/api/service-jobs/${id}/report` })), /callback/);
  });
  test('ตั้ง ARCHIVE_CALLBACK_ORIGIN แล้วใช้ origin นั้นแทน pssms.app ได้', () => {
    const env = baseEnv(id, { ARCHIVE_CALLBACK_ORIGIN: 'https://preview.example.dev',
      ARCHIVE_CALLBACK_URL: `https://preview.example.dev/api/service-jobs/${id}/report` });
    assert.equal(settings(env).callback, env.ARCHIVE_CALLBACK_URL);
  });
  test('ชื่อย่อ โหมด token ที่ผิดรูปถูกปฏิเสธ', () => {
    assert.throws(() => settings(baseEnv(id, { ARCHIVE_SLUG: 'Bad Slug' })), /slug/);
    assert.throws(() => settings(baseEnv(id, { ARCHIVE_MODE: 'delete' })), /mode/);
    assert.throws(() => settings(baseEnv(id, { ARCHIVE_JOB_TOKEN: 'short' })), /token/);
    assert.throws(() => settings(baseEnv(id, { ARCHIVE_PREFIX: '../x' })), /job/);
  });
});

describe('สำรอง → ทดลองกู้คืน → กู้คืนลงฐานใหม่ (Postgres จริง)', { skip: skipDb || false }, () => {
  let work, admin;
  const url = db => `postgresql://archive@127.0.0.1:${PORT}/${db}`;
  const sql = async (db, text, params) => {
    const c = new Client({ connectionString: url(db) }); await c.connect();
    try { return (await c.query(text, params)).rows; } finally { await c.end(); }
  };

  before(async () => {
    work = await fs.mkdtemp(path.join(os.tmpdir(), 'archive-pg-'));
    execFileSync('initdb', ['-D', path.join(work, 'data'), '-U', 'archive', '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(work, 'data'), '-l', path.join(work, 'log'), '-o', `-h 127.0.0.1 -p ${PORT} -k ${work}`, '-w', 'start'], { stdio: 'ignore' });
    admin = 'postgres';
    for (const db of ['school', 'restored', 'notempty']) await sql(admin, `CREATE DATABASE ${db}`);
    await sql('school', `CREATE TABLE users (username text PRIMARY KEY, full_name text, department text)`);
    await sql('school', `CREATE TABLE score_database (student_id text, subject_code text, score text)`);
    await sql('school', `INSERT INTO users VALUES ('01903','ด.ช.ทดสอบ หนึ่ง','ม.1/1'),('01904','ด.ญ.ทดสอบ สอง','ม.1/1'),('admin','ผู้ดูแล','')`);
    await sql('school', `INSERT INTO score_database VALUES ('01903','ว21101','18'),('01904','ว21101','มส')`);
    await sql('notempty', `CREATE TABLE leftover (x int)`);
  });
  after(async () => {
    if (work) {
      try { execFileSync('pg_ctl', ['-D', path.join(work, 'data'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch {}
      await fs.rm(work, { recursive: true, force: true });
    }
  });

  const media = () => memoryStore({ 'media/ใบงาน บทที่ 1.pdf': '%PDF-1.4 ใบงาน', 'media/blank.png': '' });
  let archive, backupJob, manifest;

  test('โรงเรียนยังไม่ยืนยันการหยุดเขียนของงานนี้ = ไม่แตะฐานข้อมูลเลย', async () => {
    const jobId = crypto.randomUUID();
    const net = fakeNet(() => ({ readonly: true, freezeId: 'another-job', version: 'abc' }));
    await assert.rejects(run(baseEnv(jobId, { DATABASE_URL: url('school') }),
      { fetch: net.fetchImpl, archive: memoryStore(), source: media() }), /School has not confirmed/);
    assert.equal(net.reports.at(-1).body.status, 'failed');
    const [{ ro }] = await sql('school', `SELECT current_setting('default_transaction_read_only') AS ro`);
    assert.equal(ro, 'off');
  });

  test('สำรองสำเร็จ: รายงานตามลำดับ จบด้วย verified พร้อมตัวเลขที่หลังบ้านต้องใช้', async () => {
    backupJob = crypto.randomUUID();
    archive = memoryStore();
    const net = fakeNet(() => ({ readonly: true, freezeId: backupJob, version: 'commit123' }));
    manifest = await run(baseEnv(backupJob, { DATABASE_URL: url('school') }),
      { fetch: net.fetchImpl, archive, source: media() });

    const bodies = net.reports.map(r => r.body);
    assert.deepEqual(bodies.map(b => b.sequence), bodies.map((_, i) => i + 1));
    assert.ok(net.reports.every(r => r.auth === 'Bearer ' + 'a'.repeat(64)));
    const last = bodies.at(-1);
    assert.equal(last.status, 'verified');
    assert.equal(last.manifest_key, backupJob + '/manifest.json');
    assert.equal(last.files_count, 2);
    assert.equal(last.db_sha256, manifest.database.sha256);
    assert.equal(last.bytes, manifest.total_bytes);
    assert.ok(last.bytes > 0);
    assert.equal(manifest.restore_verified, true);
    assert.equal(manifest.app_version, 'commit123');
    for (const step of ['freeze', 'database', 'files', 'verify', 'restore-test'])
      assert.ok(bodies.some(b => b.step === step), 'ขาดขั้น ' + step);
  });

  test('ทุกไฟล์ในที่เก็บสำรองอยู่ใต้ prefix ของงาน และไม่มีข้อมูลนักเรียนเป็นข้อความเปล่า', () => {
    for (const [key, buf] of archive.objects) {
      assert.ok(key.startsWith(backupJob + '/'), key);
      if (key.endsWith('.enc')) {
        assert.ok(!buf.includes(Buffer.from('01903')), key);
        assert.ok(!buf.includes(Buffer.from('ทดสอบ')), key);
      }
    }
  });

  test('ระหว่างสำรอง ฐานข้อมูลต้นทางถูกตั้งอ่านอย่างเดียว (ค้างไว้จนกว่าจะเปิดโรงเรียน)', async () => {
    const [{ ro }] = await sql('school', `SELECT current_setting('default_transaction_read_only') AS ro`);
    assert.equal(ro, 'on');
    await assert.rejects(sql('school', `INSERT INTO users VALUES ('x','x','x')`), /read-only/);
  });

  // เจอจริงกับโรงเรียนทดสอบ zztest1205 (6 ธ.ค. 2569): Railway เปิดเครื่องสำรองของงานเดียวกัน
  // ซ้อนกัน 2 ตัว ตัวที่สองเขียน database.dump.enc ทับ 8 วินาทีหลังตัวแรกเซ็นรายการสำรองแล้ว
  // ชุดสำรองจึงไม่ตรง checksum ตอนกู้คืน — ทั้งที่ Railway ถูกลบไปแล้ว
  test('เครื่องสำรองของงานเดียวกันรันซ้อน 2 ตัว: ตัวเดียวทำงาน อีกตัวออกเงียบ ๆ ชุดสำรองไม่ถูกเขียนทับ', async () => {
    const jobId = crypto.randomUUID();
    const store = memoryStore();
    const net = fakeNet(() => ({ readonly: true, freezeId: jobId, version: 'dup' }));
    const env = baseEnv(jobId, { DATABASE_URL: url('school'), ARCHIVE_ATTEMPT: 'attempt-0001' });
    const results = await Promise.all([
      run(env, { fetch: net.fetchImpl, archive: store, source: media() }),
      run(env, { fetch: net.fetchImpl, archive: store, source: media() }),
    ]);
    const dup = results.filter(r => r && r.duplicate);
    const made = results.filter(r => r && !r.duplicate);
    assert.equal(dup.length, 1, 'ต้องมีตัวที่ถอยออกหนึ่งตัว');
    assert.equal(made.length, 1);
    const bodies = net.reports.map(r => r.body);
    assert.ok(!bodies.some(b => b.status === 'failed'), 'ตัวที่ถอยต้องไม่รายงาน failed');
    assert.deepEqual(bodies.map(b => b.sequence), bodies.map((_, i) => i + 1));
    assert.equal(bodies.at(-1).status, 'verified');
    // ชุดที่เก็บอยู่ต้องถอดแล้วตรงกับรายการสำรองที่เซ็นไว้
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'archive-dup-'));
    try {
      const enc = path.join(dir, 'd.enc'), out = path.join(dir, 'd.dump');
      await fs.writeFile(enc, store.objects.get(made[0].database.key));
      await format.decryptFile(enc, out, format.archiveKey(KEY), SLUG, made[0].database.key, made[0].database);
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  });

  test('รอบใหม่ของงานเดิม (ARCHIVE_ATTEMPT ใหม่) ไม่ถูกล็อกของรอบก่อนกันไว้', async () => {
    const jobId = crypto.randomUUID();
    const store = memoryStore();
    const net = fakeNet(() => ({}));
    const env = attempt => baseEnv(jobId, { ARCHIVE_MODE: 'unfreeze', DATABASE_URL: url('notempty'), ARCHIVE_ATTEMPT: attempt });
    await run(env('attempt-0001'), { fetch: net.fetchImpl, archive: store });
    assert.deepEqual(await run(env('attempt-0001'), { fetch: net.fetchImpl, archive: store }), { duplicate: true });
    await run(env('attempt-0002'), { fetch: net.fetchImpl, archive: store });
    assert.equal(net.reports.filter(r => r.body.status === 'restored').length, 2);
  });

  test('ARCHIVE_ATTEMPT ผิดรูป = ปฏิเสธ', () => {
    assert.throws(() => settings(baseEnv(crypto.randomUUID(), { ARCHIVE_ATTEMPT: 'x/../y' })), /attempt/);
  });

  test('ตั้งค่าแอปที่ต้องพาไปตอนกู้คืนอยู่ในชุดสำรอง (ถอดด้วยกุญแจของงาน)', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'archive-cfg-'));
    try {
      const enc = path.join(dir, 'c.enc'), out = path.join(dir, 'c.json');
      await fs.writeFile(enc, archive.objects.get(manifest.config.key));
      await format.decryptFile(enc, out, format.archiveKey(KEY), SLUG, manifest.config.key, manifest.config);
      const cfg = JSON.parse(await fs.readFile(out, 'utf8'));
      assert.equal(cfg.environment.MEDIA_QUOTA_GB, '5');
      assert.deepEqual(cfg.table_counts.find(t => t.name === 'users'), { schema: 'public', name: 'users', count: '3' });
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  });

  test('กู้คืนลงฐานที่มีตารางอยู่แล้ว = ปฏิเสธ ไม่เขียนทับ', async () => {
    const jobId = crypto.randomUUID();
    const net = fakeNet(() => ({}));
    await assert.rejects(run(baseEnv(jobId, { ARCHIVE_MODE: 'restore', ARCHIVE_PREFIX: backupJob, DATABASE_URL: url('notempty'),
      DEST_S3_BUCKET: 'pssms-restore-x' }), { fetch: net.fetchImpl, archive, destination: memoryStore() }), /must be empty/);
    assert.equal(net.reports.at(-1).body.status, 'failed');
  });

  test('ชุดสำรองถูกแก้ระหว่างเก็บ = กู้คืนไม่ผ่าน และรายงาน failed', async () => {
    const tampered = memoryStore();
    for (const [k, v] of archive.objects) tampered.objects.set(k, Buffer.from(v));
    const buf = tampered.objects.get(manifest.database.key); buf[40] ^= 1;
    const jobId = crypto.randomUUID();
    const net = fakeNet(() => ({}));
    await assert.rejects(run(baseEnv(jobId, { ARCHIVE_MODE: 'restore', ARCHIVE_PREFIX: backupJob, DATABASE_URL: url('restored'),
      DEST_S3_BUCKET: 'pssms-restore-x' }), { fetch: net.fetchImpl, archive: tampered, destination: memoryStore() }));
    assert.equal(net.reports.at(-1).body.status, 'failed');
    const tables = await sql('restored', `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'`);
    assert.equal(tables[0].n, 0);
  });

  test('กู้คืนลงฐานใหม่: ข้อมูลและไฟล์แนบตรงกับต้นทางทุกไบต์ รหัสนักเรียนยังมี 0 นำหน้า', async () => {
    const jobId = crypto.randomUUID();
    const dest = memoryStore();
    const net = fakeNet(() => ({}));
    await run(baseEnv(jobId, { ARCHIVE_MODE: 'restore', ARCHIVE_PREFIX: backupJob, DATABASE_URL: url('restored'),
      DEST_S3_BUCKET: 'pssms-restore-x' }), { fetch: net.fetchImpl, archive, destination: dest });

    const last = net.reports.at(-1).body;
    assert.equal(last.status, 'restored');
    assert.equal(last.manifest_key, backupJob + '/manifest.json');
    assert.equal(last.db_sha256, manifest.database.sha256);
    assert.ok(net.reports.every(r => r.url.endsWith(`/service-jobs/${jobId}/report`)));

    const users = await sql('restored', `SELECT username, full_name FROM users ORDER BY username`);
    assert.deepEqual(users.map(u => u.username), ['01903', '01904', 'admin']);
    assert.equal(users[0].full_name, 'ด.ช.ทดสอบ หนึ่ง');
    const scores = await sql('restored', `SELECT score FROM score_database ORDER BY student_id`);
    assert.deepEqual(scores.map(s => s.score), ['18', 'มส']);
    // ฐานที่กู้คืนต้องเขียนได้ทันที ไม่ติดค่าอ่านอย่างเดียวของต้นทางมา
    await sql('restored', `INSERT INTO users VALUES ('new','ใหม่','ม.2/1')`);

    const src = media();
    assert.deepEqual([...dest.objects.keys()].sort(), [...src.objects.keys()].sort());
    for (const [k, v] of src.objects) assert.ok(dest.objects.get(k).equals(v), k);
  });

  test('ยกเลิกการเตรียมปิด (unfreeze): ฐานต้นทางกลับมาเขียนได้', async () => {
    const jobId = crypto.randomUUID();
    const net = fakeNet(() => ({}));
    await run(baseEnv(jobId, { ARCHIVE_MODE: 'unfreeze', DATABASE_URL: url('school') }), { fetch: net.fetchImpl, archive: memoryStore() });
    assert.deepEqual(net.reports.map(r => [r.body.status, r.body.step]), [['restored', 'unfrozen']]);
    await sql('school', `INSERT INTO users VALUES ('01905','ด.ช.ทดสอบ สาม','ม.1/1')`);
  });

  test('ไฟล์แนบของโรงเรียนเปลี่ยนระหว่างสำรอง = ไม่ออกชุดสำรอง', async () => {
    const jobId = crypto.randomUUID();
    const source = media();
    const list = source.list.bind(source);
    let calls = 0;
    source.list = async () => { if (++calls === 2) source.objects.set('media/new.pdf', Buffer.from('x')); return list(); };
    const net = fakeNet(() => ({ readonly: true, freezeId: jobId, version: 'abc' }));
    const store = memoryStore();
    await assert.rejects(run(baseEnv(jobId, { DATABASE_URL: url('school') }), { fetch: net.fetchImpl, archive: store, source }),
      /Source media changed/);
    assert.equal(net.reports.at(-1).body.status, 'failed');
    assert.ok(![...store.objects.keys()].some(k => k.endsWith('manifest.json')));
    await run(baseEnv(crypto.randomUUID(), { ARCHIVE_MODE: 'unfreeze', DATABASE_URL: url('school') }), { fetch: fakeNet(() => ({})).fetchImpl, archive: memoryStore() });
  });

  test('ที่เก็บไฟล์แนบของโรงเรียนกับที่เก็บสำรองเป็นที่เดียวกัน = ปฏิเสธ', async () => {
    const jobId = crypto.randomUUID();
    const net = fakeNet(() => ({ readonly: true, freezeId: jobId, version: 'abc' }));
    await assert.rejects(run(baseEnv(jobId, { DATABASE_URL: url('school'), SOURCE_S3_BUCKET: 'pssms-archive-' + SLUG }),
      { fetch: net.fetchImpl, archive: memoryStore(), source: media() }), /must be separate/);
    await run(baseEnv(crypto.randomUUID(), { ARCHIVE_MODE: 'unfreeze', DATABASE_URL: url('school') }), { fetch: fakeNet(() => ({})).fetchImpl, archive: memoryStore() });
  });
});
