'use strict';
/**
 * ท่าปัดเปิด/ปิดเมนูข้างบนมือถือและ iPad (`_installSidebarSwipe` ใน Scripts_Core.html)
 * ดึงโค้ดจริงออกมารันใน vm กับ document ปลอม แล้วยิง touch event ทีละขั้น
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/Scripts_Core.html'), 'utf8');
const block = source.slice(source.indexOf('var SIDEBAR_SWIPE'),
  source.indexOf('_installSidebarSwipe(document, window, sidebar, setSidebarOpen);'));

function classList(initial = []) {
  const set = new Set(initial);
  return { contains: c => set.has(c), toggle: (c, on) => (on ? set.add(c) : set.delete(c)) };
}

function el({ scrollLeft = 0, scrollWidth = 100, clientWidth = 100, parent = null, tag = '' } = {}) {
  return { nodeType: 1, scrollLeft, scrollWidth, clientWidth, parentElement: parent,
    closest: sel => (tag && sel.includes(tag) ? {} : null) };
}

function setup({ width = 820, open = false, loggedIn = true, modal = false } = {}) {
  const handlers = {};
  const sidebar = { classList: classList(open ? ['active'] : []) };
  const calls = [];
  const doc = {
    addEventListener: (type, fn, opts) => { handlers[type] = fn; assert.equal(opts.passive, true); },
    getElementById: id => (id === 'main-app' ? { classList: classList(loggedIn ? [] : ['d-none']) } : null),
    body: { classList: classList(modal ? ['modal-open'] : []) },
  };
  const ctx = { Math };
  vm.createContext(ctx);
  vm.runInContext(block, ctx);
  ctx._installSidebarSwipe(doc, { innerWidth: width }, sidebar, v => {
    calls.push(v); sidebar.classList.toggle('active', v);
  });
  const touch = (x, y) => ({ touches: [{ clientX: x, clientY: y }] });
  return {
    calls, handlers, touch,
    swipe(points, target = el()) {
      const [first, ...rest] = points;
      handlers.touchstart({ ...touch(...first), target });
      for (const p of rest) handlers.touchmove(touch(...p));
      handlers.touchend({ touches: [] });
    },
  };
}

test('ปัดจากขอบซ้ายไปขวาบนจอ iPad = เปิดเมนู', () => {
  const ui = setup();
  ui.swipe([[10, 300], [30, 302], [90, 305]]);
  assert.deepEqual(ui.calls, [true]);
});

test('เริ่มกลางจอไม่เปิดเมนู — นั่นคือการเลื่อนเนื้อหาปกติ', () => {
  const ui = setup();
  ui.swipe([[200, 300], [230, 300], [320, 300]]);
  assert.deepEqual(ui.calls, []);
});

test('ปัดแนวตั้งจากขอบซ้ายไม่เปิดเมนู', () => {
  const ui = setup();
  ui.swipe([[10, 300], [20, 360], [80, 500]]);
  assert.deepEqual(ui.calls, []);
});

test('ปัดสั้นกว่าเกณฑ์ไม่เปิด', () => {
  const ui = setup();
  ui.swipe([[10, 300], [40, 300]]);
  assert.deepEqual(ui.calls, []);
});

test('ตารางที่เลื่อนแนวนอนไปแล้วได้ท่าปัดไป ไม่แย่งเปิดเมนู', () => {
  const ui = setup();
  const table = el({ scrollLeft: 120, scrollWidth: 900, clientWidth: 400 });
  ui.swipe([[10, 300], [40, 300], [100, 300]], el({ parent: table }));
  assert.deepEqual(ui.calls, []);
});

test('ตารางที่ยังอยู่ซ้ายสุดไม่กันการเปิดเมนู', () => {
  const ui = setup();
  const table = el({ scrollLeft: 0, scrollWidth: 900, clientWidth: 400 });
  ui.swipe([[10, 300], [40, 300], [100, 300]], el({ parent: table }));
  assert.deepEqual(ui.calls, [true]);
});

test('ปัดไปทางซ้ายตอนเมนูเปิด = ปิดเมนู (เริ่มตรงไหนก็ได้)', () => {
  const ui = setup({ open: true });
  ui.swipe([[220, 300], [190, 300], [140, 305]]);
  assert.deepEqual(ui.calls, [false]);
});

test('desktop (>1024px) ไม่ทำอะไร เพราะ active ที่นั่นแปลว่าย่อเมนู', () => {
  const ui = setup({ width: 1280 });
  ui.swipe([[10, 300], [40, 300], [100, 300]]);
  assert.deepEqual(ui.calls, []);
});

test('ยังไม่ล็อกอิน / มีโมดัลเปิด / ช่องเซ็นชื่อ ไม่ทำงาน', () => {
  for (const opts of [{ loggedIn: false }, { modal: true }]) {
    const ui = setup(opts);
    ui.swipe([[10, 300], [40, 300], [100, 300]]);
    assert.deepEqual(ui.calls, [], JSON.stringify(opts));
  }
  const ui = setup();
  ui.swipe([[10, 300], [40, 300], [100, 300]], el({ tag: 'canvas' }));
  assert.deepEqual(ui.calls, []);
});

test('iOS เอาท่าไปเอง (touchcancel) แล้วนิ้วเดิมขยับต่อไม่เปิดเมนู', () => {
  const ui = setup();
  ui.handlers.touchstart({ ...ui.touch(10, 300), target: el() });
  ui.handlers.touchmove(ui.touch(30, 300));
  ui.handlers.touchcancel({ touches: [] });
  ui.handlers.touchmove(ui.touch(120, 300));
  assert.deepEqual(ui.calls, []);
});
