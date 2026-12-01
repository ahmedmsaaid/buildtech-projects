/**
 * Made-up content that turns an empty account into a believable business:
 * a clinic with weeks of visits, a restaurant with a menu and orders.
 *
 * Used in two places: the demo a visitor starts from the site (demo.ts),
 * and the local development database (dev-seed.ts). Every function takes
 * the query runner to use, because the development seed runs before the
 * normal one is available.
 */
import { addDays, weekdayOf } from './time';

export type Run = <Row>(sql: string, params?: (string | number | boolean | null)[]) => Promise<Row[]>;

const OPEN_MINUTE = 1020;
const SLOT_MINUTES = 20;
const SLOTS_PER_DAY = 15;

const clinicServices: [name: string, price: number][] = [
  ['كشف', 400],
  ['استشارة', 150],
  ['متابعة تحاليل', 200],
];

const people: [name: string, phone: string][] = [
  ['منى عبد الله', '01001112233'],
  ['كريم حسن', '01112223344'],
  ['سارة محمود', '01223334455'],
  ['عمر فاروق', '01004445566'],
  ['ليلى إبراهيم', '01115556677'],
  ['يوسف طارق', '01226667788'],
  ['هدى مصطفى', '01007778899'],
  ['أحمد جمال', '01118889900'],
  ['نور الدين علي', '01229990011'],
  ['ريم خالد', '01001234567'],
  ['محمود سعيد', '01112345678'],
  ['دينا شريف', '01223456789'],
];

const menu: [category: string, items: [name: string, description: string, price: number][]][] = [];
const restaurantMenu: typeof menu = [
  [
    'مشويات',
    [
      ['كفتة مشوية', 'نص كيلو كفتة بلدي على الفحم مع عيش وسلطة', 220],
      ['شيش طاووق', 'صدور فراخ متبّلة مشوية مع أرز', 190],
      ['ريش ضاني', 'أربع ريش على الفحم مع خضار سوتيه', 340],
      ['ميكس جريل', 'كفتة وطاووق وريش لشخصين', 480],
    ],
  ],
  [
    'طواجن',
    [
      ['طاجن بامية باللحمة', 'بامية بلدي بقطع اللحم في الفرن', 180],
      ['طاجن مكرونة بشاميل', '', 120],
      ['طاجن ورق عنب', 'ورق عنب بالكوارع', 160],
    ],
  ],
  [
    'مقبلات وسلطات',
    [
      ['طحينة', '', 30],
      ['بابا غنوج', '', 35],
      ['سلطة بلدي', '', 30],
      ['شوربة لسان عصفور', '', 45],
    ],
  ],
  [
    'مشروبات',
    [
      ['عصير ليمون بالنعناع', '', 40],
      ['عصير مانجو', '', 55],
      ['مياه معدنية', '', 15],
      ['شاي', '', 20],
    ],
  ],
];

/** A repeatable stand-in for randomness, so every demo looks the same. */
function pick(seed: number, size: number): number {
  return Math.abs(Math.floor(Math.sin(seed * 12.9898) * 43758.5453)) % size;
}

/** What a demo clinic and a demo restaurant are called, used when their accounts are created. */
export const demoNames = {
  clinic: { name: 'عيادة النور', contact: 'د. أحمد سامي' },
  barber: { name: 'صالون الأسطى', contact: 'الأسطى كريم' },
  restaurant: { name: 'مشويات الحاتي', contact: 'أ. محمود الحاتي' },
  cafe: { name: 'كافيه روقان', contact: 'أ. يوسف منير' },
  gym: { name: 'باور جيم', contact: 'كابتن هشام' },
  center: { name: 'سنتر التفوق', contact: 'أ. مصطفى كمال' },
  store: { name: 'بيت الأناقة', contact: 'أ. نهى عادل' },
} as const;

/** What a barbershop offers, in place of a clinic's kinds of visit. */
export const barberServices: [name: string, price: number][] = [
  ['حلاقة شعر', 100],
  ['حلاقة دقن', 60],
  ['شعر ودقن', 150],
  ['حلاقة أطفال', 80],
];

