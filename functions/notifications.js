/**
 * การแจ้งเตือนในแอปของบุคลากร
 *
 * เขียนจาก "เหตุการณ์" ในฟังก์ชันอื่นหลังงานหลัก commit แล้วเท่านั้น
 * ⚠️ แจ้งเตือนพังต้องไม่ทำให้งานหลักล้ม — ทุก hook ห่อด้วย quietly() และ notify() ไม่ throw
 * ⚠️ user_id เก็บเป็นตัวพิมพ์เล็กเสมอ (คอลัมน์อื่นในระบบเทียบ username แบบไม่สนตัวพิมพ์)
 * ⚠️ title/body มีข้อความที่คนพิมพ์ปนอยู่ หน้าเว็บต้องแสดงด้วย textContent
 */
const { query } = require('../lib/db');
const { STAFF_LEFT } = require('../lib/staffStatus');

const KEEP_DAYS = 90;
const LIST_LIMIT = 30;
const MAX_SLOTS_SHOWN = 3;

const _MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

const _id = (v) => String(v || '').trim().toLowerCase();

async function quietly(fn) {
  try { await fn(); } catch (e) { console.error('[notifications]', e.message); }
}

async function notify(userIds, { kind, title, body = '', page = '' }) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).map(_id).filter(Boolean))];
  if (!ids.length) return;
  await quietly(async () => {
    await query(
      `INSERT INTO notifications(user_id,kind,title,body,page)
       SELECT u, $2, $3, $4, $5 FROM unnest($1::text[]) AS u`,
      [ids, kind, title, body, page]
    );
    await query(`DELETE FROM notifications WHERE created_at < NOW() - make_interval(days => $1)`, [KEEP_DAYS]);
  });
}

async function managementIds() {
  const { rows } = await query(
    `SELECT username FROM users
      WHERE UPPER(TRIM(role)) IN ('ADMIN','EXECUTIVE') AND COALESCE(status,'') <> $1`, [STAFF_LEFT]
  );
  return rows.map(r => r.username);
}

/** 'YYYY-MM-DD' (อ่านจาก DATE::text ไม่ผ่าน Date จึงไม่ขึ้นกับ TZ) → '5 ม.ค. 2570' */
function thaiDate(dateStr) {
  const [y, m, d] = String(dateStr || '').slice(0, 10).split('-').map(Number);
  return y && m && d ? `${d} ${_MONTHS[m - 1]} ${y + 543}` : '';
}

function thaiDateRange(start, end) {
  const a = thaiDate(start), b = thaiDate(end);
  return !b || a === b ? a : `${a} – ${b}`;
}

// ---- ข้อความของแต่ละเหตุการณ์ ----

/** ครูยื่นใบลา → ฝ่ายบริหาร · ไม่ใส่เหตุผลการลา ให้ไปอ่านในหน้าพิจารณา */
async function leaveRequested(leave, actorId) {
  await quietly(async () => {
    const { rows } = await query(
      `SELECT full_name FROM users WHERE LOWER(username)=LOWER($1)`, [leave.teacher_id]);
    const name = (rows[0] && rows[0].full_name) || leave.staff_name || leave.teacher_id;
    const to = (await managementIds()).filter(id => _id(id) !== _id(actorId));
    await notify(to, {
      kind: 'leave_request',
      title: `${name} ขอ${leave.type}`,
      body: thaiDateRange(leave.start_date, leave.end_date),
      page: 'Page_Leave_Admin',
    });
  });
}

/** ผลพิจารณาใบลา → เจ้าของใบลา */
async function leaveReviewed(leave, actorId) {
  if (_id(leave.teacher_id) === _id(actorId)) return;
  const comment = String(leave.admin_comment || '').trim();
  await notify(leave.teacher_id, {
    kind: 'leave_result',
    title: leave.status === 'อนุมัติ' ? 'ใบลาได้รับอนุมัติ' : 'ใบลาไม่ได้รับอนุมัติ',
    body: `${leave.type} ${thaiDateRange(leave.start_date, leave.end_date)}` + (comment ? ` · ${comment}` : ''),
    page: 'Page_Leave_Request',
  });
}

const _slotText = (s) => [thaiDate(s.date), `คาบ ${s.period}`, s.subject_name || s.subject_code, s.class]
  .filter(Boolean).join(' ');

