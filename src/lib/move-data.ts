/**
 * Gives a customer a database of their own and moves their records into it.
 * From then on nothing of theirs is kept in the platform's database except
 * the account itself, its subscription and its sign-ins.
 */
import type { Account } from './accounts';
import { query } from './db';
import { productOf } from './products';
import { cleanLink, openDatabase, openLink, PRODUCT_SCHEMA_VERSION, rememberDatabase, sealLink } from './tenants';

export type MoveResult = { ok: true; rows: number } | { ok: false; reason: 'bad_link' | 'is_demo' | 'has_one' | 'unreachable' | 'failed' };

/**
 * `link` is the new database's Postgres link; `ref` is its id at the host
 * that made it, when a host did. The database may be empty or already hold
 * these tables.
 */
export async function moveToOwnDatabase(account: Account, link: string, ref: string | null): Promise<MoveResult> {
  // A demo is thrown away in a day; it stays where it is cheap to delete.
  if (account.demo_expires_at) return { ok: false, reason: 'is_demo' };
  const [current] = await query<{ database_url: string | null }>('select database_url from accounts where id = $1', [account.id]);
  if (current?.database_url) return { ok: false, reason: 'has_one' };

  const clean = cleanLink(link);
  if (!clean) return { ok: false, reason: 'bad_link' };

  // A database made a moment ago can take a few seconds to accept its first
  // connection, so a refusal is not believed until it has been asked a few times.
  let own!: Awaited<ReturnType<typeof openDatabase>>;
  for (let attempt = 1; ; attempt++) {
    try {
      own = await openDatabase(clean);
      await own.prepare();
      break;
    } catch (error) {
      console.error(`Could not open or prepare a customer database (try ${attempt}):`, error instanceof Error ? error.message : error);
      if (attempt >= 6) return { ok: false, reason: 'unreachable' };
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }

  const { tables } = productOf(account);
  const copy = async () => {
    let rows = 0;
    for (const table of tables) {
      const found = await query<Record<string, unknown>>(`select ${table.name}.* from ${table.name} where ${table.where}`, [account.id]);
      if (found.length > 0) await own.addRows(table.name, found);
      rows += found.length;
    }
    return rows;
  };

  try {
    const rows = await copy();

    const sealed = sealLink(clean);
    await query('update accounts set database_url = $2, database_ref = $3, database_schema = $4 where id = $1', [account.id, sealed, ref, PRODUCT_SCHEMA_VERSION]);
    rememberDatabase(account.id, sealed, PRODUCT_SCHEMA_VERSION);

    // From here on the customer is using the new database, so whatever goes
    // wrong below must not be reported as a failed move: the caller would
    // throw the new database away.
    try {
      // Anything written here while the copy ran (a booking made that very
      // second) is carried over too; rows already copied are skipped.
      await copy();
      // The customer's records now live in their database only.
      await query(`delete from ${tables[0].name} where id = $1`, [account.id]);
    } catch (error) {
      console.error('Tidying up after moving a customer failed; their old rows are still in the shared database:', error instanceof Error ? error.message : error);
    }
    return { ok: true, rows };
  } catch (error) {
    console.error('Moving a customer to their own database failed:', error instanceof Error ? error.message : error);
    return { ok: false, reason: 'failed' };
  }
}

export type RelocateResult = { ok: true; rows: number; oldRef: string | null } | { ok: false; reason: 'bad_link' | 'no_database' | 'same' | 'unreachable' | 'failed' };

/**
 * Moves a customer who already has a database of their own into another one,
 * for instance one nearer to where the site runs. The old database is left
 * exactly as it was: it is the copy to fall back on, and the owner removes it
 * once the new one has proved itself.
 */
export async function relocateOwnDatabase(account: Account, link: string, ref: string | null): Promise<RelocateResult> {
  const [current] = await query<{ database_url: string | null; database_ref: string | null }>('select database_url, database_ref from accounts where id = $1', [account.id]);
  if (!current?.database_url) return { ok: false, reason: 'no_database' };

  const clean = cleanLink(link);
  if (!clean) return { ok: false, reason: 'bad_link' };
  const oldLink = openLink(current.database_url);
  if (oldLink === clean) return { ok: false, reason: 'same' };

  let fresh!: Awaited<ReturnType<typeof openDatabase>>;
  let old!: Awaited<ReturnType<typeof openDatabase>>;
  for (let attempt = 1; ; attempt++) {
    try {
      fresh = await openDatabase(clean);
      await fresh.prepare();
      old = await openDatabase(oldLink);
      // The old one may be a version behind; the same tables must exist on both sides.
      await old.prepare();
      break;
    } catch (error) {
      console.error(`Could not open a customer database to move between two (try ${attempt}):`, error instanceof Error ? error.message : error);
      if (attempt >= 6) return { ok: false, reason: 'unreachable' };
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }

  const { tables } = productOf(account);
  const copy = async () => {
    let rows = 0;
    for (const table of tables) {
      const found = await old.run<Record<string, unknown>>(`select ${table.name}.* from ${table.name} where ${table.where}`, [account.id]);
      if (found.length > 0) await fresh.addRows(table.name, found);
      rows += found.length;
    }
    return rows;
  };
  /** How many rows each table holds, in the same order on both sides. */
  const count = async (database: typeof old) => {
    const counts: number[] = [];
    for (const table of tables) {
      const [row] = await database.run<{ n: string }>(`select count(*) as n from ${table.name} where ${table.where}`, [account.id]);
      counts.push(Number(row?.n ?? 0));
    }
    return counts;
  };

  try {
    const rows = await copy();
    // The customer is switched over only when every table arrived whole.
    const [before, after] = [await count(old), await count(fresh)];
    if (before.some((n, index) => after[index] < n)) {
      console.error('Moving a customer between databases stopped: the new one holds fewer rows.', { before, after });
      return { ok: false, reason: 'failed' };
    }

    const sealed = sealLink(clean);
    await query('update accounts set database_url = $2, database_ref = $3, database_schema = $4 where id = $1', [account.id, sealed, ref, PRODUCT_SCHEMA_VERSION]);
    rememberDatabase(account.id, sealed, PRODUCT_SCHEMA_VERSION);

    try {
      // A booking made while the copy ran went to the old database; it is carried over too.
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await copy();
    } catch (error) {
      console.error('The second pass after moving a customer between databases failed:', error instanceof Error ? error.message : error);
    }
    return { ok: true, rows, oldRef: current.database_ref };
  } catch (error) {
    console.error('Moving a customer between databases failed:', error instanceof Error ? error.message : error);
    return { ok: false, reason: 'failed' };
  }
}