const cafeMenu: typeof menu = [
  [
    'قهوة',
    [
      ['إسبريسو', 'شوت دوبل', 45],
      ['كابتشينو', '', 65],
      ['لاتيه', 'ساده أو بنكهة الفانيليا أو الكراميل', 70],
      ['قهوة تركي', 'على الرملة', 35],
      ['سبانيش لاتيه', '', 85],
    ],
  ],
  [
    'مشروبات باردة',
    [
      ['آيس لاتيه', '', 75],
      ['آيس موكا', '', 85],
      ['موهيتو', 'ليمون ونعناع، أو فراولة', 60],
      ['عصير مانجو', '', 55],
    ],
  ],
  [
    'حلويات',
    [
      ['تشيز كيك', 'لوتس أو توت', 90],
      ['براونيز', 'مع بولة آيس كريم', 80],
      ['وافل', 'نوتيلا وموز', 95],
    ],
  ],
  [
    'سندوتشات',
    [
      ['كلوب ساندوتش', 'فراخ وجبنة وبيض', 120],
      ['توست جبنة مشوي', '', 70],
      ['كرواسون ديك رومي', '', 85],
    ],
  ],
];

/**
 * Makes an existing account a clinic with evening hours, three services,
 * three weeks of finished visits and a few days of bookings to come.
 * `withVisits: false` leaves the diary empty.
 */
