const { query } = require('../lib/db');
const { isManagement } = require('../lib/permissions');
const { isHomeroomSubject } = require('../lib/subjectGroup');
const { MAX_SUBSTITUTE_PER_DAY } = require('./substitutePolicy');
const { schoolToday } = require('../lib/schoolDate');
const notifications = require('./notifications');

async function saveLeaveRequest([requestData], user) {
  const r = requestData || {};
  const { rows } = await query(
    `INSERT INTO leave_records(teacher_id,staff_name,type,start_date,end_date,days,reason,status,year)
     VALUES($1,$2,$3,$4,$5,$6,$7,'รอพิจารณา',$8)
     RETURNING id, teacher_id, staff_name, type, start_date::text, end_date::text`,
    [
      String(user?.id || r.teacherId || r.teacher_id || ''),
      r.staffName || r.staff_name || '',
      r.type || 'ลาป่วย',
      r.startDate || r.start_date,
      r.endDate || r.end_date,
      r.days || 1,
      r.reason || '',
      r.year || '',
    ]
  );
  await notifications.leaveRequested(rows[0], user?.id);
  return { status: 'success', message: 'ส่งคำขอลาสำเร็จ', id: rows[0].id };
}

// แอดมินบันทึกการลาแทนครู — teacher_id มาจาก payload (ไม่ใช่ JWT เหมือน saveLeaveRequest)
// จึงต้องเป็น MANAGEMENT_ONLY และต้องยืนยันว่า username นั้นมีจริงก่อนเขียน
// status เลือกได้: อนุมัติทันที (แอดมินคือผู้พิจารณาอยู่แล้ว) หรือส่งเข้าคิวรอพิจารณา
async function adminCreateLeave([data], user) {
  const d = data || {};
  const teacherId = String(d.teacherId || '').trim();
  if (!teacherId) throw new Error('กรุณาเลือกครู');
  if (!d.startDate || !d.endDate) throw new Error('กรุณาระบุวันที่เริ่มและวันที่สิ้นสุด');
  if (String(d.endDate) < String(d.startDate)) throw new Error('วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');

  const { rows: uRows } = await query(
    `SELECT username, full_name FROM users WHERE LOWER(username)=LOWER($1)`, [teacherId]
  );
  if (!uRows.length) throw new Error('ไม่พบผู้ใช้นี้ในระบบ');

  const approved = d.status !== LEAVE_PENDING;
  const { rows: setting } = await query(
    `SELECT value2 FROM system_settings WHERE key='Active' AND subkey='Term' LIMIT 1`
  );
  const year = d.year || (setting[0] ? setting[0].value2 : '');

  const { rows } = await query(
    `INSERT INTO leave_records(teacher_id,staff_name,type,start_date,end_date,days,reason,status,year,reviewed_by,admin_comment)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING id, teacher_id, type, start_date::text, end_date::text, status, admin_comment`,
    [
      uRows[0].username,
      uRows[0].full_name || '',
      d.type || 'ลาป่วย',
      d.startDate,
      d.endDate,
      parseFloat(d.days) || 1,
      d.reason || '',
      approved ? LEAVE_APPROVED : LEAVE_PENDING,
      year,
      approved ? String(user?.id || '') : null,
      d.comment || '',
    ]
  );
  if (approved) await notifications.leaveReviewed(rows[0], user?.id);
  return {
    status: 'success',
    message: approved ? 'บันทึกการลาสำเร็จ (อนุมัติแล้ว)' : 'บันทึกการลาสำเร็จ (รอพิจารณา)',
    id: rows[0].id,
    teacherId: uRows[0].username,
    approved,
  };
}

// สถานะใบลามี 3 ค่าเท่านั้น — ต้องตรงกับที่ frontend กรอง (leaveTabPending/Approved/Rejected)
const LEAVE_PENDING  = 'รอพิจารณา';
const LEAVE_APPROVED = 'อนุมัติ';
const LEAVE_REJECTED = 'ปฏิเสธ';

