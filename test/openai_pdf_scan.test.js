'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');

const IMAGE_FIXTURES = [
  ['jpg', 'image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0x00])],
  ['png', 'image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ['webp', 'image/webp', Buffer.from('RIFF0000WEBP', 'ascii')],
];

for (const [ext, mime, buffer] of IMAGE_FIXTURES) {
  test(`OpenAI image scan sends ${ext} as input_image using detected MIME`, async () => {
    const previousKey = process.env.OPENAI_API_KEY;
    const previousUrl = process.env.PD_AI_SCAN_URL;
    const originalFetch = global.fetch;
    process.env.OPENAI_API_KEY = 'test-key';
    delete process.env.PD_AI_SCAN_URL;
    let body;
    global.fetch = async (_url, options) => {
      body = JSON.parse(options.body);
      return { ok: true, json: async () => ({ output_text: JSON.stringify({ title: 'อบรม', startsAt: null, endsAt: null }) }) };
    };
    try {
      const pd = require('../functions/professionalDevelopment');
      const result = await pd.scanProfessionalDevelopmentPdf(
        { buffer, detectedExt: ext, originalname: 'misleading.pdf', mimetype: 'application/pdf' }, { id: 'teacher1' }
      );
      assert.equal(result.status, 'success');
      assert.deepEqual(body.input[0].content[1], {
        type: 'input_image', image_url: `data:${mime};base64,${buffer.toString('base64')}`,
      });
    } finally {
      global.fetch = originalFetch;
      if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previousKey;
      if (previousUrl === undefined) delete process.env.PD_AI_SCAN_URL;
      else process.env.PD_AI_SCAN_URL = previousUrl;
    }
  });
}

test('scan rejects bytes that are neither PDF nor a supported image before calling AI', async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousUrl = process.env.PD_AI_SCAN_URL;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = 'test-key';
  delete process.env.PD_AI_SCAN_URL;
  global.fetch = async () => { throw new Error('AI must not be called'); };
  try {
    const pd = require('../functions/professionalDevelopment');
    await assert.rejects(
      pd.scanProfessionalDevelopmentPdf({ buffer: Buffer.from('not an image'), detectedExt: 'jpg', originalname: 'photo.jpg' }, { id: 'teacher1' }),
      /รองรับเฉพาะ/
    );
  } finally {
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
    if (previousUrl === undefined) delete process.env.PD_AI_SCAN_URL;
    else process.env.PD_AI_SCAN_URL = previousUrl;
  }
});

test('proxy image scan keeps document_base64 contract and adds detected MIME metadata', async () => {
  const previousUrl = process.env.PD_AI_SCAN_URL;
  const originalFetch = global.fetch;
  process.env.PD_AI_SCAN_URL = 'https://scanner.example.test/scan';
  const buffer = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
  let body;
  global.fetch = async (_url, options) => {
    body = JSON.parse(options.body);
    return { ok: true, json: async () => ({ draft: { title: 'ภาพ', startsAt: null, endsAt: null } }) };
  };
  try {
    const pd = require('../functions/professionalDevelopment');
    const result = await pd.scanProfessionalDevelopmentPdf({ buffer, detectedExt: 'jpg', originalname: 'camera.jpeg' }, { id: 'teacher1' });
    assert.equal(result.status, 'success');
    assert.equal(body.document_base64, buffer.toString('base64'));
    assert.equal(body.mime_type, 'image/jpeg');
    assert.equal(body.detected_ext, 'jpg');
  } finally {
    global.fetch = originalFetch;
    if (previousUrl === undefined) delete process.env.PD_AI_SCAN_URL;
    else process.env.PD_AI_SCAN_URL = previousUrl;
  }
});

test('OpenAI PDF scan ส่ง input_file เป็น PDF data URL', async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousUrl = process.env.PD_AI_SCAN_URL;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = 'test-key';
  delete process.env.PD_AI_SCAN_URL;
  let body;
  global.fetch = async (_url, options) => {
    body = JSON.parse(options.body);
    const draft = JSON.stringify({ title: '', type: 'อบรม', startsAt: null, endsAt: null, location: '', organizer: '', objective: '', details: '', hours: null, expenses: null, status: 'ร่าง' });
    // รูปแบบ raw REST response: ไม่มี output_text ระดับบน แต่ข้อความอยู่ใน output[].content[].
    return { ok: true, json: async () => ({ status: 'completed', output: [{
      type: 'message', content: [{ type: 'output_text', text: '```json\n' + draft + '\n```' }],
    }] }) };
  };
  try {
    const pd = require('../functions/professionalDevelopment');
    await pd.scanProfessionalDevelopmentPdf(
      { buffer: Buffer.from('%PDF-test'), originalname: 'sample.pdf' }, { id: 'teacher1' }
    );
    assert.equal(
      body.input[0].content[1].file_data,
      `data:application/pdf;base64,${Buffer.from('%PDF-test').toString('base64')}`
    );
    assert.match(body.input[0].content[0].text, /Asia\/Bangkok/);
    assert.match(body.input[0].content[0].text, /คริสต์ศักราช/);
  } finally {
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
    if (previousUrl === undefined) delete process.env.PD_AI_SCAN_URL;
    else process.env.PD_AI_SCAN_URL = previousUrl;
  }
});

