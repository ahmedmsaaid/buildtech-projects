/**
 * The tutoring-centre product: groups, the students in them, who attended
 * each lesson, and who has paid the month's fee.
 * A centre is an account (accounts.ts) plus the profile below; the two share one id.
 *
 * Fees are monthly and per group: a student in two groups owes two fees.
 * Whether a month is paid is read from the payments, never stored on its own.
 */
import { getAccountById, getAccountBySlug, type Account } from './accounts';
import { isUniqueViolation, newId, query } from './db';
import { queryFor } from './tenants';

export interface CenterProfile {
  address: string;
  phone: string;
  whatsapp: string;
  about: string;
  map_url: string;
}

/** A centre as the rest of the product uses it: the account and its profile together. */
export type Center = Account & CenterProfile;

const PROFILE_COLUMNS = 'address, phone, whatsapp, about, map_url';

async function asCenter(account: Account | null): Promise<Center | null> {
  if (account?.product !== 'center') return null;
  const [profile] = await queryFor<CenterProfile>(account.id, `select ${PROFILE_COLUMNS} from centers where id = $1`, [account.id]);
  return profile ? { ...account, ...profile } : null;
}

export async function getCenterBySlug(slug: string): Promise<Center | null> {
  return asCenter(await getAccountBySlug(slug));
}

export async function getCenterById(id: string): Promise<Center | null> {
  return asCenter(await getAccountById(id));
}

/** Turns a new account into a working centre: its profile and a first group to rename. */
export async function setUpCenter(accountId: string, phone: string): Promise<void> {
  await queryFor(accountId, 'insert into centers (id, phone, whatsapp) values ($1, $2, $2)', [accountId, phone]);
  await addGroup(accountId, { name: 'المجموعة الأولى', teacher: '', schedule: '', fee: 0 });
}

/** What a centre edits in its own settings: its name and its whole profile. */
export type CenterDetails = { name: string } & CenterProfile;

export async function updateCenterDetails(centerId: string, details: CenterDetails): Promise<void> {
  // The name belongs to the account; everything else is the centre's profile.
  await query('update accounts set name = $2 where id = $1', [centerId, details.name]);
  await queryFor(centerId, 'update centers set address = $2, phone = $3, whatsapp = $4, about = $5, map_url = $6 where id = $1', [
    centerId,
    details.address,
    details.phone,
    details.whatsapp,
    details.about,
    details.map_url,
  ]);
}

/** The month a day falls in, as 'YYYY-MM': what a fee is paid for. */
export const monthOf = (day: string): string => day.slice(0, 7);

