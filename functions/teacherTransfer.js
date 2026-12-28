/**
 * เปลี่ยนครูกลางเทอม — โอนคาบสอน/ครูที่ปรึกษา/ชุมนุม จากครูคนหนึ่งไปให้ครูคนอื่น
 * แล้ว (ถ้าเลือก) ปิดบัญชีครูเดิมเป็น "ย้าย/ลาออก" แทนการลบ
 *
 * ทำไมโอนด้วยการเปลี่ยน `timetable.teacher_id` ตรง ๆ ไม่ต้องมีวันเริ่ม/วันสิ้นสุด:
 * รายงานเวลาเรียน ปพ.5 และ มส. จับคู่ด้วย วิชา×ห้อง ไม่ใช่ `attendance.teacher_id`
 * ครูที่รับต่อจึงเห็นประวัติเช็คชื่อ/คะแนนตั้งแต่ต้นเทอมทันที (สิ่งที่ต้องใช้กรอก ปพ.5)
 * ส่วนแถวเช็คชื่อเดิมยังจดว่าครูคนเก่าเป็นคนเช็ค ไม่ถูกแก้
 *
 * ขอบเขต = เทอม/ปีที่ส่งมาเท่านั้น ภาคเรียนที่ผ่านมาไม่ถูกแตะ
 */
const { query, pool } = require('../lib/db');
const cache = require('../lib/cache');
const { isHomeroomManagedSubject } = require('../lib/subjectGroup');
const { schoolToday } = require('../lib/schoolDate');
const staffStatus = require('../lib/staffStatus');
const notifications = require('./notifications');

const HOMEROOM_SQL = `UPPER(TRIM(subject_code)) IN ('HR','-')`;

function _termYear(term, year) {
  const t = String(term || '').trim();
  const y = String(year || '').trim();
  if (!t || !y) throw new Error('ไม่พบภาคเรียน/ปีการศึกษา');
  return [t, y];
}

const _classOf = (level, room) => `${String(level || '').trim()}/${String(room || '').trim()}`;

async function getTeacherLoad([teacherId, term, year]) {
  const id = String(teacherId || '').trim();
  if (!id) throw new Error('กรุณาเลือกครู');
  const [t, y] = _termYear(term, year);
  const today = schoolToday();

  const [u, tt, clubs, subs] = await Promise.all([
    query(`SELECT username, full_name, status FROM users WHERE username=$1`, [id]),
    query(`SELECT id, subject_code, subject_name, level, room, day, period
             FROM timetable WHERE teacher_id=$1 AND term=$2 AND year=$3
            ORDER BY subject_code, level, room, id`, [id, t, y]),
    query(`SELECT ca.club_id, c.club_name FROM club_advisors ca
             LEFT JOIN clubs c ON c.club_id=ca.club_id
            WHERE ca.teacher_id=$1 AND ca.term=$2 AND ca.year=$3
            ORDER BY c.club_name`, [id, t, y]),
    query(`SELECT
             COUNT(*) FILTER (WHERE sub_teacher_id=$1 AND status IN ('จัดแล้ว','ยืนยันแล้ว'))::int AS as_sub,
             COUNT(*) FILTER (WHERE original_teacher_id=$1 AND status <> 'ยกเลิก')::int AS own
             FROM substitute_assignments WHERE date >= $2::date`, [id, today]),
  ]);
  if (!u.rows.length) throw new Error('ไม่พบครูคนนี้');

  const groups = new Map();
  const homeroom = new Map();
  for (const r of tt.rows) {
    const className = _classOf(r.level, r.room);
    const slot = { id: r.id, day: r.day, period: String(r.period) };
    if (isHomeroomManagedSubject(r.subject_code)) {
      if (!homeroom.has(className)) homeroom.set(className, { className, rowIds: [] });
      homeroom.get(className).rowIds.push(r.id);
      continue;
    }
    const key = `${r.subject_code}|${className}`;
    if (!groups.has(key)) {
      groups.set(key, { subjectCode: r.subject_code, subjectName: r.subject_name, className, slots: [] });
    }
    groups.get(key).slots.push(slot);
  }

  return {
    teacher: { id: u.rows[0].username, name: u.rows[0].full_name, status: u.rows[0].status || 'ปกติ' },
    groups: [...groups.values()].map(g => ({ ...g, rowIds: g.slots.map(s => s.id) })),
    homeroom: [...homeroom.values()],
    clubs: clubs.rows.map(r => ({ clubId: r.club_id, clubName: r.club_name || r.club_id })),
    futureSubs: { asSubstitute: subs.rows[0].as_sub, ownSlots: subs.rows[0].own },
  };
}