test('OpenAI PDF scan แปลงปี พ.ศ. และวันที่ไทยเป็นเวลาท้องถิ่นที่กรอกฟอร์มได้', async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousUrl = process.env.PD_AI_SCAN_URL;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = 'test-key';
  delete process.env.PD_AI_SCAN_URL;
  global.fetch = async () => {
    const draft = JSON.stringify({
      title: 'อบรม', type: 'อบรม', startsAt: '15/09/2568 08:30',
      endsAt: '2025-09-15T09:30:00Z', location: '', organizer: '',
      objective: '', details: '', hours: null, expenses: null, status: 'ร่าง',
    });
    return { ok: true, json: async () => ({ output_text: draft }) };
  };
  try {
    const pd = require('../functions/professionalDevelopment');
    const result = await pd.scanProfessionalDevelopmentPdf(
      { buffer: Buffer.from('%PDF-test'), originalname: 'พ.ศ.pdf' }, { id: 'teacher1' }
    );
    assert.equal(result.draft.startsAt, '2025-09-15T08:30');
    assert.equal(result.draft.endsAt, '2025-09-15T16:30');
    assert.deepEqual(result.warnings, []);
  } finally {
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
    if (previousUrl === undefined) delete process.env.PD_AI_SCAN_URL;
    else process.env.PD_AI_SCAN_URL = previousUrl;
  }
});

test('proxy PDF scan คงปี ค.ศ. เดิมและตัดวันสิ้นสุดที่ห่างผิดปกติ', async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousUrl = process.env.PD_AI_SCAN_URL;
  const originalFetch = global.fetch;
  delete process.env.OPENAI_API_KEY;
  process.env.PD_AI_SCAN_URL = 'https://scanner.example.test/scan';
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ draft: {
      title: 'ข้อมูลย้อนหลัง', type: 'อบรม', startsAt: '2021-05-04T09:00',
      endsAt: '2026-05-04T16:00', location: '', organizer: '', objective: '',
      details: '', hours: 43807, expenses: null, status: 'ร่าง',
    } }),
  });
  try {
    const pd = require('../functions/professionalDevelopment');
    const result = await pd.scanProfessionalDevelopmentPdf(
      { buffer: Buffer.from('%PDF-test'), originalname: 'history.pdf' }, { id: 'teacher1' }
    );
    assert.equal(result.draft.startsAt, '2021-05-04T09:00');
    assert.equal(result.draft.endsAt, null);
    assert.equal(result.draft.hours, null);
    assert.match(result.warnings.join(' '), /ช่วงเวลากิจกรรมยาวผิดปกติ/);
    assert.match(result.warnings.join(' '), /จำนวนชั่วโมง/);
  } finally {
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
    if (previousUrl === undefined) delete process.env.PD_AI_SCAN_URL;
    else process.env.PD_AI_SCAN_URL = previousUrl;
  }
});

test('proxy PDF scan ตัดวันสิ้นสุดที่ก่อนวันเริ่มหลังแปลง พ.ศ.', async () => {
  const previousUrl = process.env.PD_AI_SCAN_URL;
  const originalFetch = global.fetch;
  process.env.PD_AI_SCAN_URL = 'https://scanner.example.test/scan';
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      title: 'กิจกรรม', type: 'ประชุม', startsAt: '2026-09-15T09:00:00+07:00',
      endsAt: '2568-09-15T16:00:00+07:00', location: '', organizer: '',
      objective: '', details: '', hours: null, expenses: null, status: 'ร่าง',
    }),
  });
  try {
    const pd = require('../functions/professionalDevelopment');
    const result = await pd.scanProfessionalDevelopmentPdf(
      { buffer: Buffer.from('%PDF-test'), originalname: 'mixed-years.pdf' }, { id: 'teacher1' }
    );
    assert.equal(result.draft.startsAt, '2026-09-15T09:00');
    assert.equal(result.draft.endsAt, null);
    assert.match(result.warnings.join(' '), /วันเวลาสิ้นสุดก่อนวันเวลาเริ่ม/);
  } finally {
    global.fetch = originalFetch;
    if (previousUrl === undefined) delete process.env.PD_AI_SCAN_URL;
    else process.env.PD_AI_SCAN_URL = previousUrl;
  }
});

