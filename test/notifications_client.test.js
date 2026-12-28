'use strict';
/**
 * กระดิ่งแจ้งเตือน (`_nt*` ใน Scripts_Core.html) — ดึงโค้ดจริงมารันใน vm ไม่แตะฐานข้อมูล
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/Scripts_Core.html'), 'utf8');
const block = source.slice(source.indexOf('var _NT_POLL_MS'),
  source.indexOf('// แจ้งปัญหาการใช้งาน — ส่งให้หลังบ้าน'));

function setup() {
  const calls = []; const toasts = []; const pages = []; const timers = new Set(); const listeners = {};
  let session = { id: 'teacher1' };
  const ctx = {
    document: {
      hidden: false,
      getElementById: id => (id === 'ntBell' ? { addEventListener() {} } : null),
      addEventListener: (type, fn) => { listeners[type] = fn; },
    },
    setInterval: fn => { const t = { fn }; timers.add(t); return t; },
    clearInterval: t => timers.delete(t),
    getSessionUser: () => session,
    showToast: msg => toasts.push(msg),
    loadPage: page => pages.push(page),
    bootstrap: { Dropdown: { getOrCreateInstance: () => ({ hide() {} }) } },
    google: { script: { get run() {
      const h = {};
      const chain = {
        withSuccessHandler: fn => { h.ok = fn; return chain; },
        withFailureHandler: fn => { h.fail = fn; return chain; },
        getNotifications: () => calls.push({ fn: 'get', ...h }),
        markNotificationsRead: ids => calls.push({ fn: 'mark', ids, ...h }),
      };
      return chain;
    } } },
  };
  vm.createContext(ctx);
  vm.runInContext(block, ctx);
  return { ctx, calls, toasts, pages, timers, listeners, setSession: u => { session = u; },
    tick: () => timers.forEach(t => t.fn()), gets: () => calls.filter(c => c.fn === 'get') };
}

const item = (id, read = false) => ({ id, read, kind: 'leave_result', title: 't', page: 'Page_Leave_Request' });

test('ตัวเลขบนกระดิ่ง: 0 ไม่แสดง เกิน 9 เป็น 9+', () => {
  const { ctx } = setup();
  assert.deepEqual([0, 1, 9, 10].map(ctx._ntBadgeText), ['', '1', '9', '9+']);
});

test('เวลาที่ผ่านมาเป็นภาษาไทย และเกิน 7 วันเป็นวันที่ตามเวลาไทย', () => {
  const { ctx } = setup();
  const now = Date.parse('2026-12-28T05:00:00Z');
  const ago = min => ctx._ntRelTime(new Date(now - min * 60000).toISOString(), now);
  assert.deepEqual([0, 5, 120, 2880].map(ago),
    ['เมื่อสักครู่', '5 นาทีที่แล้ว', '2 ชั่วโมงที่แล้ว', '2 วันที่แล้ว']);
  assert.match(ctx._ntRelTime('2026-12-01T18:00:00Z', now), /^2 ธ\.ค\. 2569$/);
});

test('เปิดเฉพาะชื่อหน้าที่ถูกรูป', () => {
  const ui = setup();
  ui.ctx._ntOpen({ ...item(1, true), page: "Page_X');alert(1" });
  assert.deepEqual(ui.pages, []);
  ui.ctx._ntOpen(item(1, true));
  assert.deepEqual(ui.pages, ['Page_Leave_Request']);
});

test('โหลดครั้งแรกไม่ขึ้น toast · ขึ้นครั้งเดียวเมื่อมีรายการใหม่ ไม่ขึ้นเพราะยอดเดิมเด้งกลับ', () => {
  const ui = setup();
  ui.ctx._ntStart({ id: 'teacher1' });
  ui.gets()[0].ok({ unread: 1, items: [item(1)] });
  assert.equal(ui.toasts.length, 0);

  // โหมดอ่านอย่างเดียว: กดอ่านแล้วเซิร์ฟเวอร์ไม่รับ รอบถัดไปได้ยอดเดิม
  ui.ctx._ntMarkRead([1]);
  assert.equal(ui.ctx._ntState.unread, 0);
  ui.tick(); ui.gets()[1].ok({ unread: 1, items: [item(1)] });
  assert.equal(ui.toasts.length, 0);

  ui.tick(); ui.gets()[2].ok({ unread: 3, items: [item(3), item(2), item(1)] });
  assert.equal(ui.toasts.length, 1);
});

test('คำตอบที่ค้างอยู่ก่อนกดอ่าน ต้องไม่ทำให้กลับเป็นยังไม่อ่าน', () => {
  const ui = setup();
  ui.ctx._ntStart({ id: 'teacher1' });
  ui.gets()[0].ok({ unread: 1, items: [item(1)] });
  ui.tick();
  ui.ctx._ntMarkRead(null);
  ui.gets()[1].ok({ unread: 1, items: [item(1)] });
  assert.equal(ui.ctx._ntState.unread, 0);
});

test('สลับบัญชี: คำตอบของคนก่อนไม่ถูกใช้ และเหลือ timer ตัวเดียว', () => {
  const ui = setup();
  ui.ctx._ntStart({ id: 'teacher1' });
  ui.setSession({ id: 'admin' });
  ui.ctx._ntStart({ id: 'admin' });
  assert.equal(ui.timers.size, 1);
  ui.gets()[0].ok({ unread: 5, items: [item(9)] });
  assert.equal(ui.ctx._ntState.items, null);
  assert.equal(ui.ctx._ntState.unread, 0);
});

test('ไม่ถามซ้ำตอนแท็บถูกซ่อน และหยุดเมื่อไม่มี session', () => {
  const ui = setup();
  ui.ctx._ntStart({ id: 'teacher1' });
  ui.ctx.document.hidden = true;
  ui.tick();
  assert.equal(ui.gets().length, 1);
  ui.ctx.document.hidden = false;
  ui.listeners.visibilitychange();
  assert.equal(ui.gets().length, 2);
  ui.setSession(null);
  ui.tick();
  assert.equal(ui.gets().length, 2);
  assert.equal(ui.timers.size, 0);
});

test('ข้อความแจ้งเตือนไม่ผ่าน innerHTML และนักเรียนไม่มีกระดิ่ง', () => {
  assert.doesNotMatch(block, /innerHTML|insertAdjacentHTML/);
  assert.match(source, /=== 'STUDENT' \? '' : _ntBellHtml\(\)/);
});
