/**
 * Telling a visitor their turn is near. A visitor's browser asks to be told
 * (a push subscription), the booking system keeps that beside the
 * appointment, and every time the waiting queue moves the people near the
 * front get a notification, whether or not their page is still open.
 */
import { createECDH, hkdfSync } from 'node:crypto';
import webpush from 'web-push';
import { getQueue } from './appointments';
import type { Clinic } from './clinics';
import { CONTACT_EMAIL } from './contact';
import { queryFor } from './tenants';
import { wordsForBooking } from './words';

/** A visitor is told once when this many people or fewer are ahead, and once more when it is their turn. */
const NEAR = 2;

/** One appointment is followed from a phone or two, not from dozens. */
const MAX_PER_APPOINTMENT = 4;

/**
 * The services browsers deliver notifications through. The address comes
 * from the visitor's browser and the server sends a request to it, so it is
 * only ever one of these.
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];

interface Keys {
  publicKey: string;
  privateKey: string;
}

let known: Keys | null | undefined;

/**
 * The pair of keys that proves a notification comes from this platform.
 * They are worked out from INTERNAL_API_SECRET, so there is nothing more to
 * set up or to keep; changing that secret makes browsers that subscribed
 * before it deaf, until their owners press the button again.
 */
function keys(): Keys | null {
  if (known !== undefined) return known;
  const secret = (import.meta.env.INTERNAL_API_SECRET ?? process.env.INTERNAL_API_SECRET ?? '').trim();
  if (secret.length < 32) return (known = null);

  const privateKey = Buffer.from(hkdfSync('sha256', secret, '', 'buildtech visitor alerts', 32));
  const curve = createECDH('prime256v1');
  curve.setPrivateKey(privateKey);
  return (known = { publicKey: curve.getPublicKey().toString('base64url'), privateKey: privateKey.toString('base64url') });
}

/** The public half, which the visitor's browser needs to subscribe. Null when notifications cannot be sent. */
export function alertKey(): string | null {
  return keys()?.publicKey ?? null;
}

export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

function isPushAddress(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

/** Keeps a browser's subscription beside an appointment. Says whether it was kept. */
export async function saveAlert(clinicId: string, appointmentId: string, subscription: Subscription): Promise<boolean> {
  const isKey = (value: string) => /^[A-Za-z0-9_-]{10,200}$/.test(value);
  if (!keys() || subscription.endpoint.length > 1000 || !isPushAddress(subscription.endpoint) || !isKey(subscription.p256dh) || !isKey(subscription.auth)) return false;

  const [{ total }] = await queryFor<{ total: number }>(
    clinicId,
    'select count(*)::int as total from appointment_alerts where clinic_id = $1 and appointment_id = $2 and endpoint <> $3',
    [clinicId, appointmentId, subscription.endpoint],
  );
  if (total >= MAX_PER_APPOINTMENT) return false;

  // The same browser asking again (for another booking, say) moves its subscription here.
  await queryFor(
    clinicId,
    `insert into appointment_alerts (endpoint, clinic_id, appointment_id, p256dh, auth) values ($1, $2, $3, $4, $5)
     on conflict (endpoint) do update set
       clinic_id = excluded.clinic_id, appointment_id = excluded.appointment_id,
       p256dh = excluded.p256dh, auth = excluded.auth, told_near = false, told_turn = false`,
    [subscription.endpoint, clinicId, appointmentId, subscription.p256dh, subscription.auth],
  );
  return true;
}

interface Waiting extends Subscription {
  appointment_id: string;
  told_near: boolean;
  told_turn: boolean;
}

/**
 * Tells the people at the front of today's queue. Called after the queue
 * moves. It never throws and never takes long: a notification that fails
 * must not hold up the front desk.
 */
export async function tellQueue(clinic: Clinic, day: string): Promise<void> {
  const pair = keys();
  if (!pair) return;

  try {
    const [queue, waiting] = await Promise.all([
      getQueue(clinic.id, day),
      queryFor<Waiting>(
        clinic.id,
        `select a.endpoint, a.p256dh, a.auth, a.appointment_id, a.told_near, a.told_turn
         from appointment_alerts a join appointments p on p.id = a.appointment_id
         where a.clinic_id = $1 and p.day = $2 and p.status = 'arrived'`,
        [clinic.id, day],
      ),
    ]);
    const w = wordsForBooking(clinic.product);

    await Promise.allSettled(
      waiting.map(async (row) => {
        const ahead = queue.findIndex((entry) => entry.id === row.appointment_id);
        const isTurn = ahead === 0 && !row.told_turn;
        const isNear = ahead > 0 && ahead <= NEAR && !row.told_near;
        if (!isTurn && !isNear) return;

        const message = {
          title: isTurn ? `دورك دلوقتي · ${clinic.name}` : `دورك قرّب · ${clinic.name}`,
          body: isTurn ? 'اتفضل، جه دورك.' : ahead === 1 ? `قدامك ${w.client1} واحد بس. خليك قريب.` : `قدامك ${ahead} بس. خليك قريب.`,
          url: `/${clinic.slug}/booked/${row.appointment_id}`,
          tag: `turn-${row.appointment_id}`,
        };

        try {
          await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, JSON.stringify(message), {
            vapidDetails: { subject: `mailto:${CONTACT_EMAIL}`, ...pair },
            // Old news is worse than none: a notification that cannot be delivered in ten minutes is dropped.
            TTL: 600,
            urgency: 'high',
            timeout: 4000,
          });
          await queryFor(clinic.id, 'update appointment_alerts set told_near = true, told_turn = told_turn or $2 where endpoint = $1', [row.endpoint, isTurn]);
        } catch (error) {
          // The browser unsubscribed or was uninstalled: forget it.
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) await queryFor(clinic.id, 'delete from appointment_alerts where endpoint = $1', [row.endpoint]);
          else console.error('A turn notification was not sent:', status ?? error);
        }
      }),
    );
  } catch (error) {
    console.error('The queue could not be told:', error);
  }
}