const monthNames = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/** "ديسمبر 2026" from '2026-12'. */
export const formatMonth = (month: string): string => `${monthNames[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export interface Group {
  id: string;
  name: string;
  teacher: string;
  /** When it meets, as the centre writes it: "سبت وثلاثاء 5 مساءً". */
  schedule: string;
  /** The monthly fee in whole Egyptian pounds. 0 shows no price. */
  fee: number;
  sort_order: number;
  is_active: boolean;
  /** How many students are in it. */
  students: number;
}

export function getGroups(centerId: string, options: { includeRetired?: boolean } = {}): Promise<Group[]> {
  const activeOnly = options.includeRetired ? '' : 'and g.is_active';
  return queryFor<Group>(
    centerId,
    `select g.id, g.name, g.teacher, g.schedule, g.fee, g.sort_order, g.is_active,
       (select count(*)::int from center_enrollments e where e.group_id = g.id) as students
     from center_groups g where g.center_id = $1 ${activeOnly}
     order by g.is_active desc, g.sort_order, g.name`,
    [centerId],
  );
}

export async function addGroup(centerId: string, group: { name: string; teacher: string; schedule: string; fee: number }): Promise<void> {
  await queryFor(
    centerId,
    `insert into center_groups (id, center_id, name, teacher, schedule, fee, sort_order)
     values ($1, $2, $3, $4, $5, $6, (select coalesce(max(sort_order), 0) + 1 from center_groups where center_id = $2))`,
    [newId(), centerId, group.name, group.teacher, group.schedule, group.fee],
  );
}

export async function updateGroup(
  centerId: string,
  id: string,
  changes: { name: string; teacher: string; schedule: string; fee: number; is_active: boolean },
): Promise<void> {
  await queryFor(centerId, 'update center_groups set name = $3, teacher = $4, schedule = $5, fee = $6, is_active = $7 where center_id = $1 and id = $2', [
    centerId,
    id,
    changes.name,
    changes.teacher,
    changes.schedule,
    changes.fee,
    changes.is_active,
  ]);
}

// ---------------------------------------------------------------------------
// Students
// ---------------------------------------------------------------------------

export interface Student {
  id: string;
  /** A short number the centre and the family say out loud; counts up from 1 in each centre. */
  number: number;
  name: string;
  /** The student's own mobile, when they have one. */
  phone: string;
  /** Who the centre calls about attendance and fees. */
  parent_phone: string;
  note: string;
  joined_on: string;
  /** How many groups they are in. */
  groups: number;
}

const STUDENT_COLUMNS = `s.id, s.number, s.name, s.phone, s.parent_phone, s.note, s.joined_on,
  (select count(*)::int from center_enrollments e where e.student_id = s.id) as groups`;

/** Students matching a search by name, mobile or number, optionally of one group; by number. */
export function getStudents(centerId: string, options: { search?: string; groupId?: string } = {}): Promise<Student[]> {
  return queryFor<Student>(
    centerId,
    `select ${STUDENT_COLUMNS} from center_students s
     where s.center_id = $1
       and ($2 = '' or s.name ilike '%' || $2 || '%' or s.phone like '%' || $2 || '%' or s.parent_phone like '%' || $2 || '%' or s.number::text = $2)
       and ($3 = '' or exists (select 1 from center_enrollments e where e.student_id = s.id and e.group_id = $3))
     order by s.number
     limit 1000`,
    [centerId, options.search ?? '', options.groupId ?? ''],
  );
}

export async function getStudent(centerId: string, id: string): Promise<Student | null> {
  const [student] = await queryFor<Student>(centerId, `select ${STUDENT_COLUMNS} from center_students s where s.center_id = $1 and s.id = $2`, [centerId, id]);
  return student ?? null;
}

/** Adds a student with the next free number and returns their id. */
export async function addStudent(centerId: string, student: { name: string; phone: string; parentPhone: string }, today: string): Promise<string> {
  const id = newId();
  // Two desks adding at the same moment could pick the same number; the second simply tries again.
  for (let attempt = 0; ; attempt++) {
    try {
      await queryFor(
        centerId,
        `insert into center_students (id, center_id, number, name, phone, parent_phone, joined_on)
         values ($1, $2, (select coalesce(max(number), 0) + 1 from center_students where center_id = $2), $3, $4, $5, $6)`,
        [id, centerId, student.name, student.phone, student.parentPhone, today],
      );
      return id;
    } catch (error) {
      if (!isUniqueViolation(error) || attempt >= 4) throw error;
    }
  }
}

export async function updateStudent(centerId: string, id: string, changes: { name: string; phone: string; parentPhone: string; note: string }): Promise<void> {
  await queryFor(centerId, 'update center_students set name = $3, phone = $4, parent_phone = $5, note = $6 where center_id = $1 and id = $2', [
    centerId,
    id,
    changes.name,
    changes.phone,
    changes.parentPhone,
    changes.note,
  ]);
}

/** Puts a student in a group. Doing it twice changes nothing. False for a group that is not this centre's. */
export async function enroll(centerId: string, studentId: string, groupId: string): Promise<boolean> {
  const [group] = await queryFor(centerId, 'select 1 from center_groups where center_id = $1 and id = $2', [centerId, groupId]);
  if (!group) return false;
  await queryFor(centerId, 'insert into center_enrollments (center_id, group_id, student_id) values ($1, $2, $3) on conflict do nothing', [centerId, groupId, studentId]);
  return true;
}

/** Takes a student out of a group. What they attended and paid stays on record. */
export async function unenroll(centerId: string, studentId: string, groupId: string): Promise<void> {
  await queryFor(centerId, 'delete from center_enrollments where center_id = $1 and group_id = $2 and student_id = $3', [centerId, groupId, studentId]);
}

// ---------------------------------------------------------------------------
// Attendance
// ---------------------------------------------------------------------------

export interface SheetRow {
  student_id: string;
  number: number;
  name: string;
  parent_phone: string;
  /** True or false once the lesson was marked; null before. */
  present: boolean | null;
}

/** A group's students with how each was marked on a day. */
export function getSheet(centerId: string, groupId: string, day: string): Promise<SheetRow[]> {
  return queryFor<SheetRow>(
    centerId,
    `select s.id as student_id, s.number, s.name, s.parent_phone,
       (select a.present from center_attendance a where a.group_id = e.group_id and a.student_id = s.id and a.day = $3) as present
     from center_enrollments e join center_students s on s.id = e.student_id
     where e.center_id = $1 and e.group_id = $2
     order by s.number`,
    [centerId, groupId, day],
  );
}

/** Marks a whole lesson: everyone in the group is present or absent on that day. Marking again replaces the first marking. */
export async function markLesson(centerId: string, groupId: string, day: string, presentIds: Set<string>): Promise<number> {
  const sheet = await getSheet(centerId, groupId, day);
  for (const row of sheet) {
    await queryFor(
      centerId,
      `insert into center_attendance (center_id, group_id, student_id, day, present) values ($1, $2, $3, $4, $5)
       on conflict (group_id, student_id, day) do update set present = excluded.present`,
      [centerId, groupId, row.student_id, day, presentIds.has(row.student_id)],
    );
  }
  return sheet.length;
}

export interface AttendanceMark {
  day: string;
  group_name: string;
  present: boolean;
}

/** What a student attended and missed since a day, newest first. */
export function getStudentAttendance(centerId: string, studentId: string, sinceDay: string): Promise<AttendanceMark[]> {
  return queryFor<AttendanceMark>(
    centerId,
    `select a.day, g.name as group_name, a.present from center_attendance a join center_groups g on g.id = a.group_id
     where a.center_id = $1 and a.student_id = $2 and a.day >= $3 order by a.day desc, g.name`,
    [centerId, studentId, sinceDay],
  );
}

// ---------------------------------------------------------------------------
// Fees
// ---------------------------------------------------------------------------

export interface Due {
  student_id: string;
  number: number;
  student_name: string;
  parent_phone: string;
  group_id: string;
  group_name: string;
  fee: number;
  /** What was paid for this group this month so far. */
  paid: number;
}

/**
 * Every fee of a month: one row per student per group they are in, with what
 * has been paid towards it. Narrowed to one student when given.
 */
export function getDues(centerId: string, month: string, studentId = ''): Promise<Due[]> {
  return queryFor<Due>(
    centerId,
    `select s.id as student_id, s.number, s.name as student_name, s.parent_phone, g.id as group_id, g.name as group_name, g.fee,
       coalesce((select sum(p.amount) from center_payments p where p.student_id = s.id and p.group_id = g.id and p.month = $2), 0)::int as paid
     from center_enrollments e
       join center_students s on s.id = e.student_id
       join center_groups g on g.id = e.group_id
     where e.center_id = $1 and ($3 = '' or s.id = $3)
     order by g.sort_order, g.name, s.number`,
    [centerId, month, studentId],
  );
}

/** Records a payment towards one student's fee for one group and month. False for a group or student that is not this centre's. */
export async function recordFee(centerId: string, payment: { studentId: string; groupId: string; month: string; amount: number }, today: string): Promise<boolean> {
  const [known] = await queryFor(
    centerId,
    `select 1 from center_students s, center_groups g where s.center_id = $1 and g.center_id = $1 and s.id = $2 and g.id = $3`,
    [centerId, payment.studentId, payment.groupId],
  );
  if (!known || !/^\d{4}-\d{2}$/.test(payment.month)) return false;
  await queryFor(centerId, 'insert into center_payments (id, center_id, student_id, group_id, month, amount, paid_on) values ($1, $2, $3, $4, $5, $6, $7)', [
    newId(),
    centerId,
    payment.studentId,
    payment.groupId,
    payment.month,
    payment.amount,
    today,
  ]);
  return true;
}

export interface FeePayment {
  month: string;
  group_name: string;
  amount: number;
  paid_on: string;
}

/** Everything a student's family has paid, newest first. */
export function getStudentPayments(centerId: string, studentId: string): Promise<FeePayment[]> {
  return queryFor<FeePayment>(
    centerId,
    `select p.month, g.name as group_name, p.amount, p.paid_on from center_payments p join center_groups g on g.id = p.group_id
     where p.center_id = $1 and p.student_id = $2 order by p.paid_on desc, p.created_at desc limit 60`,
    [centerId, studentId],
  );
}

// ---------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------

export interface CenterReport {
  totals: { collected: number; joined: number; lessons: number; present: number; marked: number };
  perGroup: { group_name: string; marked: number; present: number }[];
  perDay: { day: string; present: number }[];
}

/** Figures for a range of days: fees collected, new students, lessons held and how well they were attended. */
export async function getCenterReport(centerId: string, fromDay: string, toDay: string): Promise<CenterReport> {
  const range = [centerId, fromDay, toDay];
  const [money] = await queryFor<{ collected: number }>(
    centerId,
    'select coalesce(sum(amount), 0)::int as collected from center_payments where center_id = $1 and paid_on between $2 and $3',
    range,
  );
  const [joined] = await queryFor<{ joined: number }>(centerId, 'select count(*)::int as joined from center_students where center_id = $1 and joined_on between $2 and $3', range);
  const [marks] = await queryFor<{ lessons: number; present: number; marked: number }>(
    centerId,
    `select count(distinct (group_id, day))::int as lessons, count(*) filter (where present)::int as present, count(*)::int as marked
     from center_attendance where center_id = $1 and day between $2 and $3`,
    range,
  );
  const perGroup = await queryFor<CenterReport['perGroup'][number]>(
    centerId,
    `select g.name as group_name, count(*)::int as marked, count(*) filter (where a.present)::int as present
     from center_attendance a join center_groups g on g.id = a.group_id
     where a.center_id = $1 and a.day between $2 and $3 group by g.name order by g.name`,
    range,
  );
  const perDay = await queryFor<CenterReport['perDay'][number]>(
    centerId,
    'select day, count(*) filter (where present)::int as present from center_attendance where center_id = $1 and day between $2 and $3 group by day order by day',
    range,
  );
  return { totals: { collected: money.collected, joined: joined.joined, ...marks }, perGroup, perDay };
}

/** How much a centre is being used, for the platform owner. */
export async function getCenterUsage(centerId: string, since: string): Promise<{ label: string; value: string }[]> {
  const [students] = await queryFor<{ total: number }>(centerId, 'select count(*)::int as total from center_students where center_id = $1', [centerId]);
  const [lessons] = await queryFor<{ total: number }>(
    centerId,
    'select count(distinct (group_id, day))::int as total from center_attendance where center_id = $1 and day >= $2',
    [centerId, since],
  );
  const [money] = await queryFor<{ total: number }>(centerId, 'select coalesce(sum(amount), 0)::int as total from center_payments where center_id = $1 and paid_on >= $2', [
    centerId,
    since,
  ]);
  return [
    { label: 'طالب', value: String(students.total) },
    { label: 'حصة في 30 يوم', value: String(lessons.total) },
    { label: 'مصاريف 30 يوم (ج)', value: String(money.total) },
  ];
}

/** The students a parent's mobile is on file for (or the student's own), for the lookup on the centre's public page. */
export function getChildren(centerId: string, mobile: string): Promise<Student[]> {
  return queryFor<Student>(centerId, `select ${STUDENT_COLUMNS} from center_students s where s.center_id = $1 and (s.parent_phone = $2 or s.phone = $2) order by s.number limit 6`, [
    centerId,
    mobile,
  ]);
}
