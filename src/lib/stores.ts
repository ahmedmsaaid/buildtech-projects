/**
 * The WhatsApp store product: a catalogue with pictures and prices on one
 * link. A shopper fills a basket and sends it; the order is saved here and
 * also opens WhatsApp with its details typed, which is where shop and
 * shopper finish the sale.
 * A store is an account (accounts.ts) plus the profile below; the two share one id.
 */
import { getAccountById, getAccountBySlug, type Account } from './accounts';
import { isUniqueViolation, newId, query } from './db';
import { queryFor } from './tenants';
import { nowIn } from './time';

export interface StoreProfile {
  about: string;
  phone: string;
  /** Where orders are sent. */
  whatsapp: string;
  address: string;
  map_url: string;
  /** Whole Egyptian pounds added to every order. 0 for none. */
  delivery_fee: number;
  /** What the shop says about delivery: where it reaches and how long it takes. */
  delivery_note: string;
  /** Off pauses ordering; the catalogue stays readable. */
  accepts_orders: boolean;
}

/** A store as the rest of the product uses it: the account and its profile together. */
export type Store = Account & StoreProfile;

const PROFILE_COLUMNS = 'about, phone, whatsapp, address, map_url, delivery_fee, delivery_note, accepts_orders';

async function asStore(account: Account | null): Promise<Store | null> {
  if (account?.product !== 'store') return null;
  const [profile] = await queryFor<StoreProfile>(account.id, `select ${PROFILE_COLUMNS} from stores where id = $1`, [account.id]);
  return profile ? { ...account, ...profile } : null;
}

export async function getStoreBySlug(slug: string): Promise<Store | null> {
  return asStore(await getAccountBySlug(slug));
}

export async function getStoreById(id: string): Promise<Store | null> {
  return asStore(await getAccountById(id));
}

/** Turns a new account into a working store: its profile and a first section to fill. */
export async function setUpStore(accountId: string, phone: string): Promise<void> {
  await queryFor(accountId, 'insert into stores (id, phone, whatsapp) values ($1, $2, $2)', [accountId, phone]);
  await addCategory(accountId, 'المنتجات');
}

/** What a store edits in its own settings: its name and its whole profile. */
export type StoreDetails = { name: string } & StoreProfile;

export async function updateStoreDetails(storeId: string, details: StoreDetails): Promise<void> {
  // The name belongs to the account; everything else is the store's profile.
  await query('update accounts set name = $2 where id = $1', [storeId, details.name]);
  await queryFor(
    storeId,
    `update stores set about = $2, phone = $3, whatsapp = $4, address = $5, map_url = $6, delivery_fee = $7, delivery_note = $8, accepts_orders = $9 where id = $1`,
    [storeId, details.about, details.phone, details.whatsapp, details.address, details.map_url, details.delivery_fee, details.delivery_note, details.accepts_orders],
  );
}

// ---------------------------------------------------------------------------
// Pictures
// ---------------------------------------------------------------------------

/** Pictures are kept in the database, so they must stay small. */
export const MAX_IMAGE_BYTES = 1_500_000;