async function _setLeaveStatus(leaveId, status, comment, user) {
  // old = สถานะก่อนเขียน — กดซ้ำด้วยผลเดิมต้องไม่แจ้งครูซ้ำ
  const { rows } = await query(
    `UPDATE leave_records l SET status=$1, reviewed_by=$2, admin_comment=$3
       FROM (SELECT id, status FROM leave_records WHERE id=$4 FOR UPDATE) old
      WHERE l.id=old.id
      RETURNING old.status AS old_status, l.teacher_id, l.type, l.start_date::text, l.end_date::text,
                l.status, l.admin_comment`,
    [status, String(user?.id || ''), comment || '', leaveId]
  );
  if (!rows.length) throw new Error('ไม่พบใบลานี้');
  if (rows[0].old_status !== status) await notifications.leaveReviewed(rows[0], user?.id);
  return { status: 'success', message: 'บันทึกสำเร็จ' };
}

async function approveLeave([leaveId, /* reviewedByName — ignored, JWT user.id used instead */, comment], user) {
  return _setLeaveStatus(leaveId, LEAVE_APPROVED, comment, user);
}

// เดิมเขียน 'ไม่อนุมัติ' ซึ่งไม่มีที่ไหนอ่าน — ใบลาจะค้างแสดงเป็น "รอพิจารณา" ตลอดไป
async function rejectLeave([leaveId, /* reviewedByName — ignored, JWT user.id used instead */, comment], user) {
  return _setLeaveStatus(leaveId, LEAVE_REJECTED, comment, user);
}

async function saveSubstituteAssignment([assignData], user) {
  const a = assignData || {};
  // assigned_by is an audit field — take it from the JWT, not the payload
  const assignedBy = isManagement(user) ? (a.assignedBy || String(user?.id || '')) : String(user?.id || '');
  const { rows } = await query(
    `INSERT INTO substitute_assignments(leave_id,date,period,day_of_week,original_teacher_id,original_teacher_name,sub_teacher_id,sub_teacher_name,subject_code,subject_name,class,room,status,assigned_by,note)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'จัดแล้ว',$13,$14)
     RETURNING id, sub_teacher_id, date::text AS date, period, subject_code, subject_name, class`,
    [
      a.leaveId || null,
      a.date, a.period || '', a.dayOfWeek || '',
      a.originalTeacherId || '', a.originalTeacherName || '',
      a.subTeacherId || '', a.subTeacherName || '',
      a.subjectCode || '', a.subjectName || '',
      a.class || '', a.room || '',
      assignedBy, a.note || '',
    ]
  );
  await notifications.substituteAssigned(rows, user?.id);
  return { status: 'success', message: 'บันทึกการจัดสอนแทนสำเร็จ', id: rows[0].id };
}

// Only the teacher actually assigned to cover the slot may confirm it.
async function confirmSubstitute([subId], user) {
  const { rowCount } = await query(
    isManagement(user)
      ? `UPDATE substitute_assignments SET status='ยืนยันแล้ว' WHERE id=$1`
      : `UPDATE substitute_assignments SET status='ยืนยันแล้ว' WHERE id=$1 AND LOWER(sub_teacher_id)=LOWER($2)`,
    isManagement(user) ? [subId] : [subId, String(user?.id || '')]
  );
  if (rowCount === 0) throw new Error('ไม่มีสิทธิ์ยืนยันการสอนแทนนี้');
  return { status: 'success', message: 'บันทึกสำเร็จ' };
}

async function reviewLeave([leaveId, status, comment], user) {
  await _setLeaveStatus(leaveId, status === LEAVE_APPROVED ? LEAVE_APPROVED : LEAVE_REJECTED, comment, user);
  return { status: 'success', message: 'บันทึกการพิจารณาสำเร็จ' };
}

