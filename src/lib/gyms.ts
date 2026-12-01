/**
 * The gym product: members, the subscriptions they pay for, and their visits.
 * A gym is an account (accounts.ts) plus the profile below; the two share one id.
 *
 * A member's standing is never stored. It is read from their subscriptions:
 * the one that ends last says until when they may come in.
 */
import { getAccountById, getAccountBySlug, type Account } from './accounts';
import { isUniqueViolation, newId, query } from './db';
import { queryFor } from './tenants';
import { addDays, daysBetween } from './time';

export interface GymProfile {
  address: string;
  phone: string;
  whatsapp: string;
  about: string;
  map_url: string;
  /** Opening hours as the gym writes them, e.g. "يومياً من 7 الصبح لـ 12 بالليل". */
  hours_note: string;
}

/** A gym as the rest of the product uses it: the account and its profile together. */
export type Gym = Account & GymProfile;

const PROFILE_COLUMNS = 'address, phone, whatsapp, about, map_url, hours_note';

async function asGym(account: Account | null): Promise<Gym | null> {
  if (account?.product !== 'gym') return null;
  const [profile] = await queryFor<GymProfile>(account.id, `select ${PROFILE_COLUMNS} from gyms where id = $1`, [account.id]);
  return profile ? { ...account, ...profile } : null;
}

export async function getGymBySlug(slug: string): Promise<Gym | null> {
  return asGym(await getAccountBySlug(slug));
}

export async function getGymById(id: string): Promise<Gym | null> {
  return asGym(await getAccountById(id));
}

/**
 * Turns a new account into a working gym: its profile and the three
 * subscriptions most gyms sell. The gym sets its own prices afterwards.
 */
export async function setUpGym(accountId: string, phone: string): Promise<void> {
  await queryFor(accountId, 'insert into gyms (id, phone, whatsapp) values ($1, $2, $2)', [accountId, phone]);
  await addPlan(accountId, { name: 'شهر', days: 30, price: 0 });
  await addPlan(accountId, { name: '3 شهور', days: 90, price: 0 });
  await addPlan(accountId, { name: 'سنة', days: 365, price: 0 });
}

/** What a gym edits in its own settings: its name and its whole profile. */
export type GymDetails = { name: string } & GymProfile;

export async function updateGymDetails(gymId: string, details: GymDetails): Promise<void> {
  // The name belongs to the account; everything else is the gym's profile.
  await query('update accounts set name = $2 where id = $1', [gymId, details.name]);
  await queryFor(gymId, 'update gyms set address = $2, phone = $3, whatsapp = $4, about = $5, map_url = $6, hours_note = $7 where id = $1', [
    gymId,
    details.address,
    details.phone,
    details.whatsapp,
    details.about,
    details.map_url,
    details.hours_note,
  ]);
}

// ---------------------------------------------------------------------------
// Subscriptions on sale
// ---------------------------------------------------------------------------

export interface GymPlan {
  id: string;
  name: string;
  /** How many days one payment covers. */
  days: number;
  /** Whole Egyptian pounds. 0 shows no price. */
  price: number;
  sort_order: number;
  is_active: boolean;
}

export function getPlans(gymId: string, options: { includeRetired?: boolean } = {}): Promise<GymPlan[]> {
  const activeOnly = options.includeRetired ? '' : 'and is_active';
  return queryFor<GymPlan>(gymId, `select id, name, days, price, sort_order, is_active from gym_plans where gym_id = $1 ${activeOnly} order by is_active desc, sort_order, days`, [
    gymId,
  ]);
}

export async function addPlan(gymId: string, plan: { name: string; days: number; price: number }): Promise<void> {
  await queryFor(
    gymId,
    `insert into gym_plans (id, gym_id, name, days, price, sort_order)
     values ($1, $2, $3, $4, $5, (select coalesce(max(sort_order), 0) + 1 from gym_plans where gym_id = $2))`,
    [newId(), gymId, plan.name, plan.days, plan.price],
  );
}

