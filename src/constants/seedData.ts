import type { Booking, Room, RoomBlock } from '../types/domain';
import {
  addDaysISO,
  getTodayISO,
  parseDateISO,
  syncRoomAllocations,
} from '../domain/bookingLogic';

/**
 * Default authorized staff emails for demo preview and bootstrap fallback.
 * In production, override via VITE_ALLOWED_STAFF_EMAILS and firestore.rules.
 */
export const DEFAULT_ALLOWED_STAFF_EMAILS: string[] = [
  'owner@xinyue.tw',
  'frontdesk@xinyue.tw',
  'manager@xinyue.tw',
];

/**
 * Authentic 14 physical rooms modeled from https://www.xinyue.tw/
 * Physical layout:
 *   Xinyue 3F: E E1 | F
 *   Xinyue 2F: C C1 | D D1
 *   Xinyue 1F: A A1 | B B1
 *   Youde Garden: 獨棟別墅, 獨棟木屋 / 景觀四人兩房木屋
 */
export const INITIAL_XINYUE_ROOMS: Room[] = [
  {
    id: 'room-a',
    code: 'A',
    name: 'A・1F 山景觀 4人套房',
    building: 'xinyue',
    floorLabel: '1F',
    roomType: '1F 4人山景套房',
    standardCapacity: 4,
    maxCapacity: 4,
    standardRate: 4000,
    weekendRate: 5000,
    connectingRoomId: 'room-a1',
    housekeepingStatus: 'clean',
    sortOrder: 1,
    notes: '含早餐；可與 A1 連通成 6 人套房',
    isActive: true,
  },
  {
    id: 'room-a1',
    code: 'A1',
    name: 'A1・1F 2人套房',
    building: 'xinyue',
    floorLabel: '1F',
    roomType: '1F 2人套房',
    standardCapacity: 2,
    maxCapacity: 3,
    standardRate: 2500,
    weekendRate: 3000,
    connectingRoomId: 'room-a',
    housekeepingStatus: 'clean',
    sortOrder: 2,
    notes: '含早餐；加人限1位(5歲以下)$500不加床；可與 A 連通',
    isActive: true,
  },
  {
    id: 'room-b',
    code: 'B',
    name: 'B・1F 山景觀 4人套房',
    building: 'xinyue',
    floorLabel: '1F',
    roomType: '1F 4人山景套房',
    standardCapacity: 4,
    maxCapacity: 4,
    standardRate: 4000,
    weekendRate: 5000,
    connectingRoomId: 'room-b1',
    housekeepingStatus: 'clean',
    sortOrder: 3,
    notes: '含早餐；可與 B1 連通成 6 人套房',
    isActive: true,
  },
  {
    id: 'room-b1',
    code: 'B1',
    name: 'B1・1F 2人套房',
    building: 'xinyue',
    floorLabel: '1F',
    roomType: '1F 2人套房',
    standardCapacity: 2,
    maxCapacity: 3,
    standardRate: 2500,
    weekendRate: 3000,
    connectingRoomId: 'room-b',
    housekeepingStatus: 'clean',
    sortOrder: 4,
    notes: '含早餐；無障礙動線友善，可與 B 連通',
    isActive: true,
  },
  {
    id: 'room-c',
    code: 'C',
    name: 'C・2F 山景樹林 4人套房',
    building: 'xinyue',
    floorLabel: '2F',
    roomType: '2F 4人山景套房',
    standardCapacity: 4,
    maxCapacity: 4,
    standardRate: 4000,
    weekendRate: 5000,
    connectingRoomId: 'room-c1',
    housekeepingStatus: 'clean',
    sortOrder: 5,
    notes: '含早餐；大片觀景窗遠眺山嵐，可與 C1 連通',
    isActive: true,
  },
  {
    id: 'room-c1',
    code: 'C1',
    name: 'C1・2F 樹林景觀 2人套房',
    building: 'xinyue',
    floorLabel: '2F',
    roomType: '2F 2人景觀套房',
    standardCapacity: 2,
    maxCapacity: 3,
    standardRate: 2500,
    weekendRate: 3000,
    connectingRoomId: 'room-c',
    housekeepingStatus: 'clean',
    sortOrder: 6,
    notes: '含早餐；面對翠綠森林景致，可與 C 連通',
    isActive: true,
  },
  {
    id: 'room-d',
    code: 'D',
    name: 'D・2F 山景樹林 4人套房',
    building: 'xinyue',
    floorLabel: '2F',
    roomType: '2F 4人山景套房',
    standardCapacity: 4,
    maxCapacity: 4,
    standardRate: 4000,
    weekendRate: 5000,
    connectingRoomId: 'room-d1',
    housekeepingStatus: 'clean',
    sortOrder: 7,
    notes: '含早餐；可與 D1 連通成 6 人套房',
    isActive: true,
  },
  {
    id: 'room-d1',
    code: 'D1',
    name: 'D1・2F 樹林景觀 2人套房',
    building: 'xinyue',
    floorLabel: '2F',
    roomType: '2F 2人景觀套房',
    standardCapacity: 2,
    maxCapacity: 3,
    standardRate: 2500,
    weekendRate: 3000,
    connectingRoomId: 'room-d',
    housekeepingStatus: 'clean',
    sortOrder: 8,
    notes: '含早餐；溫潤原木裝潢，可與 D 連通',
    isActive: true,
  },
  {
    id: 'room-e',
    code: 'E',
    name: 'E・3F 山景樹林 4人套房',
    building: 'xinyue',
    floorLabel: '3F',
    roomType: '3F 4人山景套房',
    standardCapacity: 4,
    maxCapacity: 4,
    standardRate: 5000,
    weekendRate: 6000,
    connectingRoomId: 'room-e1',
    housekeepingStatus: 'clean',
    sortOrder: 9,
    notes: '含早餐；高樓層絕佳視野，可與 E1 連通成 6 人套房',
    isActive: true,
  },
  {
    id: 'room-e1',
    code: 'E1',
    name: 'E1・3F 樹林景觀 2人套房',
    building: 'xinyue',
    floorLabel: '3F',
    roomType: '3F 2人景觀套房',
    standardCapacity: 2,
    maxCapacity: 3,
    standardRate: 3500,
    weekendRate: 4000,
    connectingRoomId: 'room-e',
    housekeepingStatus: 'clean',
    sortOrder: 10,
    notes: '含早餐；高樓層靜謐雙人套房，可與 E 連通',
    isActive: true,
  },
  {
    id: 'room-f',
    code: 'F',
    name: 'F・3F 山景觀 4人套房',
    building: 'xinyue',
    floorLabel: '3F',
    roomType: '3F 4人山景套房',
    standardCapacity: 4,
    maxCapacity: 5,
    standardRate: 5000,
    weekendRate: 6000,
    housekeepingStatus: 'dirty',
    sortOrder: 11,
    notes: '含早餐；3F 獨立景觀陽台',
    isActive: true,
  },
  {
    id: 'room-villa-10',
    code: '獨棟別墅',
    name: '侑德園・獨棟別墅（8~10人）',
    building: 'youde',
    floorLabel: '獨棟',
    roomType: '獨棟包棟別墅（依人數計價）',
    standardCapacity: 10,
    maxCapacity: 12,
    standardRate: 8000,
    weekendRate: 10000,
    rateTiers: [
      { label: '8人以下', maxGuests: 8, standardRate: 6000, weekendRate: 10000 },
      { label: '9~10人', maxGuests: 10, standardRate: 8000, weekendRate: 10000 },
    ],
    housekeepingStatus: 'clean',
    sortOrder: 12,
    notes: '適合家族包棟；淡季 8 人以下平日 $6,000、旺季 10 人平日 $8,000、假日 $10,000',
    isActive: true,
  },
  {
    id: 'room-cabin-24',
    code: '獨棟木屋',
    name: '侑德園・獨棟小木屋（2~4人）',
    building: 'youde',
    floorLabel: '獨棟',
    roomType: '獨棟小木屋（依人數計價）',
    standardCapacity: 2,
    maxCapacity: 5,
    standardRate: 2500,
    weekendRate: 3500,
    rateTiers: [
      { label: '2人入住', maxGuests: 2, standardRate: 2500, weekendRate: 3500 },
      { label: '4人入住', maxGuests: 4, standardRate: 3000, weekendRate: 4000 },
    ],
    housekeepingStatus: 'clean',
    sortOrder: 13,
    notes: '同一實體木屋依人數計價；附獨立景觀庭園、簡易瓦斯爐與泡茶用具',
    isActive: true,
  },
  {
    id: 'room-cabin-4-2r',
    code: '景觀四人兩房木屋',
    name: '侑德園・景觀四人兩房木屋',
    building: 'youde',
    floorLabel: '獨棟',
    roomType: '景觀四人兩房木屋',
    standardCapacity: 4,
    maxCapacity: 5,
    standardRate: 3500,
    weekendRate: 4500,
    housekeepingStatus: 'clean',
    sortOrder: 14,
    notes: '兩間獨立臥室、兩台電視、獨立景觀庭園與啤酒桌',
    isActive: true,
  },
  {
    id: 'room-cabin-view-4',
    code: '景觀四人木屋',
    name: '侑德園・景觀木屋（2~4人）',
    building: 'youde',
    floorLabel: '獨棟',
    roomType: '景觀木屋（依人數計價）',
    standardCapacity: 4,
    maxCapacity: 5,
    standardRate: 3000,
    weekendRate: 4000,
    rateTiers: [
      { label: '2人入住', maxGuests: 2, standardRate: 2500, weekendRate: 3500 },
      { label: '4人入住', maxGuests: 4, standardRate: 3000, weekendRate: 4000 },
    ],
    housekeepingStatus: 'clean',
    sortOrder: 15,
    notes: '位於景觀台右下方；依人數提供 2人/4人方案，面向山谷視野，附獨立休憩庭園',
    isActive: true,
  },
];