// ครูที่ติดคาบอยู่แล้วต้องจัดไม่ได้ — เดิม UPDATE ตรง ๆ เลยจัดซ้อนได้เงียบ ๆ
// (getAvailableSubstitutes กรองให้บนหน้าจอแล้ว แต่ assignmentId/subTeacherId มาจาก client)
async function _assertSubstituteFree(assignmentId, subTeacherId) {
  const { rows: aRows } = await query(
    `SELECT date::text AS date, period, day_of_week, original_teacher_id
       FROM substitute_assignments WHERE id=$1`, [assignmentId]
  );
  if (!aRows.length) throw new Error('ไม่พบคาบสอนแทนนี้');
  const a = aRows[0];
  if (String(a.original_teacher_id) === String(subTeacherId)) {
    throw new Error('ครูคนนี้คือครูเจ้าของคาบ จัดให้สอนแทนตัวเองไม่ได้');
  }

  const { rows: setting } = await query(
    `SELECT value1, value2 FROM system_settings WHERE key='Active' AND subkey='Term' LIMIT 1`
  );
  const term = setting[0] ? setting[0].value1 : '1';
  const year = setting[0] ? setting[0].value2 : '2569';

  const { rows: own } = await query(
    `SELECT subject_code FROM timetable
      WHERE teacher_id=$1 AND day=$2 AND period=$3 AND term=$4 AND year=$5 LIMIT 1`,
    [subTeacherId, a.day_of_week || '', String(a.period), term, year]
  );
  if (own.length) throw new Error(`ครูคนนี้มีคาบสอนของตัวเองอยู่แล้ว (${own[0].subject_code}) คาบ ${a.period}`);

  const { rows: dup } = await query(
    `SELECT 1 FROM substitute_assignments
      WHERE date=$1 AND period=$2 AND sub_teacher_id=$3 AND status<>'ยกเลิก' AND id<>$4 LIMIT 1`,
    [a.date, String(a.period), subTeacherId, assignmentId]
  );
  if (dup.length) throw new Error(`ครูคนนี้ถูกจัดสอนแทนคาบ ${a.period} ของวันนี้ไปแล้ว`);

  const { rows: leaveRows } = await query(
    `SELECT 1 FROM leave_records
      WHERE teacher_id=$1 AND status='อนุมัติ'
        AND start_date <= $2::date AND end_date >= $2::date
      LIMIT 1`,
    [subTeacherId, a.date]
  );
  if (leaveRows.length) throw new Error('ครูคนนี้ลาวันนี้ จัดให้สอนแทนไม่ได้');

  const { rows: dayLoad } = await query(
    `SELECT COUNT(*)::int AS n FROM substitute_assignments
      WHERE date=$1::date AND sub_teacher_id=$2 AND status<>'ยกเลิก' AND id<>$3`,
    [a.date, subTeacherId, assignmentId]
  );
  if (Number(dayLoad[0]?.n || 0) >= MAX_SUBSTITUTE_PER_DAY) {
    throw new Error(`ครูคนนี้ครบโควตาสอนแทนวันละ ${MAX_SUBSTITUTE_PER_DAY} คาบแล้ว`);
  }
}

// ครูที่ถูกจัดไว้ก่อนเขียนทับ (NULL ถ้าคาบยังไม่ได้จัดหรือยกเลิกไปแล้ว) — ใช้แจ้งคนที่ถูกถอดออก
const OLD_SUB_FROM = `FROM (SELECT id, CASE WHEN status IN ('จัดแล้ว','ยืนยันแล้ว') THEN sub_teacher_id END AS old_sub_teacher_id
             FROM substitute_assignments`;
const OLD_SUB_RETURNING = `old.old_sub_teacher_id, s.sub_teacher_id, s.date::text AS date, s.period,
               s.subject_code, s.subject_name, s.class`;

async function assignSubstitute([assignmentId, subTeacherId, note, /* assignedByName — ignored, JWT user.id used instead */], user) {
  if (!subTeacherId) throw new Error('ยังไม่ได้เลือกครูสอนแทน');
  await _assertSubstituteFree(assignmentId, subTeacherId);
  const { rows } = await query(`SELECT full_name FROM users WHERE username=$1`, [subTeacherId]);
  const subTeacherName = rows[0] ? rows[0].full_name : '';
  const { rows: done } = await query(
    `UPDATE substitute_assignments s
     SET sub_teacher_id=$1, sub_teacher_name=$2, status='จัดแล้ว',
         assigned_by=$3, note=$4, assigned_at=NOW()
     ${OLD_SUB_FROM} WHERE id=$5 FOR UPDATE) old
     WHERE s.id=old.id
     RETURNING ${OLD_SUB_RETURNING}`,
    [subTeacherId, subTeacherName, String(user?.id || ''), note || '', assignmentId]
  );
  const s = done[0];
  if (s && String(s.old_sub_teacher_id || '').toLowerCase() !== String(subTeacherId).toLowerCase()) {
    await notifications.substituteCancelled([{ ...s, sub_teacher_id: s.old_sub_teacher_id }], user?.id);
    await notifications.substituteAssigned([s], user?.id);
  }
  return { status: 'success', message: 'จัดสอนแทนสำเร็จ' };
}