// แถวที่เพิ่งโอนซึ่งชนกับคาบอื่นของครูคนเดียวกัน (วัน+คาบเดียวกัน) · ไม่นับแถวโฮมรูม
async function _clashes(db, ids) {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (a.id) a.id, a.teacher_id, u.full_name AS teacher_name, a.day, a.period,
            a.level || '/' || a.room AS cls, b.level || '/' || b.room AS other_cls
       FROM timetable a
       JOIN timetable b ON b.teacher_id=a.teacher_id AND b.term=a.term AND b.year=a.year
                       AND b.day=a.day AND b.period=a.period AND b.id<>a.id
                       AND NOT (UPPER(TRIM(b.subject_code)) IN ('HR','-'))
       LEFT JOIN users u ON u.username=a.teacher_id
      WHERE a.id = ANY($1::int[])
      ORDER BY a.id, b.id`, [ids]);
  return rows;
}

async function _receiver(client, toId, fromId, names) {
  const id = String(toId || '').trim();
  if (!id) throw new Error('กรุณาเลือกครูที่รับต่อให้ครบทุกรายการ');
  if (id.toLowerCase() === fromId.toLowerCase()) throw new Error('ครูที่รับต่อต้องไม่ใช่ครูคนเดิม');
  if (names.has(id)) return id;
  const { rows } = await client.query(
    `SELECT username, full_name, role, status FROM users WHERE username=$1`, [id]);
  const r = rows[0];
  if (!r || String(r.role).toUpperCase() === 'STUDENT') throw new Error(`ไม่พบครู ${id}`);
  if (r.status && r.status !== 'ปกติ') throw new Error(`${r.full_name} มีสถานะ "${r.status}" รับคาบสอนไม่ได้`);
  names.set(id, r.full_name);
  return id;
}

/**
 * payload = { fromId, term, year, deactivate, allowClash,
 *   items: [ {kind:'timetable', rowIds:[...], toId}
 *          | {kind:'homeroom', className:'ม.1/1', toId}
 *          | {kind:'club', clubId, toId} ] }
 * ทั้งชุดอยู่ใน transaction เดียว — ผิดรายการเดียว = ไม่มีอะไรถูกเขียน
 */
async function transferTeacherLoad([payload], user) {
  const p = payload || {};
  const fromId = String(p.fromId || '').trim();
  if (!fromId) throw new Error('กรุณาเลือกครูเดิม');
  const [t, y] = _termYear(p.term, p.year);
  const items = Array.isArray(p.items) ? p.items : [];
  if (!items.length && !p.deactivate) throw new Error('ยังไม่ได้เลือกรายการที่จะโอน');

  const client = await pool.connect();
  const moved = { periods: 0, homeroom: 0, clubs: 0 };
  const movedIds = [];
  const subs = { reopened: 0, cancelled: 0 };
  let fromName = '';
  let cancelledSubs = [];
  try {
    await client.query('BEGIN');
    const { rows: fromRows } = await client.query(
      `SELECT username, full_name, role FROM users WHERE username=$1 FOR UPDATE`, [fromId]);
    if (!fromRows.length || String(fromRows[0].role).toUpperCase() === 'STUDENT') throw new Error('ไม่พบครูเดิม');
    fromName = fromRows[0].full_name;
    const names = new Map();

    for (const it of items) {
      const toId = await _receiver(client, it && it.toId, fromId, names);
      if (it.kind === 'timetable') {
        const ids = [...new Set((it.rowIds || []).map(Number).filter(Number.isInteger))];
        if (!ids.length) continue;
        const r = await client.query(
          `UPDATE timetable SET teacher_id=$1
            WHERE id = ANY($2::int[]) AND teacher_id=$3 AND term=$4 AND year=$5
              AND NOT (${HOMEROOM_SQL})`,
          [toId, ids, fromId, t, y]);
        if (r.rowCount !== ids.length) throw new Error('ตารางสอนเปลี่ยนไประหว่างนี้ กรุณาเลือกครูใหม่แล้วลองอีกครั้ง');
        moved.periods += r.rowCount;
        movedIds.push(...ids);
      } else if (it.kind === 'homeroom') {
        const cls = String(it.className || '').trim();
        const { rows: own } = await client.query(
          `SELECT id, level, room FROM timetable
            WHERE teacher_id=$1 AND term=$2 AND year=$3 AND ${HOMEROOM_SQL}`, [fromId, t, y]);
        const ids = own.filter(r => _classOf(r.level, r.room) === cls).map(r => r.id);
        if (!ids.length) throw new Error(`ไม่พบการเป็นครูที่ปรึกษา ${cls} ของครูเดิม`);
        const { rows: already } = await client.query(
          `SELECT level, room FROM timetable
            WHERE teacher_id=$1 AND term=$2 AND year=$3 AND ${HOMEROOM_SQL}`, [toId, t, y]);
        if (already.some(r => _classOf(r.level, r.room) === cls)) {
          // เป็นที่ปรึกษาร่วมห้องนี้อยู่แล้ว — ย้ายแถวไปจะได้โฮมรูมซ้อนสองชุด
          await client.query(`DELETE FROM timetable WHERE id = ANY($1::int[])`, [ids]);
        } else {
          await client.query(`UPDATE timetable SET teacher_id=$1 WHERE id = ANY($2::int[])`, [toId, ids]);
        }
        moved.homeroom++;
      } else if (it.kind === 'club') {
        const clubId = String(it.clubId || '').trim();
        const { rows: dup } = await client.query(
          `SELECT 1 FROM club_advisors WHERE club_id=$1 AND teacher_id=$2 AND term=$3 AND year=$4`,
          [clubId, toId, t, y]);
        const r = dup.length
          ? await client.query(
            `DELETE FROM club_advisors WHERE club_id=$1 AND teacher_id=$2 AND term=$3 AND year=$4`,
            [clubId, fromId, t, y])
          : await client.query(
            `UPDATE club_advisors SET teacher_id=$1, teacher_name=$2
              WHERE club_id=$3 AND teacher_id=$4 AND term=$5 AND year=$6`,
            [toId, names.get(toId), clubId, fromId, t, y]);
        if (!r.rowCount) throw new Error('ไม่พบชุมนุมที่ครูเดิมเป็นที่ปรึกษา');
        moved.clubs++;
      } else {
        throw new Error('รายการโอนไม่ถูกต้อง');
      }
    }

    // คาบชน: ครูที่รับต่อมีคาบอื่นวัน+คาบเดียวกันอยู่แล้ว · ยอมได้เมื่อแอดมินยืนยัน (allowClash)
    // เพราะการสับเปลี่ยนหลายคนอาจต้องผ่านจังหวะที่ชนก่อนไปแลกคาบต่อในแท็บแลกตารางสอน
    if (movedIds.length && !p.allowClash) {
      const clashes = await _clashes(client, movedIds);
      if (clashes.length) {
        const list = clashes.slice(0, 5).map(c =>
          `${c.teacher_name || c.teacher_id} วัน${c.day} คาบ ${c.period} (${c.cls} กับ ${c.other_cls})`).join(', ');
        throw new Error(`ครูที่รับต่อมีคาบชน ${clashes.length} คาบ: ${list}${clashes.length > 5 ? ' …' : ''}`);
      }
    }

    if (p.deactivate) {
      const { rows: left } = await client.query(
        `SELECT (SELECT COUNT(*) FROM timetable WHERE teacher_id=$1 AND term=$2 AND year=$3)::int AS tt,
                (SELECT COUNT(*) FROM club_advisors WHERE teacher_id=$1 AND term=$2 AND year=$3)::int AS clubs`,
        [fromId, t, y]);
      if (left[0].tt || left[0].clubs) {
        throw new Error(`ยังโอนไม่ครบ (เหลือ ${left[0].tt} คาบ, ${left[0].clubs} ชุมนุม) — ต้องโอนทุกรายการก่อนปิดบัญชี`);
      }
      const today = schoolToday();
      // คาบที่ครูคนนี้รับสอนแทนไว้ล่วงหน้า → กลับไปรอจัดให้แอดมินหาคนใหม่
      const r1 = await client.query(
        `UPDATE substitute_assignments SET sub_teacher_id=NULL, sub_teacher_name=NULL, status='รอจัด'
          WHERE sub_teacher_id=$1 AND date >= $2::date AND status IN ('จัดแล้ว','ยืนยันแล้ว')`,
        [fromId, today]);
      // คาบสอนแทนที่เกิดจากใบลาของครูคนนี้เอง — คาบเหล่านั้นตอนนี้มีครูคนใหม่สอนแล้ว
      const r2 = await client.query(
        `DELETE FROM substitute_assignments
          WHERE original_teacher_id=$1 AND date >= $2::date AND status='รอจัด'`, [fromId, today]);
      const r3 = await client.query(
        `UPDATE substitute_assignments SET status='ยกเลิก'
          WHERE original_teacher_id=$1 AND date >= $2::date AND status IN ('จัดแล้ว','ยืนยันแล้ว')
          RETURNING sub_teacher_id, date::text AS date, period, subject_code, subject_name, class`,
        [fromId, today]);
      cancelledSubs = r3.rows;
      subs.reopened = r1.rowCount;
      subs.cancelled = r2.rowCount + r3.rowCount;
      await client.query(`UPDATE users SET status=$1 WHERE username=$2`, [staffStatus.STAFF_LEFT, fromId]);
    }

    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }

  staffStatus.invalidate();
  await notifications.substituteCancelled(cancelledSubs, user?.id);
  cache.del(`clubs_${t}_${y}`);
  cache.delPrefix('all_users');
  const parts = [];
  if (moved.periods) parts.push(`${moved.periods} คาบ`);
  if (moved.homeroom) parts.push(`ครูที่ปรึกษา ${moved.homeroom} ห้อง`);
  if (moved.clubs) parts.push(`ชุมนุม ${moved.clubs} ชุมนุม`);
  let message = parts.length ? `โอนสำเร็จ ${parts.join(' · ')}` : 'บันทึกสำเร็จ';
  if (p.deactivate) message += ` · ปิดบัญชี ${fromName} แล้ว`;
  return { status: 'success', message, moved, subs };
}

module.exports = { getTeacherLoad, transferTeacherLoad };