/** The picture's real type, read from its first bytes rather than trusted from its name. Null for anything else. */
function imageType(bytes: Uint8Array): string | null {
  const starts = (...values: number[]) => values.every((value, index) => bytes[index] === value);
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  // "RIFF" then four bytes of size then "WEBP".
  if (starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

export type UploadResult = { ok: true; id: string | null } | { ok: false; problem: string };

/**
 * Stores the picture chosen in a form's file field and returns its id.
 * An empty field is fine and returns a null id: no new picture was chosen.
 */
export async function storeUpload(storeId: string, form: FormData, field: string): Promise<UploadResult> {
  const file = form.get(field);
  if (!(file instanceof File) || file.size === 0) return { ok: true, id: null };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, problem: 'الصورة أكبر من 1.5 ميجا. صغّرها وجرّب تاني.' };

  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = imageType(bytes);
  if (!mime) return { ok: false, problem: 'الصورة لازم تكون JPG أو PNG أو WebP.' };

  const id = newId();
  await queryFor(storeId, `insert into store_images (id, store_id, mime, data) values ($1, $2, $3, decode($4, 'base64'))`, [id, storeId, mime, Buffer.from(bytes).toString('base64')]);
  return { ok: true, id };
}

export async function getStoreImage(storeId: string, id: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
  const [row] = await queryFor<{ mime: string; data: string }>(storeId, `select mime, encode(data, 'base64') as data from store_images where store_id = $1 and id = $2`, [storeId, id]);
  return row ? { mime: row.mime, bytes: Buffer.from(row.data, 'base64') } : null;
}

async function deleteImage(storeId: string, id: string | null): Promise<void> {
  if (id) await queryFor(storeId, 'delete from store_images where store_id = $1 and id = $2', [storeId, id]);
}

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

export interface StoreProduct {
  id: string;
  category_id: string;
  name: string;
  description: string;
  /** Whole Egyptian pounds. */
  price: number;
  /** The price before a discount, or 0 when there is none. Shown struck through. */
  old_price: number;
  /** Off shows the product as out of stock for now. */
  is_available: boolean;
  sort_order: number;
  image_id: string | null;
}

export interface StoreCategory {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  products: StoreProduct[];
}

/**
 * The catalogue as sections with their products, in the shop's order.
 * Shoppers get active sections only, and empty ones are left out.
 */
export async function getCatalogue(storeId: string, options: { forStaff?: boolean } = {}): Promise<StoreCategory[]> {
  const categories = await queryFor<Omit<StoreCategory, 'products'>>(storeId, 'select id, name, sort_order, is_active from store_categories where store_id = $1 order by sort_order, name', [
    storeId,
  ]);
  const products = await queryFor<StoreProduct>(
    storeId,
    'select id, category_id, name, description, price, old_price, is_available, sort_order, image_id from store_products where store_id = $1 order by sort_order, name',
    [storeId],
  );
  const catalogue = categories.map((category) => ({ ...category, products: products.filter((product) => product.category_id === category.id) }));
  return options.forStaff ? catalogue : catalogue.filter((category) => category.is_active && category.products.length > 0);
}

export async function addCategory(storeId: string, name: string): Promise<void> {
  await queryFor(
    storeId,
    `insert into store_categories (id, store_id, name, sort_order)
     values ($1, $2, $3, (select coalesce(max(sort_order), 0) + 1 from store_categories where store_id = $2))`,
    [newId(), storeId, name],
  );
}

export async function updateCategory(storeId: string, id: string, changes: { name: string; is_active: boolean }): Promise<void> {
  await queryFor(storeId, 'update store_categories set name = $3, is_active = $4 where store_id = $1 and id = $2', [storeId, id, changes.name, changes.is_active]);
}

export async function getProduct(storeId: string, id: string): Promise<StoreProduct | null> {
  const [product] = await queryFor<StoreProduct>(
    storeId,
    'select id, category_id, name, description, price, old_price, is_available, sort_order, image_id from store_products where store_id = $1 and id = $2',
    [storeId, id],
  );
  return product ?? null;
}

export interface ProductDetails {
  categoryId: string;
  name: string;
  description: string;
  price: number;
  oldPrice: number;
}

/** Adds a product. Returns its id, or null when the section is not one of this store's. */
export async function addProduct(storeId: string, details: ProductDetails, imageId: string | null): Promise<string | null> {
  const [category] = await queryFor(storeId, 'select 1 from store_categories where store_id = $1 and id = $2', [storeId, details.categoryId]);
  if (!category) return null;

  const id = newId();
  await queryFor(
    storeId,
    `insert into store_products (id, store_id, category_id, name, description, price, old_price, image_id, sort_order)
     values ($1, $2, $3, $4, $5, $6, $7, $8, (select coalesce(max(sort_order), 0) + 1 from store_products where category_id = $3))`,
    [id, storeId, details.categoryId, details.name, details.description, details.price, details.oldPrice, imageId],
  );
  return id;
}

/**
 * Saves a product's details. `image` says what happens to its picture:
 * a new id replaces it, null removes it, and undefined leaves it alone.
 * False when the section is not one of this store's.
 */
export async function updateProduct(
  storeId: string,
  product: StoreProduct,
  details: ProductDetails & { isAvailable: boolean },
  image: string | null | undefined,
): Promise<boolean> {
  const [category] = await queryFor(storeId, 'select 1 from store_categories where store_id = $1 and id = $2', [storeId, details.categoryId]);
  if (!category) return false;

  const imageId = image === undefined ? product.image_id : image;
  await queryFor(
    storeId,
    `update store_products set category_id = $3, name = $4, description = $5, price = $6, old_price = $7, is_available = $8, image_id = $9
     where store_id = $1 and id = $2`,
    [storeId, product.id, details.categoryId, details.name, details.description, details.price, details.oldPrice, details.isAvailable, imageId],
  );
  if (imageId !== product.image_id) await deleteImage(storeId, product.image_id);
  return true;
}

/** Removes a product and its picture. Orders that included it keep its name and price. */
export async function deleteProduct(storeId: string, product: StoreProduct): Promise<void> {
  await queryFor(storeId, 'delete from store_products where store_id = $1 and id = $2', [storeId, product.id]);
  await deleteImage(storeId, product.image_id);
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export const orderStatuses = ['new', 'confirmed', 'shipped', 'done', 'cancelled'] as const;
export type StoreOrderStatus = (typeof orderStatuses)[number];

export const orderStatusLabels: Record<StoreOrderStatus, string> = {
  new: 'جديد',
  confirmed: 'متأكد',
  shipped: 'خرج للتوصيل',
  done: 'اتسلّم',
  cancelled: 'ملغي',
};

/** Badge colors reuse the status ones. */
export const orderStatusTone: Record<StoreOrderStatus, string> = { new: 'arrived', confirmed: 'preparing', shipped: 'ready', done: 'done', cancelled: 'cancelled' };

/** Where an order goes next, in the shop's normal flow. */
export const nextStatus: Partial<Record<StoreOrderStatus, StoreOrderStatus>> = { new: 'confirmed', confirmed: 'shipped', shipped: 'done' };

export interface StoreOrderLine {
  name: string;
  price: number;
  quantity: number;
}

export interface StoreOrder {
  id: string;
  /** A short number that counts up in each store; what shop and shopper call the order. */
  number: number;
  day: string;
  customer_name: string;
  customer_phone: string;
  address: string;
  note: string;
  status: StoreOrderStatus;
  /** Sum of the lines, without delivery. */
  total: number;
  delivery_fee: number;
  created_at: string | Date;
  lines: StoreOrderLine[];
}

/** Limits that keep a single order sane, and a prank order small. */
const MAX_LINES = 40;
const MAX_QUANTITY = 50;

export interface StoreOrderRequest {
  customerName: string;
  customerPhone: string;
  address: string;
  note: string;
  /** Product id to quantity, as the shopper's phone sent it. Never trusted for names or prices. */
  quantities: Map<string, number>;
}

export type StoreOrderResult = { ok: true; id: string } | { ok: false; reason: 'closed' | 'empty' | 'unavailable' | 'too_big' };

/**
 * Places an order. Names and prices are taken from the catalogue as it is
 * now, never from the request, and a product that ran out in the meantime
 * stops the order rather than being dropped silently.
 */
export async function placeStoreOrder(store: Store, request: StoreOrderRequest): Promise<StoreOrderResult> {
  if (!store.accepts_orders) return { ok: false, reason: 'closed' };

  const wanted = [...request.quantities].filter(([, quantity]) => quantity > 0);
  if (wanted.length === 0) return { ok: false, reason: 'empty' };
  if (wanted.length > MAX_LINES || wanted.some(([, quantity]) => !Number.isInteger(quantity) || quantity > MAX_QUANTITY)) return { ok: false, reason: 'too_big' };

  const onSale = new Map((await getCatalogue(store.id)).flatMap((category) => category.products).filter((product) => product.is_available).map((product) => [product.id, product]));
  const lines = wanted.map(([productId, quantity]) => ({ product: onSale.get(productId), quantity }));
  if (lines.some((line) => !line.product)) return { ok: false, reason: 'unavailable' };

  const total = lines.reduce((sum, line) => sum + line.product!.price * line.quantity, 0);
  const id = newId();

  // The store's next number. Two orders at the same moment can pick the same
  // one; the unique index refuses the second, which then simply tries again.
  for (let attempt = 0; ; attempt++) {
    try {
      await queryFor(
        store.id,
        `insert into store_orders (id, store_id, number, day, customer_name, customer_phone, address, note, total, delivery_fee)
         values ($1, $2, (select coalesce(max(number), 0) + 1 from store_orders where store_id = $2), $3, $4, $5, $6, $7, $8, $9)`,
        [id, store.id, nowIn(store.timezone).day, request.customerName, request.customerPhone, request.address, request.note, total, store.delivery_fee],
      );
      break;
    } catch (error) {
      if (!isUniqueViolation(error) || attempt >= 4) throw error;
    }
  }

  for (const line of lines) {
    await queryFor(store.id, 'insert into store_order_items (id, order_id, product_id, name, price, quantity) values ($1, $2, $3, $4, $5, $6)', [
      newId(),
      id,
      line.product!.id,
      line.product!.name,
      line.product!.price,
      line.quantity,
    ]);
  }
  return { ok: true, id };
}

const ORDER_COLUMNS = 'id, number, day, customer_name, customer_phone, address, note, status, total, delivery_fee, created_at';

async function withLines(storeId: string, orders: Omit<StoreOrder, 'lines'>[]): Promise<StoreOrder[]> {
  if (orders.length === 0) return [];
  const placeholders = orders.map((_, index) => `$${index + 1}`).join(', ');
  const lines = await queryFor<StoreOrderLine & { order_id: string }>(
    storeId,
    `select order_id, name, price, quantity from store_order_items where order_id in (${placeholders}) order by name`,
    orders.map((order) => order.id),
  );
  return orders.map((order) => ({ ...order, lines: lines.filter((line) => line.order_id === order.id) }));
}

export async function getStoreOrder(storeId: string, id: string): Promise<StoreOrder | null> {
  const orders = await queryFor<Omit<StoreOrder, 'lines'>>(storeId, `select ${ORDER_COLUMNS} from store_orders where store_id = $1 and id = $2`, [storeId, id]);
  return (await withLines(storeId, orders))[0] ?? null;
}

/** Orders still being worked on, plus the finished and cancelled ones since a day; newest first. */
export async function getStoreOrders(storeId: string, sinceDay: string): Promise<StoreOrder[]> {
  const orders = await queryFor<Omit<StoreOrder, 'lines'>>(
    storeId,
    `select ${ORDER_COLUMNS} from store_orders
     where store_id = $1 and (status in ('new', 'confirmed', 'shipped') or day >= $2)
     order by created_at desc limit 150`,
    [storeId, sinceDay],
  );
  return withLines(storeId, orders);
}

export async function setStoreOrderStatus(storeId: string, id: string, status: StoreOrderStatus): Promise<void> {
  await queryFor(storeId, 'update store_orders set status = $3 where store_id = $1 and id = $2', [storeId, id, status]);
}

/** The order as a WhatsApp message: what the shopper sends the shop to finish the sale. */
export function orderMessage(store: Store, order: StoreOrder): string {
  return [
    `طلب رقم ${order.number} من ${store.name}`,
    '',
    ...order.lines.map((line) => `• ${line.quantity} × ${line.name} = ${line.price * line.quantity} ج`),
    '',
    order.delivery_fee > 0 ? `التوصيل: ${order.delivery_fee} ج` : null,
    `الإجمالي: ${order.total + order.delivery_fee} ج`,
    '',
    `الاسم: ${order.customer_name}`,
    `الموبايل: ${order.customer_phone}`,
    order.address ? `العنوان: ${order.address}` : null,
    order.note ? `ملاحظة: ${order.note}` : null,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

// ---------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------

export interface StoreReport {
  totals: { orders: number; revenue: number; cancelled: number; waiting: number };
  perDay: { day: string; orders: number }[];
  topProducts: { name: string; quantity: number; revenue: number }[];
}

/** Figures for a range of days. Cancelled orders count only as cancellations. */
export async function getStoreReport(storeId: string, fromDay: string, toDay: string): Promise<StoreReport> {
  const range = [storeId, fromDay, toDay];
  const [totals] = await queryFor<StoreReport['totals']>(
    storeId,
    `select
       count(*) filter (where status <> 'cancelled')::int as orders,
       coalesce(sum(total) filter (where status <> 'cancelled'), 0)::int as revenue,
       count(*) filter (where status = 'cancelled')::int as cancelled,
       count(*) filter (where status = 'new')::int as waiting
     from store_orders where store_id = $1 and day between $2 and $3`,
    range,
  );
  const perDay = await queryFor<StoreReport['perDay'][number]>(
    storeId,
    `select day, count(*) filter (where status <> 'cancelled')::int as orders from store_orders where store_id = $1 and day between $2 and $3 group by day order by day`,
    range,
  );
  const topProducts = await queryFor<StoreReport['topProducts'][number]>(
    storeId,
    `select i.name, sum(i.quantity)::int as quantity, sum(i.quantity * i.price)::int as revenue
     from store_order_items i join store_orders o on o.id = i.order_id
     where o.store_id = $1 and o.day between $2 and $3 and o.status <> 'cancelled'
     group by i.name order by quantity desc limit 8`,
    range,
  );
  return { totals, perDay, topProducts };
}

/** How much a store is being used, for the platform owner. */
export async function getStoreUsage(storeId: string, since: string): Promise<{ label: string; value: string }[]> {
  const [usage] = await queryFor<{ orders: number; revenue: number }>(
    storeId,
    `select count(*)::int as orders, coalesce(sum(total), 0)::int as revenue from store_orders where store_id = $1 and day >= $2 and status <> 'cancelled'`,
    [storeId, since],
  );
  const [catalogue] = await queryFor<{ products: number }>(storeId, 'select count(*)::int as products from store_products where store_id = $1', [storeId]);
  return [
    { label: 'طلب في 30 يوم', value: String(usage.orders) },
    { label: 'مبيعات 30 يوم (ج)', value: String(usage.revenue) },
    { label: 'منتج في المتجر', value: String(catalogue.products) },
  ];
}