const DEMO_GUEST_POOL: ReadonlyArray<{
  name: string;
  phone: string;
  notes?: string;
}> = [
  { name: '陳柏宇家族', phone: '0912-345-678', notes: '約 15:30 抵達，需兒童澡盆' },
  { name: '張志豪', phone: '0933-510-892', notes: '老顧客回訪，喜歡高樓層安靜房' },
  { name: '蔡宗翰家族', phone: '0911-607-419', notes: '預計 16:00 抵達，庭院借用泡茶組' },
  { name: '許雅婷團體', phone: '0987-332-514', notes: '親友出遊同行' },
  { name: '林美玲', phone: '0922-418-603', notes: '蛋奶素（1位）' },
  { name: '楊家豪', phone: '0935-702-914', notes: '自行開車上山，約 15:00 入住' },
  { name: '廖婉君', phone: '0916-834-225', notes: '全素（2位）' },
  { name: '郭俊宏', phone: '0958-193-447' },
  { name: '洪詩涵', phone: '0975-620-318', notes: '不需早餐（一早出發爬神木群）' },
  { name: '曾冠宇', phone: '0910-559-802' },
  { name: '謝佳蓉', phone: '0926-741-950', notes: '帶長輩同行，請協助安排低樓層優先' },
  { name: '徐文傑', phone: '0939-280-611' },
  { name: '邱怡君', phone: '0966-412-789', notes: '國旅卡結帳' },
  { name: '羅志明家族', phone: '0918-305-472', notes: '慶生聚會，約 16:30 抵達' },
  { name: '葉曉琪', phone: '0932-847-166' },
  { name: '簡宏達', phone: '0952-613-294', notes: '不吃牛肉' },
  { name: '范姜宇', phone: '0978-904-531' },
  { name: '高佩儀', phone: '0915-772-380', notes: '約 17:00 抵達，已告知山區夜間較涼' },
  { name: '呂建志', phone: '0929-146-823' },
  { name: '蘇雅雯', phone: '0961-508-347', notes: '老顧客回訪' },
  { name: '潘威廷', phone: '0937-219-664' },
  { name: '賴淑華家族', phone: '0919-884-120', notes: '家族賞景旅遊' },
  { name: '江宗憲', phone: '0923-451-798' },
  { name: '魏子晴', phone: '0988-276-405', notes: '素食早餐（2位）' },
  { name: '莊明德', phone: '0917-630-519' },
  { name: '游佳慧', phone: '0953-912-084' },
];

