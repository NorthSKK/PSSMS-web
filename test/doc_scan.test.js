'use strict';
// ตัวสแกนเอกสารหลายหน้าฝั่งเบราว์เซอร์ (public/docScan.js) — ส่วนคำนวณล้วน รันใน node ได้
const { test } = require('node:test');
const assert = require('node:assert/strict');
const ds = require('../public/docScan.js');

function photo(w, h, quad, paper = 230, table = 60) {
  const px = new Uint8ClampedArray(w * h * 4);
  const inside = (x, y) => quad.every((a, i) => { const b = quad[(i + 1) % 4]; return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0; });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, v = inside(x, y) ? paper : table;
    px[o] = px[o + 1] = px[o + 2] = v; px[o + 3] = 255;
  }
  return px;
}

test('หาขอบกระดาษเอียงบนโต๊ะสีเข้มเจอ มุมคลาดไม่เกิน 3px', () => {
  const quad = [{ x: 60, y: 40 }, { x: 340, y: 60 }, { x: 320, y: 270 }, { x: 40, y: 250 }];
  const r = ds.detectQuad(photo(400, 300, quad), 400, 300);
  assert.equal(r.found, true);
  r.quad.forEach((p, i) => { assert.ok(Math.hypot(p.x - quad[i].x, p.y - quad[i].y) <= 3, `มุม ${i}`); });
});

test('ภาพสว่างทั้งภาพ (หาขอบไม่ได้) ใช้ทั้งภาพ และบอกว่าไม่เจอ', () => {
  const r = ds.detectQuad(new Uint8ClampedArray(200 * 100 * 4).fill(210), 200, 100);
  assert.equal(r.found, false);
  assert.deepEqual(r.quad, ds.fullQuad(200, 100));
});

test('ดัดภาพแล้วเหลือแต่กระดาษ และโหมดสแกนทำพื้นเป็นขาว', () => {
  const quad = [{ x: 60, y: 40 }, { x: 340, y: 60 }, { x: 320, y: 270 }, { x: 40, y: 250 }];
  const src = photo(400, 300, quad, 180);
  const size = ds.outputSize(quad, 2000);
  const out = ds.warp(src, 400, 300, quad, size.w, size.h);
  let dark = 0; for (let i = 0; i < out.length; i += 4) if (out[i] < 128) dark++;
  assert.ok(dark / (out.length / 4) < 0.02, 'ขอบโต๊ะต้องแทบไม่เหลือ');
  ds.enhance(out, size.w, size.h, 'bw');
  const mid = (Math.floor(size.h / 2) * size.w + Math.floor(size.w / 2)) * 4;
  assert.equal(out[mid], 255, 'พื้นกระดาษเทาอ่อนต้องกลายเป็นขาว');
});

test('outputSize จำกัดด้านยาวไม่เกินที่ขอ', () => {
  const s = ds.outputSize(ds.fullQuad(4000, 3000), 2000);
  assert.equal(Math.max(s.w, s.h), 2000);
});

test('rotate90 สลับกว้าง/สูงและวางพิกเซลถูกที่', () => {
  const px = new Uint8ClampedArray(2 * 1 * 4); px[0] = 10; px[4] = 20;
  const r = ds.rotate90(px, 2, 1, 1);
  assert.equal(r.w, 1); assert.equal(r.h, 2);
  assert.equal(r.data[0], 10); assert.equal(r.data[4], 20);
});

test('buildPdf ได้ PDF ที่ xref ชี้ object ถูก byte และมีหน้าครบ', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
  const bytes = ds.buildPdf([{ jpeg, width: 1000, height: 1414 }, { jpeg, width: 1414, height: 1000 }]);
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  assert.match(text, /\/Count 2/);
  const xrefAt = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.ok(text.slice(xrefAt).startsWith('xref'));
  const offsets = text.slice(xrefAt).split('\n').slice(3, 3 + 8).map(l => Number(l.slice(0, 10)));
  offsets.forEach((off, i) => assert.ok(text.slice(off).startsWith(`${i + 1} 0 obj`), `object ${i + 1}`));
  assert.match(text, /\/MediaBox \[0 0 595\.\d+ 841\.89\]/);
  assert.match(text, /\/MediaBox \[0 0 841\.89 595\.\d+\]/);
});