async function unassignSubstitute([assignmentId], user) {
  const { rows } = await query(
    `UPDATE substitute_assignments s
     SET sub_teacher_id=NULL, sub_teacher_name=NULL, status='รอจัด',
         assigned_by=NULL, note=NULL, assigned_at=NULL
     ${OLD_SUB_FROM} WHERE id=$1 FOR UPDATE) old
     WHERE s.id=old.id
     RETURNING ${OLD_SUB_RETURNING}`,
    [assignmentId]
  );
  await notifications.substituteCancelled(rows.map(r => ({ ...r, sub_teacher_id: r.old_sub_teacher_id })), user?.id);
  return { status: 'success', message: 'ยกเลิกการจัดแล้ว' };
}

// ลบคาบสอนแทนทิ้ง — ใช้กับคาบที่ยัง 'รอจัด' เท่านั้น (คาบที่ generate มาเกิน เช่น
// วันที่ครูมาสอนเองอยู่แล้ว) คาบที่จัดครูไปแล้วต้อง unassignSubstitute ก่อน
// ไม่งั้นครูสอนแทนที่รู้ตัวแล้วจะเห็นแถวหายเฉย ๆ โดยไม่รู้ว่าถูกยกเลิก
async function deleteSubstituteAssignment([assignmentId]) {
  const { rows } = await query(
    `SELECT status FROM substitute_assignments WHERE id=$1`, [assignmentId]
  );
  if (!rows.length) throw new Error('ไม่พบคาบสอนแทนนี้');
  if (rows[0].status !== 'รอจัด') {
    throw new Error('ลบได้เฉพาะคาบที่ยังรอจัด — กรุณายกเลิกการจัดก่อน');
  }
  await query(`DELETE FROM substitute_assignments WHERE id=$1 AND status='รอจัด'`, [assignmentId]);
  return { status: 'success', message: 'ลบคาบสอนแทนแล้ว' };
}

// Throws unless the JWT user owns this leave record (admin bypasses).
async function _assertOwnsLeave(user, leaveId) {
  if (isManagement(user)) return;
  const { rows } = await query(
    `SELECT 1 FROM leave_records WHERE id=$1 AND LOWER(teacher_id)=LOWER($2)`,
    [leaveId, String(user?.id || '')]
  );
  if (rows.length === 0) throw new Error('ไม่มีสิทธิ์แก้ไขใบลานี้');
}

async function updateLeave([leaveId, data], user) {
  await _assertOwnsLeave(user, leaveId);
  const d = data || {};
  await query(
    `UPDATE leave_records SET type=$1, start_date=$2, end_date=$3, days=$4, reason=$5 WHERE id=$6`,
    [d.type || 'ลาป่วย', d.startDate, d.endDate, parseFloat(d.days) || 1, d.reason || '', leaveId]
  );
  return { status: 'success', message: 'แก้ไขสำเร็จ' };
}