const CONNECTING_ROOM_PAIRS: ReadonlyArray<[string, string]> = [
  ['room-a', 'room-a1'],
  ['room-b', 'room-b1'],
  ['room-c', 'room-c1'],
  ['room-d', 'room-d1'],
  ['room-e', 'room-e1'],
];

const WEEKDAY_ROOM_ROTATION: readonly string[] = [
  'room-a',
  'room-cabin-24',
  'room-c',
  'room-b1',
  'room-cabin-view-4',
  'room-d',
  'room-a1',
  'room-e1',
  'room-b',
  'room-cabin-4-2r',
  'room-c1',
  'room-f',
  'room-e',
  'room-villa-10',
  'room-d1',
];

const SATURDAY_TARGETS = [13, 15, 11, 12, 10] as const;
const WEEKDAY_TARGETS = [3, 2, 3, 2, 2, 3] as const;
const STAFF_EMAILS = ['owner@xinyue.tw', 'frontdesk@xinyue.tw', 'manager@xinyue.tw'] as const;

function nextWeekdayOffset(today: string, preferredOffset: number): number {
  let offset = preferredOffset;
  while (parseDateISO(addDaysISO(today, offset)).getDay() === 6) {
    offset += 1;
  }
  return offset;
}

/**
 * Generates sample maintenance room blocks on non-Saturday weekdays so Saturday capacity stays realistic.
 */