export async function updatePlan(gymId: string, id: string, changes: { name: string; days: number; price: number; is_active: boolean }): Promise<void> {
  await queryFor(gymId, 'update gym_plans set name = $3, days = $4, price = $5, is_active = $6 where gym_id = $1 and id = $2', [
    gymId,
    id,
    changes.name,
    changes.days,
    changes.price,
    changes.is_active,
  ]);
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

export interface Member {
  id: string;
  /** A short number the desk and the member say out loud; counts up from 1 in each gym. */
  number: number;
  name: string;
  phone: string;
  note: string;
  joined_on: string;
  /** The last day they may come in, or null if they never subscribed. */
  ends_on: string | null;
  last_visit: string | null;
}

export type Standing = 'active' | 'expiring' | 'expired' | 'none';

export const standingLabels: Record<Standing, string> = {
  active: 'ساري',
  expiring: 'قرّب ينتهي',
  expired: 'منتهي',
  none: 'من غير اشتراك',
};

/** Badge colors reuse the status ones: green for fine, amber for soon, red for a problem. */
export const standingTone: Record<Standing, string> = { active: 'done', expiring: 'arrived', expired: 'no_show', none: 'cancelled' };

/** A week or less left counts as "expiring": the time to ask about renewing. */
const EXPIRING_DAYS = 7;

export function standingOf(member: Pick<Member, 'ends_on'>, today: string): Standing {
  if (!member.ends_on) return 'none';
  if (member.ends_on < today) return 'expired';
  return daysBetween(today, member.ends_on) <= EXPIRING_DAYS ? 'expiring' : 'active';
}

/** Days left including today, or 0 once the subscription has ended. */
export function daysLeft(member: Pick<Member, 'ends_on'>, today: string): number {
  return member.ends_on && member.ends_on >= today ? daysBetween(today, member.ends_on) + 1 : 0;
}

const MEMBER_COLUMNS = `m.id, m.number, m.name, m.phone, m.note, m.joined_on,
  (select max(s.ends_on) from gym_memberships s where s.member_id = m.id) as ends_on,
  (select max(v.day) from gym_visits v where v.member_id = m.id) as last_visit`;

/** Every member matching a search by name, phone or number; the ones ending soonest first. */
export function getMembers(gymId: string, search = ''): Promise<Member[]> {
  return queryFor<Member>(
    gymId,
    `select ${MEMBER_COLUMNS} from gym_members m
     where m.gym_id = $1 and ($2 = '' or m.name ilike '%' || $2 || '%' or m.phone like '%' || $2 || '%' or m.number::text = $2)
     order by ends_on nulls last, m.number
     limit 500`,
    [gymId, search],
  );
}

export async function getMember(gymId: string, id: string): Promise<Member | null> {
  const [member] = await queryFor<Member>(gymId, `select ${MEMBER_COLUMNS} from gym_members m where m.gym_id = $1 and m.id = $2`, [gymId, id]);
  return member ?? null;
}

/** Finds one member by what the desk typed: their number, or their mobile. */
export async function findMember(gymId: string, typed: string): Promise<Member | null> {
  const key = typed.trim();
  if (!/^\d{1,11}$/.test(key)) return null;
  const [member] = await queryFor<Member>(
    gymId,
    `select ${MEMBER_COLUMNS} from gym_members m where m.gym_id = $1 and (m.phone = $2 or m.number::text = $2) order by (m.phone = $2) desc limit 1`,
    [gymId, key],
  );
  return member ?? null;
}

export type AddMemberResult = { ok: true; id: string } | { ok: false; reason: 'phone_taken' };

/** Adds a member with the next free number. A mobile can belong to one member only. */
export async function addMember(gymId: string, member: { name: string; phone: string }, today: string): Promise<AddMemberResult> {
  const id = newId();
  // Two desks adding at the same moment could pick the same number; the second simply tries again.
  for (let attempt = 0; ; attempt++) {
    try {
      await queryFor(
        gymId,
        `insert into gym_members (id, gym_id, number, name, phone, joined_on)
         values ($1, $2, (select coalesce(max(number), 0) + 1 from gym_members where gym_id = $2), $3, $4, $5)`,
        [id, gymId, member.name, member.phone, today],
      );
      return { ok: true, id };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const [same] = await queryFor(gymId, 'select 1 from gym_members where gym_id = $1 and phone = $2', [gymId, member.phone]);
      if (same) return { ok: false, reason: 'phone_taken' };
      if (attempt >= 4) throw error;
    }
  }
}

export async function updateMember(gymId: string, id: string, changes: { name: string; note: string }): Promise<void> {
  await queryFor(gymId, 'update gym_members set name = $3, note = $4 where gym_id = $1 and id = $2', [gymId, id, changes.name, changes.note]);
}

// ---------------------------------------------------------------------------
// Subscriptions bought
// ---------------------------------------------------------------------------

export interface Membership {
  id: string;
  plan_name: string;
  price: number;
  paid: number;
  starts_on: string;
  ends_on: string;
}

export function getMemberships(gymId: string, memberId: string): Promise<Membership[]> {
  return queryFor<Membership>(
    gymId,
    'select id, plan_name, price, paid, starts_on, ends_on from gym_memberships where gym_id = $1 and member_id = $2 order by starts_on desc, created_at desc',
    [gymId, memberId],
  );
}

/**
 * Sells a member a subscription. It starts the day after their current one
 * ends, or today if they have none running, so renewing early loses nothing.
 * Returns the last day it covers, or null for a plan that is not on sale.
 */
export async function subscribe(gymId: string, member: Member, planId: string, paid: number | null, today: string): Promise<string | null> {
  const plan = (await getPlans(gymId)).find((candidate) => candidate.id === planId);
  if (!plan) return null;

  const startsOn = member.ends_on && member.ends_on >= today ? addDays(member.ends_on, 1) : today;
  const endsOn = addDays(startsOn, plan.days - 1);
  await queryFor(
    gymId,
    `insert into gym_memberships (id, gym_id, member_id, plan_name, price, paid, starts_on, ends_on, paid_on)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [newId(), gymId, member.id, plan.name, plan.price, paid ?? plan.price, startsOn, endsOn, today],
  );
  return endsOn;
}

// ---------------------------------------------------------------------------
// Visits
// ---------------------------------------------------------------------------

export type CheckIn = { ok: true; repeated: boolean } | { ok: false; reason: 'expired' | 'none' };

/** Records that a member came in today. Only someone with a running subscription gets in; a second visit the same day is not counted twice. */
export async function checkIn(gymId: string, member: Member, today: string): Promise<CheckIn> {
  const standing = standingOf(member, today);
  if (standing === 'none' || standing === 'expired') return { ok: false, reason: standing };

  const added = await queryFor<{ day: string }>(
    gymId,
    'insert into gym_visits (gym_id, member_id, day) values ($1, $2, $3) on conflict (member_id, day) do nothing returning day',
    [gymId, member.id, today],
  );
  return { ok: true, repeated: added.length === 0 };
}

export interface Visit {
  member_id: string;
  number: number;
  name: string;
  at: string | Date;
}

/** Who came in on a day, latest first. */
export function getVisitsOn(gymId: string, day: string): Promise<Visit[]> {
  return queryFor<Visit>(
    gymId,
    `select v.member_id, m.number, m.name, v.at from gym_visits v join gym_members m on m.id = v.member_id
     where v.gym_id = $1 and v.day = $2 order by v.at desc`,
    [gymId, day],
  );
}

/** The days a member came in, newest first. */
export async function getMemberVisits(gymId: string, memberId: string, sinceDay: string): Promise<string[]> {
  const rows = await queryFor<{ day: string }>(gymId, 'select day from gym_visits where gym_id = $1 and member_id = $2 and day >= $3 order by day desc', [
    gymId,
    memberId,
    sinceDay,
  ]);
  return rows.map((row) => row.day);
}

// ---------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------

export interface GymReport {
  totals: { revenue: number; sold: number; joined: number; visits: number };
  visitsPerDay: { day: string; visits: number }[];
  plans: { plan_name: string; sold: number; revenue: number }[];
}

/** Figures for a range of days: money taken, subscriptions sold, new members and visits. */
export async function getGymReport(gymId: string, fromDay: string, toDay: string): Promise<GymReport> {
  const range = [gymId, fromDay, toDay];
  const [[money], [joined], visitsPerDay, plans] = [
    await queryFor<{ revenue: number; sold: number }>(
      gymId,
      'select coalesce(sum(paid), 0)::int as revenue, count(*)::int as sold from gym_memberships where gym_id = $1 and paid_on between $2 and $3',
      range,
    ),
    await queryFor<{ joined: number }>(gymId, 'select count(*)::int as joined from gym_members where gym_id = $1 and joined_on between $2 and $3', range),
    await queryFor<{ day: string; visits: number }>(
      gymId,
      'select day, count(*)::int as visits from gym_visits where gym_id = $1 and day between $2 and $3 group by day order by day',
      range,
    ),
    await queryFor<GymReport['plans'][number]>(
      gymId,
      `select plan_name, count(*)::int as sold, coalesce(sum(paid), 0)::int as revenue from gym_memberships
       where gym_id = $1 and paid_on between $2 and $3 group by plan_name order by sold desc`,
      range,
    ),
  ];
  const visits = visitsPerDay.reduce((sum, entry) => sum + entry.visits, 0);
  return { totals: { revenue: money.revenue, sold: money.sold, joined: joined.joined, visits }, visitsPerDay, plans };
}

/** How much a gym is being used, for the platform owner. */
export async function getGymUsage(gymId: string, since: string): Promise<{ label: string; value: string }[]> {
  const [members] = await queryFor<{ total: number }>(gymId, 'select count(*)::int as total from gym_members where gym_id = $1', [gymId]);
  const [visits] = await queryFor<{ total: number }>(gymId, 'select count(*)::int as total from gym_visits where gym_id = $1 and day >= $2', [gymId, since]);
  const [money] = await queryFor<{ total: number }>(gymId, 'select coalesce(sum(paid), 0)::int as total from gym_memberships where gym_id = $1 and paid_on >= $2', [
    gymId,
    since,
  ]);
  return [
    { label: 'عضو', value: String(members.total) },
    { label: 'حضور في 30 يوم', value: String(visits.total) },
    { label: 'اشتراكات 30 يوم (ج)', value: String(money.total) },
  ];
}