test('ข้อความจาก LINE ส่งให้ OpenAI เป็น input_text ไม่มีไฟล์ และไม่มี key = ปฏิเสธก่อนเรียก AI', async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const originalFetch = global.fetch;
  const pd = require('../functions/professionalDevelopment');
  let body;
  try {
    delete process.env.OPENAI_API_KEY;
    global.fetch = async () => { throw new Error('AI must not be called'); };
    await assert.rejects(pd.scanProfessionalDevelopmentText(['เชิญประชุม วันที่ 12 ธันวาคม 2569'], { id: 'teacher1' }), /ยังไม่ได้เปิดใช้ AI/);
    process.env.OPENAI_API_KEY = 'test-key';
    await assert.rejects(pd.scanProfessionalDevelopmentText(['สั้น'], { id: 'teacher1' }), /วางข้อความ/);
    global.fetch = async (_url, options) => {
      body = JSON.parse(options.body);
      return { ok: true, json: async () => ({ output_text: JSON.stringify({ title: 'ประชุมครู', startsAt: '2026-12-12T09:00', endsAt: null }) }) };
    };
    const text = 'แจ้งครูเข้าร่วมประชุม 12 ธ.ค. 69 เวลา 09.00 น. https://example.com/doc.pdf';
    const result = await pd.scanProfessionalDevelopmentText([text], { id: 'teacher1' });
    assert.equal(result.status, 'success');
    assert.equal(result.draft.title, 'ประชุมครู');
    const parts = body.input[0].content;
    assert.equal(parts.length, 2);
    assert.equal(parts[1].type, 'input_text');
    assert.ok(parts[1].text.endsWith(text));
    assert.ok(!parts.some(p => p.type === 'input_file' || p.type === 'input_image'));
  } finally {
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  }
});

test('เลขไทยและเดือนไทยจาก AI แปลงเป็นวันเวลาได้ · เอกสารบอกแค่วันที่ใช้เวลาราชการแทน 00:00', () => {
  const { normalizeScanDraft } = require('../functions/professionalDevelopment');
  const cases = [
    [{ startsAt: '๒๕๖๙-๑๒-๑๕T๐๘:๓๐', endsAt: '๒๕๖๙-๑๒-๑๕T๑๖:๐๐' }, '2026-12-15T08:30', '2026-12-15T16:00', false],
    [{ startsAt: '2026-12-15', endsAt: '2026-12-17' }, '2026-12-15T08:30', '2026-12-17T16:30', true],
    [{ startsAt: '15 ธ.ค. 2569 08.30 น.', endsAt: '๑๗ ธันวาคม ๖๙' }, '2026-12-15T08:30', '2026-12-17T16:30', true],
    [{ startsAt: '2026-12-15T09:00:00+07:00', endsAt: '2026-12-15T16:00' }, '2026-12-15T09:00', '2026-12-15T16:00', false],
  ];
  for (const [input, start, end, guessed] of cases) {
    const { draft, warnings } = normalizeScanDraft(input);
    assert.equal(draft.startsAt, start, JSON.stringify(input));
    assert.equal(draft.endsAt, end, JSON.stringify(input));
    assert.equal(warnings.some(w => /ไม่ระบุเวลา/.test(w)), guessed, JSON.stringify(input));
  }
});

test('ข้อความจาก LINE ที่เป็นเลขไทย ส่งให้ AI เป็นเลขอารบิก', async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const originalFetch = global.fetch;
  const pd = require('../functions/professionalDevelopment');
  let sent;
  try {
    process.env.OPENAI_API_KEY = 'test-key';
    global.fetch = async (_url, options) => { sent = JSON.parse(options.body).input[0].content[1].text; return { ok: true, json: async () => ({ output_text: JSON.stringify({ title: 'อบรม', startsAt: null, endsAt: null }) }) }; };
    await pd.scanProfessionalDevelopmentText(['อบรม วันที่ ๑๕ ธันวาคม ๒๕๖๙ เวลา ๐๘.๓๐ น.'], { id: 'teacher1' });
    assert.match(sent, /15 ธันวาคม 2569 เวลา 08\.30/);
    assert.doesNotMatch(sent, /[๐-๙]/);
  } finally {
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previousKey;
  }
});

test('scan never requests the retired gpt-5-mini, and still honours other PD_AI_MODEL values', async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousModel = process.env.PD_AI_MODEL;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = 'test-key';
  let model;
  global.fetch = async (_url, options) => {
    model = JSON.parse(options.body).model;
    return { ok: true, json: async () => ({ output_text: JSON.stringify({ title: 'อบรม', startsAt: null, endsAt: null }) }) };
  };
  try {
    const pd = require('../functions/professionalDevelopment');
    for (const [configured, expected] of [
      [undefined, 'gpt-6.1-terra'], ['', 'gpt-6.1-terra'],
      ['gpt-5-mini', 'gpt-6.1-terra'], ['gpt-5-mini-2025-08-07', 'gpt-6.1-terra'],
      ['gpt-5.4-mini', 'gpt-5.4-mini'],
    ]) {
      if (configured === undefined) delete process.env.PD_AI_MODEL; else process.env.PD_AI_MODEL = configured;
      await pd.scanProfessionalDevelopmentText(['ขอเชิญอบรมครูวันที่ 15 ธันวาคม 2569'], { id: 'teacher1' });
      assert.equal(model, expected, `PD_AI_MODEL=${configured}`);
    }
  } finally {
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.PD_AI_MODEL; else process.env.PD_AI_MODEL = previousModel;
  }
});