export function buildInitialDemoRoomBlocks(): RoomBlock[] {
  const today = getTodayISO();
  const nowIso = new Date().toISOString();

  const blk1StartOffset = nextWeekdayOffset(today, 2);
  const blk1Days =
    parseDateISO(addDaysISO(today, blk1StartOffset + 1)).getDay() === 6 ? 1 : 2;
  const blk2StartOffset = nextWeekdayOffset(today, 16);

  return [
    {
      id: 'blk-demo-1',
      roomId: 'room-d1',
      startDate: addDaysISO(today, blk1StartOffset),
      endDate: addDaysISO(today, blk1StartOffset + blk1Days),
      reason: '冷氣清洗保養',
      createdAt: nowIso,
      updatedByEmail: 'owner@xinyue.tw',
    },
    {
      id: 'blk-demo-2',
      roomId: 'room-cabin-24',
      startDate: addDaysISO(today, blk2StartOffset),
      endDate: addDaysISO(today, blk2StartOffset + 1),
      reason: '木屋護木漆保養',
      createdAt: nowIso,
      updatedByEmail: 'owner@xinyue.tw',
    },
  ];
}

/**
 * Generates a realistic, conflict-free 1-month demo schedule:
 * - Weekdays (Sun–Fri): 2–3 rooms occupied per night
 * - Saturdays (Holidays): 10–15 rooms occupied per night (including 1 full-house 15/15 Saturday)
 * - Rich operational coverage: check-ins, check-outs, stayover, overdue & awaiting deposits, returning guests, and 1 cancelled record.
 */