/**
 * คาบสอนแทนที่จัดให้/ยกเลิก → ครูสอนแทน · หลายคาบของคนเดียวกันรวมเป็นรายการเดียว
 * slots = [{ sub_teacher_id, date, period, subject_code, subject_name, class }]
 */
async function _substitute(slots, actorId, kind, titleOf) {
  await quietly(async () => {
    const byTeacher = new Map();
    for (const s of slots) {
      const id = _id(s.sub_teacher_id);
      if (!id || id === _id(actorId)) continue;
      if (!byTeacher.has(id)) byTeacher.set(id, []);
      byTeacher.get(id).push(s);
    }
    if (!byTeacher.size) return;
    // การ์ด "คาบสอนแทนของฉัน" อยู่บนแดชบอร์ดครู (หน้าตารางสอนรายสัปดาห์ไม่มีคาบสอนแทน)
    // ฝ่ายบริหารไม่มีหน้านั้นในเมนู จึงพาไปหน้าจัดสอนแทน
    const managers = new Set((await managementIds()).map(_id));
    for (const [id, list] of byTeacher) {
      list.sort((a, b) => String(a.date).localeCompare(String(b.date)) || Number(a.period) - Number(b.period));
      const more = list.length - MAX_SLOTS_SHOWN;
      await notify(id, {
        kind,
        title: titleOf(list.length),
        body: list.slice(0, MAX_SLOTS_SHOWN).map(_slotText).join(', ') + (more > 0 ? ` และอีก ${more} คาบ` : ''),
        page: managers.has(id) ? 'Page_Substitute_Admin' : 'Page_Dashboard_Teacher',
      });
    }
  });
}

const substituteAssigned = (slots, actorId) =>
  _substitute(slots, actorId, 'substitute_assigned', n => `คุณได้รับมอบหมายสอนแทน ${n} คาบ`);
const substituteCancelled = (slots, actorId) =>
  _substitute(slots, actorId, 'substitute_cancelled', n => `ยกเลิกคาบสอนแทนของคุณ ${n} คาบ`);

/** ถูกตั้งเป็นผู้รับผิดชอบเอกสารสารบรรณ */
async function sarabunAssigned({ requesterId, docType, docNumber, subject }, actorId) {
  if (_id(requesterId) === _id(actorId)) return;
  await notify(requesterId, {
    kind: 'sarabun_assigned',
    title: 'คุณเป็นผู้รับผิดชอบเอกสาร',
    body: [[docType, docNumber].filter(Boolean).join(' '), subject].filter(Boolean).join(' · '),
    page: 'Page_General',
  });
}

// ---- RPC ----

async function getNotifications(_args, user) {
  const me = _id(user?.id);
  const [list, count] = await Promise.all([
    query(`SELECT id,kind,title,body,page,read_at,created_at FROM notifications
            WHERE user_id=$1 ORDER BY created_at DESC, id DESC LIMIT $2`, [me, LIST_LIMIT]),
    query(`SELECT COUNT(*)::int AS n FROM notifications WHERE user_id=$1 AND read_at IS NULL`, [me]),
  ]);
  return {
    unread: count.rows[0].n,
    items: list.rows.map(r => ({
      id: r.id, kind: r.kind, title: r.title, body: r.body, page: r.page,
      read: !!r.read_at, createdAt: r.created_at,
    })),
  };
}

/** ids ไม่ส่ง/null = อ่านทั้งหมด · [] = ไม่ทำอะไร */
async function markNotificationsRead([ids] = [], user) {
  const me = _id(user?.id);
  if (ids === undefined || ids === null) {
    await query(`UPDATE notifications SET read_at=NOW() WHERE user_id=$1 AND read_at IS NULL`, [me]);
  } else {
    if (!Array.isArray(ids)) throw new Error('รายการแจ้งเตือนไม่ถูกต้อง');
    const list = ids.map(Number).filter(Number.isSafeInteger);
    if (list.length) {
      const { rowCount } = await query(
        `UPDATE notifications SET read_at=COALESCE(read_at,NOW())
          WHERE user_id=$1 AND id = ANY($2::bigint[])`, [me, list]);
      if (!rowCount) throw new Error('ไม่พบการแจ้งเตือนนี้');
    }
  }
  return { status: 'success', message: 'บันทึกสำเร็จ' };
}

module.exports = {
  notify, managementIds, thaiDate, thaiDateRange,
  leaveRequested, leaveReviewed, substituteAssigned, substituteCancelled, sarabunAssigned,
  getNotifications, markNotificationsRead,
};
