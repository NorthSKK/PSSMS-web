'use strict';
/**
 * docs/wiki ต้องไม่ล้าหลังโค้ดแบบเงียบ ๆ — ไม่แตะฐานข้อมูล
 * ตรวจได้แค่ลิงก์ ชื่อไฟล์ และว่ามีการพูดถึงครบ ไม่ได้ตรวจว่าเนื้อหายังถูก
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const WIKI = path.join(ROOT, 'docs/wiki');
const pages = fs.readdirSync(WIKI).filter((f) => f.endsWith('.md'));
const text = Object.fromEntries(pages.map((f) => [f, fs.readFileSync(path.join(WIKI, f), 'utf8')]));
const all = Object.values(text).join('\n');

test('ลิงก์ใน wiki ชี้ไปไฟล์ที่มีอยู่จริง', () => {
  const broken = [];
  for (const page of pages) {
    for (const [, target] of text[page].matchAll(/\]\(([^)]+)\)/g)) {
      if (/^https?:/.test(target)) continue;
      if (!fs.existsSync(path.resolve(WIKI, target.split('#')[0]))) broken.push(`${page} → ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('ไฟล์ที่ wiki อ้างถึงยังอยู่ใน repo', () => {
  const missing = [];
  for (const page of pages) {
    const cited = text[page].matchAll(/`((?:functions|lib|routes|src|db|test|public|scripts|tools|\.github)\/[\w./-]*)`/g);
    for (const [, file] of cited) {
      if (!fs.existsSync(path.join(ROOT, file))) missing.push(`${page} → ${file}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('ทุกหน้าของ wiki อยู่ในสารบัญ', () => {
  const orphan = pages.filter((f) => f !== 'README.md' && !text['README.md'].includes(`](${f})`));
  assert.deepEqual(orphan, []);
});

test('wiki พูดถึงทุกไฟล์ใน functions/ ทุกหน้าเว็บ และทุกตาราง', () => {
  const names = [
    ...fs.readdirSync(path.join(ROOT, 'functions')).filter((f) => f.endsWith('.js')).map((f) => `functions/${f}`),
    ...fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.startsWith('Page_')).map((f) => f.split('.')[0]),
    ...[...fs.readFileSync(path.join(ROOT, 'db/schema.sql'), 'utf8')
      .matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]),
  ];
  const unmentioned = names.filter((n) => !all.includes('`' + n + '`'));
  assert.deepEqual(unmentioned, [], 'เพิ่มในหน้าที่เกี่ยวข้อง — ดู docs/wiki/rules.md');
});