export async function fillClinic(
  run: Run,
  accountId: string,
  today: string,
  profile: {
    doctor: string;
    specialty: string;
    about?: string;
    withVisits?: boolean;
    /** What can be booked. A clinic's kinds of visit when left out. */
    offers?: [name: string, price: number][];
    /** The private note kept on the first client. */
    note?: string;
    /** The people who take the bookings, for a place where the visitor chooses one. */
    team?: string[];
  },
): Promise<void> {
  const services = profile.offers ?? clinicServices;
  await run(
    `insert into clinics (id, specialty, doctor_name, address, phone, whatsapp, slot_minutes, about)
     values ($1, $2, $3, '12 شارع التحرير، الدقي، الجيزة', '01000000000', '01000000000', $4, $5)`,
    [accountId, profile.specialty, profile.doctor, SLOT_MINUTES, profile.about ?? ''],
  );

  // Open Saturday to Thursday evening, closed on Friday.
  for (let weekday = 0; weekday < 7; weekday++) {
    await run('insert into working_hours (clinic_id, weekday, is_open, open_minute, close_minute) values ($1, $2, $3, $4, $5)', [
      accountId,
      weekday,
      weekday !== 5,
      OPEN_MINUTE,
      OPEN_MINUTE + SLOTS_PER_DAY * SLOT_MINUTES,
    ]);
  }

  const serviceIds: string[] = [];
  for (const [order, [name, price]] of services.entries()) {
    const serviceId = crypto.randomUUID();
    serviceIds.push(serviceId);
    await run('insert into services (id, clinic_id, name, price, sort_order) values ($1, $2, $3, $4, $5)', [serviceId, accountId, name, price, order + 1]);
  }
  const team: { id: string; name: string }[] = [];
  for (const [order, name] of (profile.team ?? []).entries()) {
    const id = crypto.randomUUID();
    team.push({ id, name });
    await run('insert into staff (id, clinic_id, name, sort_order) values ($1, $2, $3, $4)', [id, accountId, name, order + 1]);
  }
  if (profile.withVisits === false) return;

  // Past days are finished visits with a few no-shows; today and the coming days are bookings.
  for (let offset = -21; offset <= 3; offset++) {
    const day = addDays(today, offset);
    if (weekdayOf(day) === 5) continue;

    const visits = 4 + pick(offset + 100, 6);
    const usedSlots = new Set<number>();
    for (let index = 0; index < visits; index++) {
      const seed = (offset + 30) * 17 + index;
      const slot = pick(seed, SLOTS_PER_DAY);
      if (usedSlots.has(slot)) continue;
      usedSlots.add(slot);

      const [name, phone] = people[pick(seed + 7, people.length)];
      const service = pick(seed + 3, services.length);
      const [serviceName, price] = services[service];
      const status = offset >= 0 ? 'booked' : pick(seed + 11, 9) === 0 ? 'no_show' : 'done';
      const member = team.length > 0 ? team[pick(seed + 13, team.length)] : null;

      await run(
        `insert into appointments (id, clinic_id, service_id, service_name, price, paid, day, start_minute, patient_name, patient_phone, status, source, staff_id, staff_name)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          crypto.randomUUID(),
          accountId,
          serviceIds[service],
          serviceName,
          price,
          status === 'done' ? price : 0,
          day,
          OPEN_MINUTE + slot * SLOT_MINUTES,
          name,
          phone,
          status,
          pick(seed + 5, 3) === 0 ? 'staff' : 'online',
          member?.id ?? null,
          member?.name ?? '',
        ],
      );
    }
  }

  await run('insert into patient_notes (clinic_id, patient_phone, note) values ($1, $2, $3)', [
    accountId,
    people[0][1],
    profile.note ?? 'حساسية من البنسلين. بتتابع ارتجاع المريء، آخر منظار سليم.',
  ]);
}

/** Makes an existing account a restaurant, or a café, with a full menu and two weeks of orders, some being made right now. */
export async function fillRestaurant(run: Run, accountId: string, today: string, kind: 'restaurant' | 'cafe' = 'restaurant'): Promise<void> {
  const isCafe = kind === 'cafe';
  const menu = isCafe ? cafeMenu : restaurantMenu;
  await run(
    `insert into restaurants (id, cuisine, address, phone, whatsapp, about, hours_note, tables_count, prep_minutes)
     values ($1, $2, '45 شارع جامعة الدول، المهندسين', '01000000000', '01000000000', $3, $4, 12, $5)`,
    isCafe
      ? [accountId, 'قهوة مختصة وحلويات', 'قهوة محمّصة طازة وحلويات بتتعمل كل يوم. مكان هادي للشغل والقعدة.', 'يومياً من 9 الصبح لـ 2 بالليل', 10]
      : [accountId, 'مشويات وطواجن', 'مشويات على الفحم وطواجن بلدي من سنة 1998. كل حاجة بتتعمل وقت الطلب.', 'يومياً من 12 الضهر لـ 1 بالليل', 20],
  );

  const dishes: { id: string; name: string; price: number }[] = [];
  for (const [categoryOrder, [category, items]] of menu.entries()) {
    const categoryId = crypto.randomUUID();
    await run('insert into menu_categories (id, restaurant_id, name, sort_order) values ($1, $2, $3, $4)', [categoryId, accountId, category, categoryOrder + 1]);
    for (const [itemOrder, [name, description, price]] of items.entries()) {
      const itemId = crypto.randomUUID();
      dishes.push({ id: itemId, name, price });
      await run('insert into menu_items (id, restaurant_id, category_id, name, description, price, sort_order) values ($1, $2, $3, $4, $5, $6, $7)', [
        itemId,
        accountId,
        categoryId,
        name,
        description,
        price,
        itemOrder + 1,
      ]);
    }
  }
  // One dish is sold out, so the menu shows how that looks.
  await run('update menu_items set is_available = false where id = $1', [dishes[2].id]);

  // Past days are finished orders; today has a few at each stage of the kitchen.
  for (let offset = -14; offset <= 0; offset++) {
    const day = addDays(today, offset);
    const count = offset === 0 ? 6 : 5 + pick(offset + 60, 9);

    for (let index = 0; index < count; index++) {
      const seed = (offset + 40) * 23 + index;
      const orderId = crypto.randomUUID();
      const isDineIn = pick(seed + 2, 4) !== 0;
      const status = offset < 0 ? (pick(seed + 9, 14) === 0 ? 'cancelled' : 'done') : (['new', 'new', 'preparing', 'preparing', 'ready', 'done'] as const)[index];

      const lines = Array.from({ length: 1 + pick(seed + 4, 3) }, (_, line) => ({
        dish: dishes[pick(seed * 7 + line * 13, dishes.length)],
        quantity: 1 + pick(seed + line, 2),
      })).filter((line, position, all) => all.findIndex((other) => other.dish.id === line.dish.id) === position);
      const total = lines.reduce((sum, line) => sum + line.dish.price * line.quantity, 0);
      const [customer, phone] = people[pick(seed + 6, people.length)];

      await run(
        `insert into orders (id, restaurant_id, number, day, type, table_number, customer_name, customer_phone, status, total, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now() - make_interval(days => $11, mins => $12))`,
        [orderId, accountId, index + 1, day, isDineIn ? 'dine_in' : 'pickup', isDineIn ? 1 + pick(seed + 1, 12) : null, isDineIn ? '' : customer, isDineIn ? '' : phone, status, total, -offset, (count - index) * 6],
      );
      for (const line of lines) {
        await run('insert into order_items (id, order_id, item_id, name, price, quantity) values ($1, $2, $3, $4, $5, $6)', [
          crypto.randomUUID(),
          orderId,
          line.dish.id,
          line.dish.name,
          line.dish.price,
          line.quantity,
        ]);
      }
    }
  }
}

const gymPlans: [name: string, days: number, price: number][] = [
  ['شهر', 30, 400],
  ['3 شهور', 90, 1000],
  ['6 شهور', 180, 1800],
  ['سنة', 365, 3200],
];

const gymNames = [
  'أحمد سمير', 'محمد عادل', 'كريم حسام', 'عمر شريف', 'يوسف طارق', 'مصطفى جمال', 'علي حسن', 'خالد إبراهيم', 'حسام فتحي', 'إسلام رضا',
  'مروان وائل', 'زياد أشرف', 'عبد الرحمن نبيل', 'طارق سعيد', 'باسم مجدي', 'شادي كمال', 'رامي فؤاد', 'هاني صلاح', 'سيف الدين عمرو', 'أدهم ياسر',
  'نور هشام', 'سارة محمود', 'منة الله أحمد', 'ريم خالد', 'دينا شريف', 'هدى مصطفى', 'ياسمين علاء', 'فريدة تامر', 'ملك حازم', 'جنى إيهاب',
];

/**
 * Makes an existing account a gym with four subscriptions and thirty
 * members: most running, a few about to end, a few lapsed, and a month of
 * attendance, so every screen has something to show.
 */
export async function fillGym(run: Run, accountId: string, today: string): Promise<void> {
  await run(
    `insert into gyms (id, address, phone, whatsapp, about, hours_note)
     values ($1, '18 شارع مكرم عبيد، مدينة نصر', '01000000000', '01000000000', $2, 'يومياً من 7 الصبح لـ 12 بالليل')`,
    [accountId, 'صالة حديد ولياقة بأجهزة حديثة ومدربين معتمدين. فيه صالة للسيدات ومواعيد خاصة.'],
  );
  for (const [order, [name, days, price]] of gymPlans.entries()) {
    await run('insert into gym_plans (id, gym_id, name, days, price, sort_order) values ($1, $2, $3, $4, $5, $6)', [crypto.randomUUID(), accountId, name, days, price, order + 1]);
  }

  for (const [index, name] of gymNames.entries()) {
    const memberId = crypto.randomUUID();
    const [planName, days, price] = gymPlans[pick(index + 3, 3)];
    // How many days ago they last paid, chosen so the list shows every standing.
    const paidAgo = index % 10 === 0 ? days + 3 + pick(index, 9) : index % 7 === 0 ? days - 1 - pick(index, 6) : pick(index + 11, Math.max(2, days - 10));
    const startsOn = addDays(today, -paidAgo);
    const joinedOn = addDays(startsOn, -pick(index + 5, 3) * days);

    await run('insert into gym_members (id, gym_id, number, name, phone, note, joined_on) values ($1, $2, $3, $4, $5, $6, $7)', [
      memberId,
      accountId,
      index + 1,
      name,
      `0100${String(1000000 + index * 7919).slice(0, 7)}`,
      index === 0 ? 'إصابة قديمة في الكتف اليمين. بيتمرن مع كابتن هشام.' : '',
      joinedOn,
    ]);
    await run(
      `insert into gym_memberships (id, gym_id, member_id, plan_name, price, paid, paid_on, starts_on, ends_on)
       values ($1, $2, $3, $4, $5, $6, $7, $7, $8)`,
      [crypto.randomUUID(), accountId, memberId, planName, price, index % 9 === 4 ? price - 100 : price, startsOn, addDays(startsOn, days - 1)],
    );

    // They come in about every other day while their subscription runs.
    for (let ago = Math.min(paidAgo, 30); ago >= 0; ago--) {
      const day = addDays(today, -ago);
      if (day > addDays(startsOn, days - 1) || pick(index * 31 + ago, 5) > 2) continue;
      // Today's visits are only the first few members, so the desk has people left to let in.
      if (ago === 0 && index > 8) continue;
      await run("insert into gym_visits (gym_id, member_id, day, at) values ($1, $2, $3, now() - make_interval(days => $4, mins => $5))", [
        accountId,
        memberId,
        day,
        ago,
        20 + pick(index + ago, 240),
      ]);
    }
  }
}

const centerGroups: [name: string, teacher: string, schedule: string, fee: number, weekdays: number[]][] = [
  ['تالتة إعدادي · رياضة', 'أ. مصطفى كمال', 'سبت وثلاثاء 5 مساءً', 350, [6, 2]],
  ['تالتة إعدادي · علوم', 'أ. هالة سليمان', 'أحد وأربعاء 6 مساءً', 300, [0, 3]],
  ['أولى ثانوي · فيزياء', 'أ. طارق عبد الحميد', 'اثنين وخميس 7 مساءً', 450, [1, 4]],
  ['أولى ثانوي · إنجليزي', 'أ. نهى فوزي', 'سبت وأربعاء 7 مساءً', 400, [6, 3]],
];

const studentNames = [
  'يوسف أحمد', 'مريم خالد', 'عمر محمود', 'سلمى إبراهيم', 'آدم طارق', 'جنى حسام', 'مالك وليد', 'فرح سامح', 'ياسين عادل', 'لينا مجدي',
  'حمزة شريف', 'روان أشرف', 'زياد هاني', 'ملك تامر', 'أنس رامي', 'هنا كريم', 'عبد الله ياسر', 'نور علاء', 'كريم سعيد', 'تالين عمرو',
  'سيف مصطفى', 'جودي نبيل', 'إياد فتحي', 'ريتاج حازم', 'باسل جمال', 'لمار وائل', 'مازن إيهاب', 'دانا صلاح',
];

/**
 * Makes an existing account a tutoring centre with four groups and
 * twenty-eight students: three weeks of marked lessons, most of this
 * month's fees paid and a few still owed, so every screen has something to show.
 */
export async function fillCenter(run: Run, accountId: string, today: string): Promise<void> {
  await run(
    `insert into centers (id, address, phone, whatsapp, about)
     values ($1, '7 شارع الهرم، بجوار محطة المترو، الجيزة', '01000000000', '01000000000', $2)`,
    [accountId, 'مجموعات صغيرة للإعدادي والثانوي مع مدرسين خبرة. متابعة أسبوعية مع ولي الأمر وامتحان كل شهر.'],
  );

  const groups: { id: string; fee: number; weekdays: number[] }[] = [];
  for (const [order, [name, teacher, schedule, fee, weekdays]] of centerGroups.entries()) {
    const id = crypto.randomUUID();
    groups.push({ id, fee, weekdays });
    await run('insert into center_groups (id, center_id, name, teacher, schedule, fee, sort_order) values ($1, $2, $3, $4, $5, $6, $7)', [id, accountId, name, teacher, schedule, fee, order + 1]);
  }

  const month = today.slice(0, 7);
  const lastMonth = addDays(`${month}-01`, -1).slice(0, 7);
  for (const [index, name] of studentNames.entries()) {
    const studentId = crypto.randomUUID();
    await run('insert into center_students (id, center_id, number, name, phone, parent_phone, note, joined_on) values ($1, $2, $3, $4, $5, $6, $7, $8)', [
      studentId,
      accountId,
      index + 1,
      name,
      '',
      `0111${String(2000000 + index * 6151).slice(0, 7)}`,
      index === 0 ? 'محتاج مراجعة على الهندسة. والده بيتابع كل أسبوع.' : '',
      addDays(today, -40 - pick(index, 60)),
    ]);

    // The first half are in the prep groups, the rest in the secondary ones; some take both subjects.
    const own = index < 14 ? [groups[0], ...(index % 3 === 0 ? [] : [groups[1]])] : [groups[2], ...(index % 3 === 0 ? [] : [groups[3]])];
    for (const group of own) {
      await run('insert into center_enrollments (center_id, group_id, student_id) values ($1, $2, $3)', [accountId, group.id, studentId]);

      // The last three weeks of lessons, on the group's own days. A few students miss a lesson now and then.
      for (let ago = 21; ago >= 1; ago--) {
        const day = addDays(today, -ago);
        if (!group.weekdays.includes(weekdayOf(day))) continue;
        await run('insert into center_attendance (center_id, group_id, student_id, day, present) values ($1, $2, $3, $4, $5)', [
          accountId,
          group.id,
          studentId,
          day,
          pick(index * 13 + ago * 7 + group.fee, 8) !== 0,
        ]);
      }

      // Last month is paid by everyone; this month by most, with a few part payments.
      await run('insert into center_payments (id, center_id, student_id, group_id, month, amount, paid_on) values ($1, $2, $3, $4, $5, $6, $7)', [
        crypto.randomUUID(),
        accountId,
        studentId,
        group.id,
        lastMonth,
        group.fee,
        `${lastMonth}-05`,
      ]);
      const paysNow = index % 4 !== 3;
      if (paysNow) {
        await run('insert into center_payments (id, center_id, student_id, group_id, month, amount, paid_on) values ($1, $2, $3, $4, $5, $6, $7)', [
          crypto.randomUUID(),
          accountId,
          studentId,
          group.id,
          month,
          index % 9 === 5 ? group.fee - 150 : group.fee,
          today,
        ]);
      }
    }
  }
}

const storeCatalogue: [category: string, products: [name: string, description: string, price: number, oldPrice: number, picture: string, color: string][]][] = [
  [
    'ملابس',
    [
      ['تيشيرت قطن سادة', 'قطن 100%، مقاسات من M لـ XXL', 220, 280, '👕', '#dbeafe'],
      ['قميص كاروهات', 'قماش تقيل، كم طويل', 380, 0, '👔', '#e0e7ff'],
      ['فستان صيفي', 'خامة خفيفة، ألوان متعددة', 450, 550, '👗', '#fce7f3'],
      ['جاكيت جينز', 'كلاسيك، مقاسات كاملة', 690, 0, '🧥', '#e0f2fe'],
    ],
  ],
  [
    'أحذية وشنط',
    [
      ['كوتشي رياضي', 'نعل طبي مريح، مقاسات 40 لـ 45', 520, 650, '👟', '#dcfce7'],
      ['شنطة يد جلد', 'جلد طبيعي، تلات ألوان', 480, 0, '👜', '#fef3c7'],
      ['شنطة ضهر', 'مناسبة للاب توب 15 بوصة', 350, 0, '🎒', '#fee2e2'],
    ],
  ],
  [
    'إكسسوارات',
    [
      ['ساعة يد', 'ضد المياه، ضمان سنة', 750, 900, '⌚', '#f3e8ff'],
      ['نضارة شمس', 'حماية UV كاملة', 260, 0, '🕶️', '#ffedd5'],
      ['كاب', 'مقاس واحد قابل للتعديل', 120, 0, '🧢', '#e2e8f0'],
      ['حزام جلد', 'جلد طبيعي، إبزيم معدن', 190, 0, '🪢', '#fef9c3'],
    ],
  ],
];

/** A square picture made of a color and one symbol: enough to make a demo catalogue look stocked. */
function tile(picture: string, color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><rect width="320" height="320" fill="${color}"/><text x="160" y="160" font-size="150" text-anchor="middle" dominant-baseline="central">${picture}</text></svg>`;
  return Buffer.from(svg, 'utf8').toString('base64');
}

/**
 * Makes an existing account a store with a stocked catalogue and ten days
 * of orders, a few of them still waiting, so every screen has something to show.
 */
export async function fillStore(run: Run, accountId: string, today: string): Promise<void> {
  await run(
    `insert into stores (id, about, phone, whatsapp, address, delivery_fee, delivery_note)
     values ($1, $2, '01000000000', '01000000000', 'أونلاين · القاهرة', 50, 'التوصيل جوه القاهرة والجيزة خلال يومين')`,
    [accountId, 'ملابس وإكسسوارات بخامات كويسة وأسعار معقولة. المعاينة عند الاستلام، والاستبدال خلال 14 يوم.'],
  );

  const goods: { id: string; name: string; price: number }[] = [];
  for (const [categoryOrder, [category, products]] of storeCatalogue.entries()) {
    const categoryId = crypto.randomUUID();
    await run('insert into store_categories (id, store_id, name, sort_order) values ($1, $2, $3, $4)', [categoryId, accountId, category, categoryOrder + 1]);
    for (const [productOrder, [name, description, price, oldPrice, picture, color]] of products.entries()) {
      const imageId = crypto.randomUUID();
      const productId = crypto.randomUUID();
      goods.push({ id: productId, name, price });
      await run("insert into store_images (id, store_id, mime, data) values ($1, $2, 'image/svg+xml', decode($3, 'base64'))", [imageId, accountId, tile(picture, color)]);
      await run(
        'insert into store_products (id, store_id, category_id, name, description, price, old_price, image_id, sort_order) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [productId, accountId, categoryId, name, description, price, oldPrice, imageId, productOrder + 1],
      );
    }
  }
  // One product is out of stock, so the catalogue shows how that looks.
  await run('update store_products set is_available = false where id = $1', [goods[3].id]);

  const areas = ['مدينة نصر، شارع الطيران', 'المعادي، شارع 9', 'الدقي، شارع التحرير', 'مصر الجديدة، الكوربة', 'فيصل، شارع العشرين', '6 أكتوبر، الحي السابع'];
  let number = 0;
  for (let offset = -10; offset <= 0; offset++) {
    const day = addDays(today, offset);
    const count = offset === 0 ? 4 : 2 + pick(offset + 70, 4);
    for (let index = 0; index < count; index++) {
      const seed = (offset + 30) * 19 + index;
      const orderId = crypto.randomUUID();
      const status = offset === 0 ? (['new', 'new', 'confirmed', 'shipped'] as const)[index] : offset === -1 ? 'shipped' : pick(seed + 9, 11) === 0 ? 'cancelled' : 'done';
      const lines = Array.from({ length: 1 + pick(seed + 4, 3) }, (_, line) => ({
        good: goods[pick(seed * 5 + line * 11, goods.length)],
        quantity: 1 + pick(seed + line, 2),
      })).filter((line, position, all) => all.findIndex((other) => other.good.id === line.good.id) === position);
      const total = lines.reduce((sum, line) => sum + line.good.price * line.quantity, 0);
      const [customer, phone] = people[pick(seed + 6, people.length)];
      number += 1;

      await run(
        `insert into store_orders (id, store_id, number, day, customer_name, customer_phone, address, status, total, delivery_fee, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 50, now() - make_interval(days => $10, mins => $11))`,
        [orderId, accountId, number, day, customer, phone, areas[pick(seed + 2, areas.length)], status, total, -offset, (count - index) * 35],
      );
      for (const line of lines) {
        await run('insert into store_order_items (id, order_id, product_id, name, price, quantity) values ($1, $2, $3, $4, $5, $6)', [
          crypto.randomUUID(),
          orderId,
          line.good.id,
          line.good.name,
          line.good.price,
          line.quantity,
        ]);
      }
    }
  }
}