export function buildInitialDemoBookings(): Booking[] {
  const today = getTodayISO();
  const nowIso = new Date().toISOString();
  const roomMap = new Map(INITIAL_XINYUE_ROOMS.map((r) => [r.id, r]));
  const blocks = buildInitialDemoRoomBlocks();

  const occupied = new Set<string>();
  const nightBookedCount = new Map<string, number>();

  for (const blk of blocks) {
    let cur = blk.startDate;
    while (cur < blk.endDate) {
      occupied.add(`${blk.roomId}|${cur}`);
      cur = addDaysISO(cur, 1);
    }
  }

  const isFree = (roomIds: string[], checkIn: string, checkOut: string): boolean => {
    for (const rid of roomIds) {
      let cur = checkIn;
      while (cur < checkOut) {
        if (occupied.has(`${rid}|${cur}`)) return false;
        cur = addDaysISO(cur, 1);
      }
    }
    return true;
  };

  const reserve = (roomIds: string[], checkIn: string, checkOut: string): void => {
    for (const rid of roomIds) {
      let cur = checkIn;
      while (cur < checkOut) {
        occupied.add(`${rid}|${cur}`);
        nightBookedCount.set(cur, (nightBookedCount.get(cur) || 0) + 1);
        cur = addDaysISO(cur, 1);
      }
    }
  };

  const bookings: Booking[] = [];
  let seq = 1;
  let guestCursor = 0;

  const pushBooking = (params: {
    id?: string;
    roomIds: string[];
    checkInDate: string;
    checkOutDate: string;
    guestName?: string;
    guestPhone?: string;
    paymentStatus: Booking['paymentStatus'];
    status: Booking['status'];
    depositDueDate: string;
    notes?: string;
    reserveRooms?: boolean;
  }): void => {
    const id = params.id ?? `bk-demo-${seq++}`;
    const poolItem = DEMO_GUEST_POOL[guestCursor % DEMO_GUEST_POOL.length];
    guestCursor += 1;

    const allocations = syncRoomAllocations(
      params.roomIds,
      INITIAL_XINYUE_ROOMS,
      params.checkInDate,
      params.checkOutDate
    );
    const totalAmount = allocations.reduce((sum, a) => sum + a.adjustedPrice, 0);
    const depositPaid =
      params.paymentStatus === 'paid_in_full'
        ? totalAmount
        : params.paymentStatus === 'deposit_paid'
          ? Math.round(totalAmount * 0.5)
          : 0;
    const totalGuests = allocations.reduce((sum, a) => sum + a.guests, 0);
    const children = totalGuests >= 5 && seq % 2 === 0 ? 1 : 0;
    const adults = Math.max(1, totalGuests - children);
    const transferLastFour =
      params.paymentStatus === 'unpaid'
        ? ''
        : String(1100 + ((seq * 733) % 8800));

    if (params.reserveRooms !== false && params.status !== 'cancelled') {
      reserve(params.roomIds, params.checkInDate, params.checkOutDate);
    }

    bookings.push({
      id,
      roomIds: params.roomIds,
      roomAllocations: allocations,
      guestName: params.guestName ?? poolItem.name,
      guestPhone: params.guestPhone ?? poolItem.phone,
      checkInDate: params.checkInDate,
      checkOutDate: params.checkOutDate,
      adults,
      children,
      totalAmount,
      depositPaid,
      depositDueDate: params.depositDueDate,
      transferLastFour,
      paymentStatus: params.paymentStatus,
      status: params.status,
      notes: params.notes ?? poolItem.notes ?? '',
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedByEmail: STAFF_EMAILS[seq % STAFF_EMAILS.length],
    });
  };

  /* 1. Past & Today-Checkout operational anchors (do not occupy tonight) */
  pushBooking({
    id: 'bk-demo-checkout-pending',
    roomIds: ['room-c1'],
    checkInDate: addDaysISO(today, -1),
    checkOutDate: today,
    guestName: '黃淑芬',
    guestPhone: '0955-204-771',
    paymentStatus: 'deposit_paid',
    status: 'checked_in',
    depositDueDate: addDaysISO(today, -4),
    notes: '退房前需結清尾款（國旅卡）',
    reserveRooms: false,
  });

  pushBooking({
    id: 'bk-demo-checkout-done',
    roomIds: ['room-f'],
    checkInDate: addDaysISO(today, -2),
    checkOutDate: today,
    guestName: '王建民',
    guestPhone: '0918-882-135',
    paymentStatus: 'paid_in_full',
    status: 'checked_out',
    depositDueDate: addDaysISO(today, -6),
    notes: '上午 10:15 已退房',
    reserveRooms: false,
  });

  pushBooking({
    id: 'bk-demo-cancelled',
    roomIds: ['room-b'],
    checkInDate: today,
    checkOutDate: addDaysISO(today, 2),
    guestName: '鄭宇軒',
    guestPhone: '0921-509-118',
    paymentStatus: 'unpaid',
    status: 'cancelled',
    depositDueDate: addDaysISO(today, -2),
    notes: '行程變更取消',
    reserveRooms: false,
  });

  /* 2. Compute per-night occupancy targets for the next 31 nights (today .. today + 30) */
  const HORIZON_DAYS = 31;
  const targetByDate = new Map<string, number>();
  let satIdx = 0;
  let wkIdx = 0;

  for (let offset = 0; offset < HORIZON_DAYS; offset += 1) {
    const dateISO = addDaysISO(today, offset);
    const isSat = parseDateISO(dateISO).getDay() === 6;
    if (isSat) {
      targetByDate.set(dateISO, SATURDAY_TARGETS[satIdx % SATURDAY_TARGETS.length]);
      satIdx += 1;
    } else {
      targetByDate.set(dateISO, WEEKDAY_TARGETS[wkIdx % WEEKDAY_TARGETS.length]);
      wkIdx += 1;
    }
  }

  /* 3. Curated Today operational stays (stayover + overdue arrival + turnover arrival = 3 rooms tonight) */
  const todayTarget = targetByDate.get(today) || 3;
  if (todayTarget >= 3) {
    pushBooking({
      id: 'bk-demo-inhouse',
      roomIds: ['room-cabin-4-2r'],
      checkInDate: addDaysISO(today, -1),
      checkOutDate: addDaysISO(today, 1),
      guestName: '吳佩珊',
      guestPhone: '0972-194-330',
      paymentStatus: 'deposit_paid',
      status: 'checked_in',
      depositDueDate: addDaysISO(today, -4),
      notes: '蛋奶素（2位）',
    });

    pushBooking({
      id: 'bk-demo-overdue-today',
      roomIds: ['room-e'],
      checkInDate: today,
      checkOutDate: addDaysISO(today, 1),
      guestName: '林佳穎',
      guestPhone: '0928-761-204',
      paymentStatus: 'unpaid',
      status: 'confirmed',
      depositDueDate: addDaysISO(today, -1),
      notes: '尚未匯款，請去電確認今日是否入住',
    });

    pushBooking({
      id: 'bk-demo-turnover-today',
      roomIds: ['room-f'],
      checkInDate: today,
      checkOutDate: addDaysISO(today, 1),
      guestName: '周明哲',
      guestPhone: '0919-220-883',
      paymentStatus: 'deposit_paid',
      status: 'confirmed',
      depositDueDate: addDaysISO(today, -2),
      notes: '約 15:00 抵達（接續上午 F 房退房）',
    });
  }

  /* 4. Fill Weekday nights (strictly 2–3 rooms per weekday night across the full month) */
  let roomCursor = 0;
  let overdueBudget = 2;

  for (let offset = 0; offset < HORIZON_DAYS; offset += 1) {
    const dateISO = addDaysISO(today, offset);
    if (parseDateISO(dateISO).getDay() === 6) continue;

    const target = targetByDate.get(dateISO) || 2;
    let safety = 0;
    while ((nightBookedCount.get(dateISO) || 0) < target && safety < 24) {
      safety += 1;
      const candidateId =
        WEEKDAY_ROOM_ROTATION[roomCursor % WEEKDAY_ROOM_ROTATION.length];
      roomCursor += 1;

      const nextISO = addDaysISO(dateISO, 1);
      const nextTarget = targetByDate.get(nextISO) || 0;
      const canSpanTwo =
        offset + 1 < HORIZON_DAYS &&
        (nightBookedCount.get(nextISO) || 0) < nextTarget &&
        (offset + roomCursor) % 3 === 0;
      const checkOut = canSpanTwo ? addDaysISO(dateISO, 2) : nextISO;

      if (!isFree([candidateId], dateISO, checkOut)) {
        if (!isFree([candidateId], dateISO, nextISO)) continue;
      }
      const finalCheckOut = isFree([candidateId], dateISO, checkOut)
        ? checkOut
        : nextISO;

      let paymentStatus: Booking['paymentStatus'] = 'deposit_paid';
      let depositDueDate = addDaysISO(dateISO, -3);
      if (offset >= 2 && offset <= 6 && overdueBudget > 0) {
        paymentStatus = 'unpaid';
        depositDueDate = addDaysISO(today, -1);
        overdueBudget -= 1;
      } else if (offset >= 3 && seq % 4 === 0) {
        paymentStatus = 'unpaid';
        depositDueDate = addDaysISO(today, Math.min(3, offset - 1));
      } else if (seq % 3 === 0) {
        paymentStatus = 'paid_in_full';
      }

      pushBooking({
        roomIds: [candidateId],
        checkInDate: dateISO,
        checkOutDate: finalCheckOut,
        paymentStatus,
        status: offset === 0 && seq % 2 === 0 ? 'checked_in' : 'confirmed',
        depositDueDate,
      });
    }
  }

  /* 5. Fill Saturday nights (10–15 rooms per Saturday night, mixing multi-room groups & cabins) */
  let satRotation = 0;
  for (let offset = 0; offset < HORIZON_DAYS; offset += 1) {
    const satISO = addDaysISO(today, offset);
    if (parseDateISO(satISO).getDay() !== 6) continue;

    const nextISO = addDaysISO(satISO, 1);
    const satTarget = targetByDate.get(satISO) || 12;

    // Add 1–2 connecting multi-room family bookings per Saturday when slots allow
    for (let p = 0; p < 2; p += 1) {
      const current = nightBookedCount.get(satISO) || 0;
      if (satTarget - current < 2) break;
      const pair =
        CONNECTING_ROOM_PAIRS[(satRotation + p) % CONNECTING_ROOM_PAIRS.length];
      if (isFree([...pair], satISO, nextISO)) {
        pushBooking({
          roomIds: [...pair],
          checkInDate: satISO,
          checkOutDate: nextISO,
          paymentStatus: p === 0 ? 'deposit_paid' : 'paid_in_full',
          status: offset === 0 ? 'checked_in' : 'confirmed',
          depositDueDate: addDaysISO(satISO, -4),
          notes: `連通房型（${pair.map((id) => roomMap.get(id)?.code || id).join('+')}）家族入住`,
        });
      }
    }

    // Fill remaining Saturday rooms up to satTarget (10–15 rooms)
    const allIds = INITIAL_XINYUE_ROOMS.map((r) => r.id);
    for (let i = 0; i < allIds.length; i += 1) {
      const current = nightBookedCount.get(satISO) || 0;
      if (current >= satTarget) break;
      const rid = allIds[(i + satRotation * 3) % allIds.length];
      if (!isFree([rid], satISO, nextISO)) continue;

      const payCycle = (i + satRotation) % 5;
      const paymentStatus: Booking['paymentStatus'] =
        payCycle === 0
          ? 'paid_in_full'
          : payCycle === 4 && offset >= 4
            ? 'unpaid'
            : 'deposit_paid';

      pushBooking({
        roomIds: [rid],
        checkInDate: satISO,
        checkOutDate: nextISO,
        paymentStatus,
        status: offset === 0 && i < 4 ? 'checked_in' : 'confirmed',
        depositDueDate:
          paymentStatus === 'unpaid'
            ? addDaysISO(today, 2)
            : addDaysISO(satISO, -5),
      });
    }
    satRotation += 1;
  }

  return bookings;
}