// ลบใบลาแล้วคาบสอนแทนที่ผูกอยู่ต้องไม่ค้าง — FK ไม่มี ON DELETE ตอนแรก DELETE เลยพังทั้งคำสั่ง
// คาบที่ยังไม่ได้จัด = ทิ้งได้เลย, คาบที่จัดครูไปแล้ว = ตั้งเป็น 'ยกเลิก' ไม่ลบ
// เพราะครูสอนแทนอาจรู้ตัวแล้ว ต้องเห็นว่าถูกยกเลิกในแท็บ "ยกเลิก"
async function deleteLeave([leaveId], user) {
  await _assertOwnsLeave(user, leaveId);
  const { pool } = require('../lib/db');
  const client = await pool.connect();
  let cancelledRows = [];
  try {
    await client.query('BEGIN');
    await client.query(`DELETE FROM substitute_assignments WHERE leave_id=$1 AND status='รอจัด'`, [leaveId]);
    // แถวที่ยกเลิกไปก่อนแล้วไม่ต้องแจ้งซ้ำ จึงต้องรู้สถานะก่อนเขียน
    ({ rows: cancelledRows } = await client.query(
      `UPDATE substitute_assignments s SET status='ยกเลิก', leave_id=NULL
       ${OLD_SUB_FROM} WHERE leave_id=$1 FOR UPDATE) old
       WHERE s.id=old.id
       RETURNING ${OLD_SUB_RETURNING}`, [leaveId]
    ));
    await client.query(`DELETE FROM leave_records WHERE id=$1`, [leaveId]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  const cancelled = cancelledRows.length;
  const today = schoolToday();
  await notifications.substituteCancelled(
    cancelledRows.filter(r => r.date >= today).map(r => ({ ...r, sub_teacher_id: r.old_sub_teacher_id })), user?.id);
  return {
    status: 'success',
    message: cancelled ? `ลบสำเร็จ (ยกเลิกคาบสอนแทนที่จัดไว้แล้ว ${cancelled} คาบ)` : 'ลบสำเร็จ',
  };
}

async function manualCreateAffected([teacherId, startDate, endDate, leaveId]) {
  const { rows: settingRows } = await query(
    `SELECT value1, value2 FROM system_settings WHERE key='Active' AND subkey='Term' LIMIT 1`
  );
  const term = settingRows[0] ? settingRows[0].value1 : '1';
  const year = settingRows[0] ? settingRows[0].value2 : '2569';

  const { rows: timetable } = await query(
    `SELECT day, period, subject_code, subject_name,
            level||'/'||room as class_name, room, full_name as teacher_name
     FROM timetable t
     JOIN users u ON u.username=t.teacher_id
     WHERE t.teacher_id=$1 AND t.term=$2 AND t.year=$3`,
    [teacherId, term, year]
  );
  if (!timetable.length) return { status: 'success', message: 'ไม่พบตารางสอน', created: 0 };

  // คาบโฮมรูมไม่ต้องจัดครูสอนแทน — ทุกห้องมีครูที่ปรึกษา 2 คน อีกคนดูแลแทนอยู่แล้ว
  const teachingRows = timetable.filter(t => !isHomeroomSubject(t.subject_code));
  if (!teachingRows.length) return { status: 'success', message: 'มีแต่คาบโฮมรูม ไม่ต้องจัดสอนแทน', created: 0 };

  const DAYS = ['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัสบดี','ศุกร์','เสาร์'];

  // Collect all (date, period, timetable-row) candidates first
  const candidates = [];
  const start = new Date(startDate);
  const end   = new Date(endDate);
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const dayName = DAYS[d.getDay()];
    const dateStr = d.toISOString().slice(0, 10);
    for (const tt of teachingRows.filter(t => t.day === dayName)) {
      candidates.push({ dateStr, period: tt.period, dayName, tt });
    }
  }
  if (!candidates.length) return { status: 'success', message: 'สร้าง 0 คาบ', created: 0 };

  // Batch-check which (date, period) already exist
  const dates   = candidates.map(c => c.dateStr);
  const periods = candidates.map(c => c.period);
  const { rows: existing } = await query(
    `SELECT date::text, period FROM substitute_assignments
     WHERE original_teacher_id=$1 AND date=ANY($2::date[]) AND period=ANY($3)`,
    [teacherId, [...new Set(dates)], [...new Set(periods)]]
  );
  const existSet = new Set(existing.map(r => `${r.date}|${r.period}`));

  // Batch insert missing ones
  const toInsert = candidates.filter(c => !existSet.has(`${c.dateStr}|${c.period}`));
  if (!toInsert.length) return { status: 'success', message: 'สร้าง 0 คาบ', created: 0 };

  const { pool } = require('../lib/db');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const { dateStr, period, dayName, tt } of toInsert) {
      // leave_id ต้องผูกไว้ ไม่งั้นหน้าจัดสอนแทนไม่รู้ว่าครูลาอะไร (leaveType ว่างทุกแถว)
      await client.query(
        `INSERT INTO substitute_assignments
         (leave_id,date,period,day_of_week,original_teacher_id,original_teacher_name,
          subject_code,subject_name,class,room,status)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'รอจัด')`,
        [leaveId || null, dateStr, period, dayName, teacherId, tt.teacher_name || '',
         tt.subject_code, tt.subject_name, tt.class_name, tt.room]
      );
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  return { status: 'success', message: `สร้าง ${toInsert.length} คาบ`, created: toInsert.length };
}

module.exports = {
  saveLeaveRequest, adminCreateLeave, approveLeave, rejectLeave, reviewLeave,
  updateLeave, deleteLeave,
  assignSubstitute, unassignSubstitute, manualCreateAffected,
  saveSubstituteAssignment, confirmSubstitute, deleteSubstituteAssignment,
  // functions/substituteAuto.js ใช้ต่อ — ห้ามคัดลอก logic ไปอีกชุด ไม่งั้นสองที่จะ drift
  _assertSubstituteFree,
};
