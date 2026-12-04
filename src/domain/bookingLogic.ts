import {
  APP_BRAND,
  BOOKING_SOURCE_LABELS,
  BOOKING_SOURCE_ORDER,
  DEFAULT_REMITTANCE_CONFIG,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_ORDER,
  WEEKDAY_ZH,
} from '../constants/labels';
import type {
  Booking,
  BookingConflict,
  BookingInput,
  BookingSource,
  BreakfastDietaryNote,
  BreakfastSummary,
  DepositTrackingState,
  GuestHistoryMatch,
  GuestsAnalyticsSummary,
  HousekeepingRoomItem,
  HousekeepingSectionKey,
  HousekeepingStatus,
  MonthlyStatsSummary,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  PeriodDailyRevenuePoint,
  PeriodPerformanceReport,
  PeriodRoomPerformance,
  ReconciliationEntry,
  ReconciliationSummary,
  RemittanceConfig,
  Room,
  RoomAllocation,
  RoomBlock,
  RoomBlockConflict,
  RoomBlockInput,
  RoomRateOption,
  SourcePerformanceItem,
} from '../types/domain';

export const EXTRA_BED_NIGHTLY_FEE = 500;
export const FOUR_PERSON_TWO_GUEST_DISCOUNT = 500;

/**
 * Formats a Date object in local time as YYYY-MM-DD.
 */
export function formatDateISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns today's date in local time as YYYY-MM-DD.
 */
export function getTodayISO(): string {
  return formatDateISO(new Date());
}

/**
 * Checks whether a string is a strictly valid YYYY-MM-DD calendar date.
 */
export function isValidDateISO(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

/**
 * Parses flexible manual date inputs (YYYY-MM-DD, YYYY/M/D, YYYYMMDD) into YYYY-MM-DD.
 */
export function parseFlexibleDateInput(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned) {
    return null;
  }

  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(cleaned);
  if (compact) {
    const candidate = `${compact[1]}-${compact[2]}-${compact[3]}`;
    return isValidDateISO(candidate) ? candidate : null;
  }

  const delimited = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(cleaned);
  if (delimited) {
    const candidate = `${delimited[1]}-${delimited[2].padStart(2, '0')}-${delimited[3].padStart(2, '0')}`;
    return isValidDateISO(candidate) ? candidate : null;
  }

  return null;
}

/**
 * Formats Taiwanese mobile and landline numbers uniformly without requiring users to type hyphens.
 */
export function formatTaiwanPhone(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed.startsWith('+')) {
    return trimmed.replace(/\s+/g, ' ');
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('09')) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10 && digits.startsWith('02')) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 9 && digits.startsWith('0')) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  }
  if (digits.length === 10 && digits.startsWith('0')) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return trimmed;
}

/**
 * Parses a YYYY-MM-DD string into a local Date at midnight to avoid UTC shifts.
 */
export function parseDateISO(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * Adds a number of calendar days to a YYYY-MM-DD date string.
 */
export function addDaysISO(iso: string, deltaDays: number): string {
  if (!isValidDateISO(iso)) {
    return getTodayISO();
  }
  const date = parseDateISO(iso);
  date.setDate(date.getDate() + deltaDays);
  return formatDateISO(date);
}

/**
 * Returns the number of nights between check-in and check-out.
 */
export function getNightsCount(checkInDate: string, checkOutDate: string): number {
  if (!isValidDateISO(checkInDate) || !isValidDateISO(checkOutDate)) {
    return 0;
  }
  const start = parseDateISO(checkInDate).getTime();
  const end = parseDateISO(checkOutDate).getTime();
  return Math.round((end - start) / 86_400_000);
}

/**
 * Enumerates every occupied night [checkInDate, checkOutDate).
 */
export function enumerateOccupiedNights(
  checkInDate: string,
  checkOutDate: string
): string[] {
  const nights = getNightsCount(checkInDate, checkOutDate);
  if (nights <= 0) {
    return [];
  }
  const dates: string[] = [];
  for (let i = 0; i < nights; i += 1) {
    dates.push(addDaysISO(checkInDate, i));
  }
  return dates;
}

/**
 * Generates an array of consecutive YYYY-MM-DD strings starting from startDate.
 */
export function generateDateRange(startDate: string, days: number): string[] {
  const result: string[] = [];
  for (let i = 0; i < days; i += 1) {
    result.push(addDaysISO(startDate, i));
  }
  return result;
}

/**
 * Guesthouse holiday convention: only Saturday (6) nights default to holiday/weekend rates.
 */
export function isWeekendNight(dateISO: string): boolean {
  const day = parseDateISO(dateISO).getDay();
  return day === 6;
}

/**
 * Returns true if a night should use holiday pricing (Saturday OR custom special holiday/peak date).
 */
export function isHolidayNight(
  dateISO: string,
  specialHolidayDates: readonly string[] = []
): boolean {
  if (isWeekendNight(dateISO)) {
    return true;
  }
  return specialHolidayDates.includes(dateISO);
}

/**
 * Builds the selectable base occupancy pricing plans for a room per xinyue.tw:
 * - Tiered rooms (e.g. 獨棟別墅 8人以下/9~10人, 獨棟木屋 2人/4人, 景觀四人木屋 2人/4人): each official occupancy tier
 * - Fixed-capacity rooms (A~F 4人套房, A1~E1 2人套房, 景觀四人兩房木屋 4人): single official standard tier
 * Extra beds / extra guests are handled orthogonally via extraBedCount (+$500/person/night).
 */
export function getRoomRateOptions(room: Room): RoomRateOption[] {
  if (room.rateTiers && room.rateTiers.length > 0) {
    const sorted = room.rateTiers.toSorted((a, b) => a.maxGuests - b.maxGuests);
    return sorted.map((tier, idx) => ({
      key: `tier_${idx}`,
      label: tier.label.replace('入住', ''),
      guests: tier.maxGuests,
      extraBed: false,
      standardRate: tier.standardRate,
      weekendRate: tier.weekendRate,
    }));
  }

  return [
    {
      key: 'standard',
      label: `${room.standardCapacity}人`,
      guests: room.standardCapacity,
      extraBed: false,
      standardRate: room.standardRate,
      weekendRate: room.weekendRate,
    },
  ];
}

/**
 * Returns the default base occupancy plan for a newly selected room.
 * For multi-tier rooms, prefers the tier matching standardCapacity (e.g., 9~10人 for villa, 4人 for 景觀四人木屋, 2人 for 獨棟木屋).
 */
export function getDefaultRoomRateOption(room: Room): RoomRateOption {
  const options = getRoomRateOptions(room);
  const matchingStandard = options.find((opt) => opt.guests === room.standardCapacity);
  return matchingStandard || options.find((opt) => opt.key === 'standard') || options[0];
}

/**
 * Normalizes a RoomAllocation's extra-bed guest count with backwards compatibility for legacy boolean extraBed.
 */
export function getRoomExtraBedCount(
  alloc: Pick<RoomAllocation, 'extraBed' | 'extraBedCount'>
): number {
  if (typeof alloc.extraBedCount === 'number' && Number.isFinite(alloc.extraBedCount)) {
    return Math.max(0, Math.round(alloc.extraBedCount));
  }
  return alloc.extraBed ? 1 : 0;
}

/**
 * Formats a concise human-readable occupancy + extra-bed label for display & confirmation messages.
 */
export function formatRoomAllocationLabel(
  baseLabel: string,
  extraBedCount: number
): string {
  const safeCount = Math.max(0, Math.round(extraBedCount));
  return safeCount > 0 ? `${baseLabel} + 加床${safeCount}人` : baseLabel;
}

/**
 * Calculates total stay price for one room under a specific base occupancy option,
 * taking custom special holiday/peak dates into account.
 */
export function calculateRoomOptionStayPrice(
  option: Pick<RoomRateOption, 'standardRate' | 'weekendRate'>,
  checkInDate: string,
  checkOutDate: string,
  specialHolidayDates: readonly string[] = []
): number {
  const nights = enumerateOccupiedNights(checkInDate, checkOutDate);
  if (nights.length === 0) {
    return 0;
  }
  return nights.reduce(
    (sum, night) =>
      sum +
      (isHolidayNight(night, specialHolidayDates)
        ? option.weekendRate
        : option.standardRate),
    0
  );
}

/**
 * Calculates total stay price for one room including multi-person extra-bed fees ($500/person/night).
 */
export function calculateRoomAllocationStayPrice(
  option: Pick<RoomRateOption, 'standardRate' | 'weekendRate'>,
  extraBedCount: number,
  checkInDate: string,
  checkOutDate: string,
  specialHolidayDates: readonly string[] = []
): number {
  const nights = getNightsCount(checkInDate, checkOutDate);
  if (nights <= 0) {
    return 0;
  }
  const basePrice = calculateRoomOptionStayPrice(
    option,
    checkInDate,
    checkOutDate,
    specialHolidayDates
  );
  const safeExtra = Math.max(0, Math.round(extraBedCount));
  return basePrice + safeExtra * EXTRA_BED_NIGHTLY_FEE * nights;
}

const AUTO_EXTRA_BED_NOTE_RE = /\[加床：[^\]]*\]/g;

/**
 * Synchronizes an auto-managed `[加床：...]` tag inside booking notes without disturbing manual staff notes.
 */
export function syncExtraBedNotes(
  currentNotes: string,
  allocations: RoomAllocation[],
  roomMap: Map<string, Room>
): string {
  const extraEntries = allocations
    .map((alloc) => ({
      code: roomMap.get(alloc.roomId)?.code || alloc.roomId,
      count: getRoomExtraBedCount(alloc),
    }))
    .filter((entry) => entry.count > 0);

  const cleaned = currentNotes
    .replace(AUTO_EXTRA_BED_NOTE_RE, '')
    .replace(/^[；;、\s]+|[；;、\s]+$/g, '')
    .replace(/[；;]{2,}/g, '；')
    .trim();

  if (extraEntries.length === 0) {
    return cleaned;
  }

  const tag = `[加床：${extraEntries.map((e) => `${e.code} +${e.count}人`).join('、')}]`;
  return cleaned ? `${tag}；${cleaned}` : tag;
}

/**
 * Builds or updates per-room allocations when room selection or stay dates change.
 */
export function syncRoomAllocations(
  roomIds: string[],
  rooms: Room[],
  checkInDate: string,
  checkOutDate: string,
  previousAllocations: RoomAllocation[] = [],
  specialHolidayDates: readonly string[] = []
): RoomAllocation[] {
  const prevMap = new Map(previousAllocations.map((a) => [a.roomId, a]));
  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  return roomIds
    .map((roomId): RoomAllocation | null => {
      const room = roomMap.get(roomId);
      if (!room) {
        return null;
      }
      const prev = prevMap.get(roomId);
      const options = getRoomRateOptions(room);
      const isLegacyExtraBedKey = prev?.rateOptionKey === 'extra_bed';
      const chosenOption =
        (prev && !isLegacyExtraBedKey && options.find((opt) => opt.key === prev.rateOptionKey)) ||
        (isLegacyExtraBedKey ? options[options.length - 1] : getDefaultRoomRateOption(room));
      const extraBedCount = prev
        ? Math.max(getRoomExtraBedCount(prev), isLegacyExtraBedKey ? 1 : 0)
        : 0;

      const nextOriginal = calculateRoomAllocationStayPrice(
        chosenOption,
        extraBedCount,
        checkInDate,
        checkOutDate,
        specialHolidayDates
      );
      const hadCustomDiscount =
        prev !== undefined && prev.adjustedPrice !== prev.originalPrice;

      return {
        roomId,
        rateOptionKey: chosenOption.key,
        rateOptionLabel: formatRoomAllocationLabel(chosenOption.label, extraBedCount),
        guests: chosenOption.guests + extraBedCount,
        extraBed: extraBedCount > 0,
        extraBedCount,
        originalPrice: nextOriginal,
        adjustedPrice: hadCustomDiscount ? prev.adjustedPrice : nextOriginal,
      };
    })
    .filter((item): item is RoomAllocation => item !== null);
}

/**
 * Looks up past non-cancelled stays matching a phone number to recognize returning guests.
 */
export function findReturningGuestByPhone(
  phoneInput: string,
  bookings: Booking[],
  excludeBookingId?: string
): GuestHistoryMatch | null {
  const digits = phoneInput.replace(/\D/g, '');
  if (digits.length < 8) {
    return null;
  }
  const matches = bookings
    .filter((b) => {
      if (b.id === excludeBookingId || b.status === 'cancelled') {
        return false;
      }
      return b.guestPhone.replace(/\D/g, '') === digits;
    })
    .sort((a, b) => b.checkInDate.localeCompare(a.checkInDate));

  if (matches.length === 0) {
    return null;
  }
  const latest = matches[0];
  return {
    guestName: latest.guestName,
    guestPhone: latest.guestPhone,
    visitCount: matches.length,
    lastCheckIn: latest.checkInDate,
    lastNotes: latest.notes,
  };
}

/**
 * Returns all non-cancelled stays matching a guest's phone number, newest first,
 * so the Booking View can render an expandable returning-guest stay timeline.
 */
export function getGuestStayHistory(
  phoneInput: string,
  bookings: Booking[],
  excludeBookingId?: string
): Booking[] {
  const digits = phoneInput.replace(/\D/g, '');
  if (digits.length < 8) {
    return [];
  }
  return bookings
    .filter((b) => {
      if (b.id === excludeBookingId || b.status === 'cancelled') {
        return false;
      }
      return b.guestPhone.replace(/\D/g, '') === digits;
    })
    .sort((a, b) => b.checkInDate.localeCompare(a.checkInDate));
}

/**
 * Generates a ready-to-send Traditional Chinese booking confirmation & bank transfer message
 * for LINE or SMS after taking a reservation, using the configurable remittance settings.
 */
export function buildConfirmationMessageZh(
  booking: Booking,
  rooms: Room[],
  remittance: RemittanceConfig = DEFAULT_REMITTANCE_CONFIG
): string {
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const nights = getNightsCount(booking.checkInDate, booking.checkOutDate);
  const balance = getBalanceDue(booking);
  const suggestedDeposit = Math.round(booking.totalAmount * 0.5);

  const roomLines = booking.roomAllocations
    .map((alloc) => {
      const room = roomMap.get(alloc.roomId);
      const name = room ? room.name : alloc.roomId;
      const opt = alloc.rateOptionLabel ? `（${alloc.rateOptionLabel}）` : '';
      return `・${name}${opt}`;
    })
    .join('\n');

  const paymentBlock =
    booking.paymentStatus === 'paid_in_full'
      ? `・付款狀態：已付清（${formatCurrencyTWD(booking.totalAmount)}）`
      : booking.paymentStatus === 'deposit_paid'
        ? `・總金額：${formatCurrencyTWD(booking.totalAmount)}\n・已收訂金：${formatCurrencyTWD(booking.depositPaid)}\n・現場尾款：${formatCurrencyTWD(balance)}`
        : `・總金額：${formatCurrencyTWD(booking.totalAmount)}\n・訂金（50%）：${formatCurrencyTWD(suggestedDeposit)}\n・匯款期限：${formatShortDateZh(booking.depositDueDate, WEEKDAY_ZH)} 前\n\n【匯款資訊】\n銀行代碼：${remittance.bankCode}（${remittance.bankName}）\n帳號：${remittance.accountNumber}\n戶名：${remittance.accountHolder}\n※ 匯款完成後請回覆帳號後四碼或來電 ${remittance.contactPhones} 確認，謝謝您！`;

  return [
    `【${APP_BRAND.title} 訂房確認通知】`,
    `${booking.guestName} 您好，感謝您的預訂，以下為本次訂房資訊：`,
    '',
    `・入住日期：${formatShortDateZh(booking.checkInDate, WEEKDAY_ZH)}`,
    `・退房日期：${formatShortDateZh(booking.checkOutDate, WEEKDAY_ZH)}（共 ${nights} 晚）`,
    `・入住人數：大人 ${booking.adults} 位${booking.children > 0 ? `、孩童 ${booking.children} 位` : ''}`,
    `・預訂房型：`,
    roomLines,
    paymentBlock,
    '',
    remittance.extraLineNote?.trim() || DEFAULT_REMITTANCE_CONFIG.extraLineNote,
  ].join('\n');
}

export type BookingDisplayStatusKey =
  | 'overdue'
  | 'awaiting'
  | 'booked'
  | 'checked_in'
  | 'checked_out'
  | 'cancelled';

export interface BookingDisplayStatus {
  key: BookingDisplayStatusKey;
  label: string;
  tone: 'red' | 'amber' | 'blue' | 'green' | 'gray';
  barClass: 'bar-red' | 'bar-amber' | 'bar-blue' | 'bar-green' | 'bar-gray';
  dotClass: 'dot-red' | 'dot-amber' | 'dot-blue' | 'dot-green' | 'dot-gray';
  rowTone: 'overdue' | 'awaiting' | 'confirmed' | 'checked_in' | 'checked_out';
}

/**
 * Native-Preno-style "Incomplete": stay is past its checkout date but was never closed out
 * (still 已預訂 / 入住中). We deliberately do NOT auto-checkout so unpaid balances,
 * extended stays, no-shows and housekeeping triggers are never silently hidden.
 */
export function isIncompleteBooking(
  booking: Pick<Booking, 'status' | 'checkOutDate'>,
  todayISO: string = getTodayISO()
): boolean {
  return (
    (booking.status === 'checked_in' || booking.status === 'confirmed') &&
    booking.checkOutDate < todayISO
  );
}

/**
 * Single Source of Truth for every booking's human-facing primary status across all views.
 * Collapses stay lifecycle + deposit tracking into 6 intuitive, non-contradictory states:
 * 已取消 / 已退房 / 入住中 / 逾期未匯 / 待付訂 / 已預訂.
 */
export function getBookingDisplayStatus(
  booking: Pick<
    Booking,
    'status' | 'paymentStatus' | 'totalAmount' | 'depositPaid' | 'depositDueDate'
  >,
  todayISO: string = getTodayISO()
): BookingDisplayStatus {
  if (booking.status === 'cancelled') {
    return {
      key: 'cancelled',
      label: '已取消',
      tone: 'gray',
      barClass: 'bar-gray',
      dotClass: 'dot-gray',
      rowTone: 'checked_out',
    };
  }
  if (booking.status === 'checked_out') {
    return {
      key: 'checked_out',
      label: '已退房',
      tone: 'gray',
      barClass: 'bar-gray',
      dotClass: 'dot-gray',
      rowTone: 'checked_out',
    };
  }
  if (booking.status === 'checked_in') {
    return {
      key: 'checked_in',
      label: '入住中',
      tone: 'green',
      barClass: 'bar-green',
      dotClass: 'dot-green',
      rowTone: 'checked_in',
    };
  }

  const depState = getDepositTrackingState(booking, todayISO);
  if (depState === 'deposit_overdue') {
    return {
      key: 'overdue',
      label: '逾期未匯',
      tone: 'red',
      barClass: 'bar-red',
      dotClass: 'dot-red',
      rowTone: 'overdue',
    };
  }
  if (depState === 'awaiting_deposit') {
    return {
      key: 'awaiting',
      label: '待付訂',
      tone: 'amber',
      barClass: 'bar-amber',
      dotClass: 'dot-amber',
      rowTone: 'awaiting',
    };
  }
  return {
    key: 'booked',
    label: '已預訂',
    tone: 'blue',
    barClass: 'bar-blue',
    dotClass: 'dot-blue',
    rowTone: 'confirmed',
  };
}

/**
 * Computes concise monthly occupancy & revenue metrics for a given year and 0-indexed month.
 */
export function calculateMonthlyStats(
  year: number,
  monthIndex: number,
  rooms: Room[],
  bookings: Booking[]
): MonthlyStatsSummary {
  const activeRooms = rooms.filter((r) => r.isActive);
  const activeRoomIds = new Set(activeRooms.map((r) => r.id));
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const monthStart = `${year}-${String(monthIndex + 1).padStart(2, '0')}-01`;
  const monthEndExclusive = addDaysISO(monthStart, daysInMonth);
  const totalRoomNights = activeRooms.length * daysInMonth;

  let occupiedRoomNights = 0;
  let projectedRevenue = 0;
  let depositCollected = 0;
  let balanceDue = 0;

  for (const booking of bookings) {
    if (booking.status === 'cancelled') {
      continue;
    }
    const nights = enumerateOccupiedNights(
      booking.checkInDate,
      booking.checkOutDate
    );
    if (nights.length === 0) {
      continue;
    }
    const nightsInMonth = nights.filter(
      (n) => n >= monthStart && n < monthEndExclusive
    );
    if (nightsInMonth.length === 0) {
      continue;
    }

    const validRoomsCount = booking.roomIds.filter((rid) =>
      activeRoomIds.has(rid)
    ).length;
    occupiedRoomNights += nightsInMonth.length * validRoomsCount;

    /* Pro-rate revenue cleanly when a multi-night stay crosses month boundaries */
    const ratio = nightsInMonth.length / nights.length;
    projectedRevenue += Math.round(booking.totalAmount * ratio);

    if (booking.checkInDate >= monthStart && booking.checkInDate < monthEndExclusive) {
      depositCollected +=
        booking.paymentStatus === 'paid_in_full'
          ? booking.totalAmount
          : booking.depositPaid;
      balanceDue += getBalanceDue(booking);
    }
  }

  const occupancyRate =
    totalRoomNights > 0
      ? Math.round((occupiedRoomNights / totalRoomNights) * 100)
      : 0;

  return {
    occupancyRate,
    occupiedRoomNights,
    totalRoomNights,
    projectedRevenue,
    depositCollected,
    balanceDue,
  };
}

/**
 * Normalizes legacy room records with default housekeeping status.
 */
export function normalizeRoomRecord(
  raw: Partial<Room> & { id: string }
): Room {
  return {
    id: raw.id,
    code: raw.code ?? '',
    name: raw.name ?? '',
    building: raw.building ?? 'xinyue',
    floorLabel: raw.floorLabel ?? '1F',
    roomType: raw.roomType ?? '',
    standardCapacity: raw.standardCapacity ?? 2,
    maxCapacity: raw.maxCapacity ?? 3,
    standardRate: raw.standardRate ?? 2500,
    weekendRate: raw.weekendRate ?? 3000,
    rateTiers: raw.rateTiers,
    connectingRoomId: raw.connectingRoomId,
    housekeepingStatus:
      raw.housekeepingStatus === 'dirty' ||
      raw.housekeepingStatus === 'cleaning' ||
      raw.housekeepingStatus === 'clean'
        ? (raw.housekeepingStatus as HousekeepingStatus)
        : 'clean',
    housekeepingNote: raw.housekeepingNote ?? '',
    sortOrder: raw.sortOrder ?? 99,
    notes: raw.notes ?? '',
    isActive: raw.isActive ?? true,
  };
}

/**
 * Sorts rooms alphabetically for non-floorplan views (Gantt, Calendar, Booking picker, Housekeeping):
 * - Xinyue Main Lodge first, sorted naturally by room code (A, A1, B, B1, C, C1, D, D1, E, E1, F...)
 * - Youde Garden second, sorted by sortOrder then code
 */
export function compareRoomsAlphabetically(a: Room, b: Room): number {
  if (a.building !== b.building) {
    return a.building === 'xinyue' ? -1 : 1;
  }
  if (a.building === 'xinyue') {
    const codeCmp = a.code.localeCompare(b.code, 'zh-Hant-TW', {
      numeric: true,
      sensitivity: 'base',
    });
    if (codeCmp !== 0) return codeCmp;
  }
  if (a.sortOrder !== b.sortOrder) {
    return a.sortOrder - b.sortOrder;
  }
  return a.code.localeCompare(b.code, 'zh-Hant-TW', {
    numeric: true,
    sensitivity: 'base',
  });
}

/**
 * Synthesizes clean backward-compatible payment ledger records for bookings created
 * before itemized paymentRecords were stored.
 */
export function getBookingPaymentRecords(booking: Booking): PaymentRecord[] {
  if (Array.isArray(booking.paymentRecords) && booking.paymentRecords.length > 0) {
    return booking.paymentRecords;
  }
  const records: PaymentRecord[] = [];
  const baseDate = booking.createdAt || booking.checkInDate;
  if (booking.paymentStatus === 'paid_in_full' && booking.totalAmount > 0) {
    const hasDistinctDeposit =
      booking.depositPaid > 0 && booking.depositPaid < booking.totalAmount;
    if (hasDistinctDeposit) {
      records.push({
        id: `${booking.id}-dep`,
        type: 'deposit',
        amount: booking.depositPaid,
        method: 'bank_transfer',
        recordedAt: baseDate,
        transferLastFour: booking.transferLastFour || undefined,
        recordedByEmail: booking.updatedByEmail || 'system',
      });
      records.push({
        id: `${booking.id}-bal`,
        type: 'balance',
        amount: booking.totalAmount - booking.depositPaid,
        method: booking.balancePaymentMethod || 'cash',
        recordedAt: booking.updatedAt || booking.checkInDate,
        recordedByEmail: booking.updatedByEmail || 'system',
      });
    } else {
      records.push({
        id: `${booking.id}-full`,
        type: 'balance',
        amount: booking.totalAmount,
        method: booking.balancePaymentMethod || 'bank_transfer',
        recordedAt: booking.updatedAt || baseDate,
        transferLastFour: booking.transferLastFour || undefined,
        recordedByEmail: booking.updatedByEmail || 'system',
      });
    }
  } else if (booking.depositPaid > 0) {
    records.push({
      id: `${booking.id}-dep`,
      type: 'deposit',
      amount: booking.depositPaid,
      method: 'bank_transfer',
      recordedAt: booking.updatedAt || baseDate,
      transferLastFour: booking.transferLastFour || undefined,
      recordedByEmail: booking.updatedByEmail || 'system',
    });
  }
  return records;
}

/**
 * Normalizes legacy booking records into the current schema cleanly.
 */
export function normalizeBookingRecord(
  raw: Partial<Booking> & { id: string; roomId?: string }
): Booking {
  const roomIds =
    Array.isArray(raw.roomIds) && raw.roomIds.length > 0
      ? Array.from(new Set(raw.roomIds.filter(Boolean)))
      : raw.roomId
        ? [raw.roomId]
        : [];

  const totalAmount = raw.totalAmount ?? 0;
  const fallbackPerRoom =
    roomIds.length > 0 ? Math.round(totalAmount / roomIds.length) : 0;

  const roomAllocations: RoomAllocation[] =
    Array.isArray(raw.roomAllocations) && raw.roomAllocations.length > 0
      ? raw.roomAllocations
          .filter((a) => roomIds.includes(a.roomId))
          .map((a) => {
            const extraBedCount = getRoomExtraBedCount({
              extraBed: Boolean(a.extraBed),
              extraBedCount: a.extraBedCount,
            });
            return {
              roomId: a.roomId,
              rateOptionKey: a.rateOptionKey || 'standard',
              rateOptionLabel: a.rateOptionLabel || `${a.guests || 2}人`,
              guests: a.guests || 2,
              extraBed: extraBedCount > 0,
              extraBedCount,
              originalPrice: a.originalPrice ?? fallbackPerRoom,
              adjustedPrice: a.adjustedPrice ?? fallbackPerRoom,
            };
          })
      : roomIds.map((roomId) => ({
          roomId,
          rateOptionKey: 'standard',
          rateOptionLabel: '標準',
          guests: Math.max(
            1,
            Math.round(
              ((raw.adults ?? 2) + (raw.children ?? 0)) /
                Math.max(1, roomIds.length)
            )
          ),
          extraBed: false,
          extraBedCount: 0,
          originalPrice: fallbackPerRoom,
          adjustedPrice: fallbackPerRoom,
        }));

  const createdDate = raw.createdAt
    ? raw.createdAt.slice(0, 10)
    : getTodayISO();

  const validSources: readonly BookingSource[] = BOOKING_SOURCE_ORDER;
  const bookingSource: BookingSource =
    raw.bookingSource && validSources.includes(raw.bookingSource)
      ? raw.bookingSource
      : 'phone';

  const validMethods: readonly PaymentMethod[] = PAYMENT_METHOD_ORDER;
  const balancePaymentMethod: PaymentMethod | undefined =
    raw.balancePaymentMethod && validMethods.includes(raw.balancePaymentMethod)
      ? raw.balancePaymentMethod
      : undefined;

  return {
    id: raw.id,
    roomIds,
    roomAllocations,
    guestName: raw.guestName ?? '',
    guestPhone: formatTaiwanPhone(raw.guestPhone ?? ''),
    checkInDate: raw.checkInDate ?? getTodayISO(),
    checkOutDate: raw.checkOutDate ?? addDaysISO(getTodayISO(), 1),
    adults: raw.adults ?? 2,
    children: raw.children ?? 0,
    totalAmount,
    depositPaid: raw.depositPaid ?? 0,
    depositDueDate: raw.depositDueDate || addDaysISO(createdDate, 2),
    transferLastFour: raw.transferLastFour || '',
    paymentStatus: raw.paymentStatus ?? 'unpaid',
    status: raw.status ?? 'confirmed',
    bookingSource,
    balancePaymentMethod,
    paymentRecords: Array.isArray(raw.paymentRecords)
      ? raw.paymentRecords
      : undefined,
    roomLocked: Boolean(raw.roomLocked),
    notes: raw.notes ?? '',
    createdAt: raw.createdAt ?? new Date().toISOString(),
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
    updatedByEmail: raw.updatedByEmail ?? 'system',
  };
}

/**
 * Classifies a booking's live deposit tracking state.
 */
export function getDepositTrackingState(
  booking: Pick<
    Booking,
    'paymentStatus' | 'depositPaid' | 'totalAmount' | 'depositDueDate' | 'status'
  >,
  todayISO: string = getTodayISO()
): DepositTrackingState {
  if (
    booking.paymentStatus === 'paid_in_full' ||
    (booking.totalAmount > 0 && booking.depositPaid >= booking.totalAmount)
  ) {
    return 'paid_in_full';
  }
  if (booking.paymentStatus === 'deposit_paid' || booking.depositPaid > 0) {
    return 'deposit_paid';
  }
  if (
    booking.status !== 'cancelled' &&
    booking.status !== 'checked_out' &&
    booking.depositDueDate &&
    booking.depositDueDate < todayISO
  ) {
    return 'deposit_overdue';
  }
  return 'awaiting_deposit';
}

/**
 * Computes unpaid balance due for a booking (never negative).
 */
export function getBalanceDue(
  booking: Pick<Booking, 'totalAmount' | 'depositPaid' | 'paymentStatus'>
): number {
  if (booking.paymentStatus === 'paid_in_full') {
    return 0;
  }
  return Math.max(0, booking.totalAmount - booking.depositPaid);
}

/**
 * Derives an appropriate payment status from total amount and deposit paid.
 */
export function derivePaymentStatus(
  totalAmount: number,
  depositPaid: number
): PaymentStatus {
  if (totalAmount > 0 && depositPaid >= totalAmount) {
    return 'paid_in_full';
  }
  if (depositPaid > 0) {
    return 'deposit_paid';
  }
  return 'unpaid';
}

/**
 * Half-open interval overlap check: [startA, endA) intersects [startB, endB).
 */
export function doDateRangesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  return startA < endB && startB < endA;
}

/**
 * Detects double-booking conflicts across every room requested by a candidate booking.
 */
export function findBookingConflict(
  candidate: Pick<BookingInput, 'roomIds' | 'checkInDate' | 'checkOutDate' | 'status'>,
  existingBookings: Booking[],
  excludeBookingId?: string
): BookingConflict | null {
  if (candidate.status === 'cancelled') {
    return null;
  }

  const candidateNights = new Set(
    enumerateOccupiedNights(candidate.checkInDate, candidate.checkOutDate)
  );
  const candidateRoomSet = new Set(candidate.roomIds);

  for (const existing of existingBookings) {
    if (existing.id === excludeBookingId) {
      continue;
    }
    if (existing.status === 'cancelled') {
      continue;
    }

    const overlappingRoomId = existing.roomIds.find((rid) =>
      candidateRoomSet.has(rid)
    );
    if (!overlappingRoomId) {
      continue;
    }

    if (
      doDateRangesOverlap(
        candidate.checkInDate,
        candidate.checkOutDate,
        existing.checkInDate,
        existing.checkOutDate
      )
    ) {
      const overlappingDates = enumerateOccupiedNights(
        existing.checkInDate,
        existing.checkOutDate
      ).filter((night) => candidateNights.has(night));

      return {
        roomId: overlappingRoomId,
        conflictingBooking: existing,
        overlappingDates,
      };
    }
  }

  return null;
}

/**
 * Validates booking input fields and returns a Traditional Chinese error message if invalid.
 */
export function validateBookingInput(input: BookingInput): string | null {
  if (!input.guestName.trim()) {
    return '請輸入旅客姓名';
  }
  if (!input.guestPhone.trim()) {
    return '請輸入聯絡電話';
  }
  if (!input.roomIds || input.roomIds.length === 0) {
    return '請至少選擇 1 間客房';
  }
  if (!isValidDateISO(input.checkInDate) || !isValidDateISO(input.checkOutDate)) {
    return '請輸入正確的入住與退房日期（格式如 2026-12-05）';
  }
  if (getNightsCount(input.checkInDate, input.checkOutDate) <= 0) {
    return '退房日期必須晚於入住日期';
  }
  if (input.adults < 1) {
    return '大人人數至少需為 1 位';
  }
  if (input.children < 0) {
    return '孩童人數不可為負數';
  }
  if (input.totalAmount < 0 || input.depositPaid < 0) {
    return '金額不可為負數';
  }
  if (input.depositPaid > input.totalAmount && input.totalAmount > 0) {
    return '已付訂金不可大於總金額';
  }
  return null;
}

/**
 * Normalizes an email address for whitelist comparison.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Checks whether an email address belongs to the authorized staff whitelist.
 */
export function isEmailWhitelisted(email: string, allowedEmails: string[]): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized) {
    return false;
  }
  const normalizedList = allowedEmails.map(normalizeEmail);
  return normalizedList.includes(normalized);
}

/**
 * Formats NTD currency cleanly for Traditional Chinese display.
 */
export function formatCurrencyTWD(amount: number): string {
  return `NT$ ${Math.round(amount).toLocaleString('zh-TW')}`;
}

/**
 * Formats YYYY-MM-DD as M/D（週X） for compact headers and cards.
 */
export function formatShortDateZh(dateISO: string, weekdays: readonly string[]): string {
  if (!isValidDateISO(dateISO)) {
    return dateISO;
  }
  const date = parseDateISO(dateISO);
  return `${date.getMonth() + 1}/${date.getDate()}（${weekdays[date.getDay()]}）`;
}

/**
 * Formats a check-in -> check-out stay range with explicit year on check-in
 * (and on check-out as well when the stay crosses a calendar year boundary).
 * Example: `2026/12/5(六) → 12/6(日)`, or `2026/12/31(四) → 2027/1/2(六)`.
 */
export function formatStayRangeZh(
  checkInISO: string,
  checkOutISO: string,
  weekdays: readonly string[]
): string {
  if (!isValidDateISO(checkInISO) || !isValidDateISO(checkOutISO)) {
    return `${checkInISO} → ${checkOutISO}`;
  }
  const inDate = parseDateISO(checkInISO);
  const outDate = parseDateISO(checkOutISO);
  const inPart = `${inDate.getFullYear()}/${inDate.getMonth() + 1}/${inDate.getDate()}(${weekdays[inDate.getDay()]})`;
  const outPart =
    inDate.getFullYear() === outDate.getFullYear()
      ? `${outDate.getMonth() + 1}/${outDate.getDate()}(${weekdays[outDate.getDay()]})`
      : `${outDate.getFullYear()}/${outDate.getMonth() + 1}/${outDate.getDate()}(${weekdays[outDate.getDay()]})`;
  return `${inPart} → ${outPart}`;
}

/**
 * Returns true if the booking occupies the given calendar night (YYYY-MM-DD).
 */
export function bookingMatchesDateFilter(
  booking: Pick<Booking, 'checkInDate' | 'checkOutDate'>,
  filterDateISO: string
): boolean {
  if (!isValidDateISO(filterDateISO)) {
    return true;
  }
  return booking.checkInDate <= filterDateISO && booking.checkOutDate > filterDateISO;
}

/**
 * Matches a booking against free-text queries covering guest name, phone, notes,
 * transfer last 4 digits, room codes/names, and flexible date formats (YYYY/M/D, M/D, YYYY-MM).
 */
export function bookingMatchesSearchQuery(
  booking: Pick<
    Booking,
    | 'guestName'
    | 'guestPhone'
    | 'notes'
    | 'transferLastFour'
    | 'roomIds'
    | 'checkInDate'
    | 'checkOutDate'
  >,
  rawQuery: string,
  roomMap: ReadonlyMap<string, Pick<Room, 'code' | 'name'>>
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return true;
  }

  const roomText = booking.roomIds
    .map((rid) => {
      const r = roomMap.get(rid);
      return r ? `${r.code} ${r.name}`.toLowerCase() : rid.toLowerCase();
    })
    .join(' ');

  if (
    booking.guestName.toLowerCase().includes(q) ||
    booking.guestPhone.toLowerCase().includes(q) ||
    booking.notes.toLowerCase().includes(q) ||
    (booking.transferLastFour || '').toLowerCase().includes(q) ||
    roomText.includes(q)
  ) {
    return true;
  }

  // Exact full-date query (e.g. 2026/12/5, 2026-12-05, 20261205) -> match occupied night
  const parsedDate = parseFlexibleDateInput(q);
  if (parsedDate) {
    return bookingMatchesDateFilter(booking, parsedDate);
  }

  // Partial month or M/D query (e.g. 2026/12, 2026-12, 12/5, 12/05)
  const normalizedQ = q.replace(/\./g, '/').replace(/-/g, '/');
  const inDate = isValidDateISO(booking.checkInDate)
    ? parseDateISO(booking.checkInDate)
    : null;
  const outDate = isValidDateISO(booking.checkOutDate)
    ? parseDateISO(booking.checkOutDate)
    : null;
  if (inDate && outDate) {
    const inFull = `${inDate.getFullYear()}/${inDate.getMonth() + 1}/${inDate.getDate()}`;
    const inPadded = booking.checkInDate.replace(/-/g, '/');
    const outFull = `${outDate.getFullYear()}/${outDate.getMonth() + 1}/${outDate.getDate()}`;
    const outPadded = booking.checkOutDate.replace(/-/g, '/');
    if (
      inFull.includes(normalizedQ) ||
      inPadded.includes(normalizedQ) ||
      outFull.includes(normalizedQ) ||
      outPadded.includes(normalizedQ)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Builds deterministic Firestore lock document IDs for atomic room-night locking.
 */
export function buildNightLockId(roomId: string, nightDateISO: string): string {
  return `${roomId}_${nightDateISO}`;
}

/**
 * Strips non-dialable characters while preserving leading + for tel: links.
 */
export function sanitizePhoneForTel(phone: string): string {
  return phone.replace(/[^\d+]/g, '');
}

/**
 * Normalizes a RoomBlock record loaded from storage.
 */
export function normalizeRoomBlockRecord(
  raw: Partial<RoomBlock> & { id: string }
): RoomBlock {
  return {
    id: raw.id,
    roomId: raw.roomId ?? '',
    startDate: raw.startDate ?? getTodayISO(),
    endDate: raw.endDate ?? addDaysISO(getTodayISO(), 1),
    reason: raw.reason ?? '鎖房',
    createdAt: raw.createdAt ?? new Date().toISOString(),
    updatedByEmail: raw.updatedByEmail ?? 'system',
  };
}

/**
 * Validates room block input fields and returns a Traditional Chinese error message if invalid.
 */
export function validateRoomBlockInput(input: RoomBlockInput): string | null {
  if (!input.roomId) {
    return '請選擇要鎖定的客房';
  }
  if (!isValidDateISO(input.startDate) || !isValidDateISO(input.endDate)) {
    return '請輸入正確的鎖房開始與結束日期';
  }
  if (getNightsCount(input.startDate, input.endDate) <= 0) {
    return '結束日期必須晚於開始日期';
  }
  if (!input.reason.trim()) {
    return '請填寫鎖房原因（例如：設備維修、老闆親友自留）';
  }
  return null;
}

/**
 * Detects conflicts between a candidate booking and existing maintenance/owner room blocks.
 */
export function findRoomBlockConflictForBooking(
  candidate: Pick<BookingInput, 'roomIds' | 'checkInDate' | 'checkOutDate' | 'status'>,
  roomBlocks: RoomBlock[]
): RoomBlockConflict | null {
  if (candidate.status === 'cancelled') {
    return null;
  }

  const candidateNights = new Set(
    enumerateOccupiedNights(candidate.checkInDate, candidate.checkOutDate)
  );
  const candidateRoomSet = new Set(candidate.roomIds);

  for (const block of roomBlocks) {
    if (!candidateRoomSet.has(block.roomId)) {
      continue;
    }
    if (
      doDateRangesOverlap(
        candidate.checkInDate,
        candidate.checkOutDate,
        block.startDate,
        block.endDate
      )
    ) {
      const overlappingDates = enumerateOccupiedNights(
        block.startDate,
        block.endDate
      ).filter((night) => candidateNights.has(night));
      return {
        roomId: block.roomId,
        conflictingBlock: block,
        overlappingDates,
      };
    }
  }

  return null;
}

/**
 * Checks whether a candidate RoomBlock overlaps any active guest booking or another RoomBlock.
 */
export function findConflictForRoomBlock(
  candidate: RoomBlockInput,
  existingBookings: Booking[],
  existingBlocks: RoomBlock[],
  rooms: Room[],
  excludeBlockId?: string
): string | null {
  const room = rooms.find((r) => r.id === candidate.roomId);
  const roomLabel = room ? room.code : '所選房間';

  const bookingConflict = findBookingConflict(
    {
      roomIds: [candidate.roomId],
      checkInDate: candidate.startDate,
      checkOutDate: candidate.endDate,
      status: 'confirmed',
    },
    existingBookings
  );
  if (bookingConflict) {
    return `無法鎖房：「${roomLabel}」於 ${bookingConflict.overlappingDates[0]} 已有「${bookingConflict.conflictingBooking.guestName}」的訂房`;
  }

  for (const block of existingBlocks) {
    if (block.id === excludeBlockId || block.roomId !== candidate.roomId) {
      continue;
    }
    if (
      doDateRangesOverlap(
        candidate.startDate,
        candidate.endDate,
        block.startDate,
        block.endDate
      )
    ) {
      const candidateNights = new Set(
        enumerateOccupiedNights(candidate.startDate, candidate.endDate)
      );
      const overlap = enumerateOccupiedNights(
        block.startDate,
        block.endDate
      ).find((night) => candidateNights.has(night));
      return `無法鎖房：「${roomLabel}」於 ${overlap || block.startDate} 已有「${block.reason}」鎖房紀錄`;
    }
  }

  return null;
}

const DIETARY_NOTE_PATTERN =
  /(?:全素|蛋奶素|五辛素|鍋邊素|吃素|素食|素|過敏|忌口|不吃|不需早餐|不用早餐|不含早餐|外帶早餐|早餐|乳糖|清淡|無糖)/;

const SKIP_BREAKFAST_PATTERN = /(?:不需早餐|不用早餐|不含早餐)/;

/**
 * Calculates morning breakfast counts for guests waking up on dateISO
 * (active stays where checkInDate < dateISO <= checkOutDate, i.e., departures + stayovers).
 */
export function calculateBreakfastSummary(
  dateISO: string,
  bookings: Booking[],
  rooms: Room[]
): BreakfastSummary {
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  let totalAdults = 0;
  let totalChildren = 0;
  let roomCount = 0;
  let skippedBreakfastRooms = 0;
  const dietaryNotes: BreakfastDietaryNote[] = [];

  for (const booking of bookings) {
    if (booking.status === 'cancelled') {
      continue;
    }
    if (booking.checkInDate < dateISO && booking.checkOutDate >= dateISO) {
      const trimmedNote = booking.notes.trim();
      const skipsBreakfast = Boolean(trimmedNote && SKIP_BREAKFAST_PATTERN.test(trimmedNote));

      if (skipsBreakfast) {
        skippedBreakfastRooms += booking.roomIds.length;
      } else {
        totalAdults += booking.adults;
        totalChildren += booking.children;
        roomCount += booking.roomIds.length;
      }

      if (trimmedNote && DIETARY_NOTE_PATTERN.test(trimmedNote)) {
        const roomCodes = booking.roomIds
          .map((rid) => roomMap.get(rid)?.code || rid)
          .join('+');
        dietaryNotes.push({
          bookingId: booking.id,
          roomCodes,
          guestName: booking.guestName,
          note: trimmedNote,
        });
      }
    }
  }

  return {
    totalAdults,
    totalChildren,
    totalPortions: totalAdults + totalChildren,
    roomCount,
    skippedBreakfastRooms,
    dietaryNotes,
  };
}

export const TIMELINE_INITIAL_PAST_DAYS = 14;
export const TIMELINE_INITIAL_FUTURE_DAYS = 46;
export const TIMELINE_INITIAL_TOTAL_DAYS =
  TIMELINE_INITIAL_PAST_DAYS + TIMELINE_INITIAL_FUTURE_DAYS;
export const TIMELINE_EXTEND_STEP_DAYS = 30;
export const TIMELINE_EDGE_THRESHOLD_DAYS = 10;
export const TIMELINE_MAX_WINDOW_DAYS = 120;

export interface TimelineWindowAdjustment {
  nextStart: string;
  nextTotalDays: number;
  /** Column delta applied to the left edge (+N when prepended left, -N when trimmed left). */
  deltaLeftCols: number;
}

/**
 * Computes whether a rolling horizontal timeline buffer should extend or trim dates
 * while preserving the exact visible date under scrollLeft via `deltaLeftCols`.
 *
 * Pass `allowLeftMutation: false` while the user is actively scrolling so right-edge
 * appends never disturb scrollLeft or touch inertia; pass `allowLeftMutation: true`
 * on `scrollend` to safely prepend past dates or trim far-away columns.
 */
export function computeTimelineWindowAdjustment(
  windowStart: string,
  totalDays: number,
  firstVisibleCol: number,
  visibleCols: number,
  options: { allowLeftMutation: boolean }
): TimelineWindowAdjustment | null {
  const clampedFirst = Math.max(0, Math.min(totalDays - 1, firstVisibleCol));
  const lastVisibleCol = Math.min(
    totalDays - 1,
    clampedFirst + Math.max(1, visibleCols)
  );
  const remainingLeft = clampedFirst;
  const remainingRight = totalDays - 1 - lastVisibleCol;

  let nextStart = windowStart;
  let nextTotalDays = totalDays;
  let deltaLeftCols = 0;

  if (remainingRight < TIMELINE_EDGE_THRESHOLD_DAYS) {
    nextTotalDays += TIMELINE_EXTEND_STEP_DAYS;
  } else if (
    options.allowLeftMutation &&
    remainingLeft < TIMELINE_EDGE_THRESHOLD_DAYS
  ) {
    nextStart = addDaysISO(nextStart, -TIMELINE_EXTEND_STEP_DAYS);
    nextTotalDays += TIMELINE_EXTEND_STEP_DAYS;
    deltaLeftCols += TIMELINE_EXTEND_STEP_DAYS;
  }

  if (options.allowLeftMutation && nextTotalDays > TIMELINE_MAX_WINDOW_DAYS) {
    let excess = nextTotalDays - TIMELINE_MAX_WINDOW_DAYS;
    const adjustedFirst = clampedFirst + deltaLeftCols;
    const adjustedLast = lastVisibleCol + deltaLeftCols;

    const maxTrimLeft = Math.max(
      0,
      adjustedFirst - TIMELINE_EDGE_THRESHOLD_DAYS
    );
    const maxTrimRight = Math.max(
      0,
      nextTotalDays - 1 - adjustedLast - TIMELINE_EDGE_THRESHOLD_DAYS
    );

    if (maxTrimLeft >= maxTrimRight && maxTrimLeft > 0) {
      const trimLeft = Math.min(excess, maxTrimLeft);
      nextStart = addDaysISO(nextStart, trimLeft);
      nextTotalDays -= trimLeft;
      deltaLeftCols -= trimLeft;
      excess -= trimLeft;
    }

    if (excess > 0 && maxTrimRight > 0) {
      const trimRight = Math.min(excess, maxTrimRight);
      nextTotalDays -= trimRight;
      excess -= trimRight;
    }

    if (excess > 0 && maxTrimLeft > 0 && deltaLeftCols === 0) {
      const trimLeft = Math.min(excess, maxTrimLeft);
      nextStart = addDaysISO(nextStart, trimLeft);
      nextTotalDays -= trimLeft;
      deltaLeftCols -= trimLeft;
    }
  }

  if (nextStart === windowStart && nextTotalDays === totalDays) {
    return null;
  }

  return { nextStart, nextTotalDays, deltaLeftCols };
}

export interface GanttBarGeometry {
  leftPx: number;
  widthPx: number;
  startsInside: boolean;
  endsInside: boolean;
}

/**
 * Computes full-night Gantt bar geometry (1 column = 1 stay night) so each booking
 * fills only the exact nights occupied, leaving check-out dates completely clean.
 */
export function computeGanttBarGeometry(
  windowStart: string,
  totalCols: number,
  startDateISO: string,
  endDateISO: string,
  colWidthPx: number
): GanttBarGeometry {
  const rawStart = getNightsCount(windowStart, startDateISO);
  const rawEnd = getNightsCount(windowStart, endDateISO);

  const startsInside = rawStart >= 0;
  const endsInside = rawEnd <= totalCols;

  const startCol = Math.max(0, rawStart);
  const endCol = Math.min(totalCols, rawEnd);

  const leftPad = startsInside ? 1 : 0;
  const rightPad = endsInside ? 1 : 0;

  const leftPx = startCol * colWidthPx + leftPad;
  const widthPx = Math.max(
    20,
    (endCol - startCol) * colWidthPx - leftPad - rightPad
  );

  return { leftPx, widthPx, startsInside, endsInside };
}

/* ==================== PRENO 2026 HOUSEKEEPING 6-SECTION CLASSIFIER ==================== */

export const HOUSEKEEPING_SECTION_ORDER: HousekeepingSectionKey[] = [
  'turnovers',
  'departures',
  'stayovers',
  'arrivals',
  'closed',
  'empty',
];

/**
 * Classifies active rooms into Preno's 6 operational housekeeping sections for a target date:
 * Turnovers (departing & arriving same day), Departures, Stayovers (with stay night index),
 * Arrivals (vacant -> arriving), Closed (blocked), and Empty.
 */
export function classifyHousekeepingSections(
  dateISO: string,
  rooms: Room[],
  bookings: Booking[],
  roomBlocks: RoomBlock[]
): Record<HousekeepingSectionKey, HousekeepingRoomItem[]> {
  const result: Record<HousekeepingSectionKey, HousekeepingRoomItem[]> = {
    turnovers: [],
    departures: [],
    stayovers: [],
    arrivals: [],
    closed: [],
    empty: [],
  };

  const activeBookings = bookings.filter((b) => b.status !== 'cancelled');
  const activeRooms = rooms
    .filter((r) => r.isActive)
    .slice()
    .sort(compareRoomsAlphabetically);

  for (const room of activeRooms) {
    const activeBlock = roomBlocks.find(
      (blk) =>
        blk.roomId === room.id &&
        blk.startDate <= dateISO &&
        blk.endDate > dateISO
    );

    const departingBooking = activeBookings.find(
      (b) => b.roomIds.includes(room.id) && b.checkOutDate === dateISO
    );
    const arrivingBooking = activeBookings.find(
      (b) => b.roomIds.includes(room.id) && b.checkInDate === dateISO
    );
    const stayoverBooking = activeBookings.find(
      (b) =>
        b.roomIds.includes(room.id) &&
        b.checkInDate < dateISO &&
        b.checkOutDate > dateISO
    );

    if (activeBlock) {
      result.closed.push({
        room,
        section: 'closed',
        activeBlock,
      });
    } else if (departingBooking && arrivingBooking) {
      result.turnovers.push({
        room,
        section: 'turnovers',
        departingBooking,
        arrivingBooking,
      });
    } else if (departingBooking) {
      result.departures.push({
        room,
        section: 'departures',
        departingBooking,
      });
    } else if (stayoverBooking) {
      const totalNights = Math.max(
        1,
        getNightsCount(stayoverBooking.checkInDate, stayoverBooking.checkOutDate)
      );
      const nightIndex = Math.min(
        totalNights,
        Math.max(1, getNightsCount(stayoverBooking.checkInDate, dateISO) + 1)
      );
      result.stayovers.push({
        room,
        section: 'stayovers',
        stayoverBooking,
        stayNightIndex: nightIndex,
        stayTotalNights: totalNights,
      });
    } else if (arrivingBooking) {
      result.arrivals.push({
        room,
        section: 'arrivals',
        arrivingBooking,
      });
    } else {
      result.empty.push({
        room,
        section: 'empty',
      });
    }
  }

  return result;
}

/* ==================== PRENO 2026 REPORTS ANALYTICS ==================== */

/**
 * Computes Preno Revenue & Occupancy performance across an inclusive date range [startISO, endISO].
 */
export function calculatePeriodPerformance(
  startISO: string,
  endISO: string,
  rooms: Room[],
  bookings: Booking[]
): PeriodPerformanceReport {
  const safeStart = startISO <= endISO ? startISO : endISO;
  const safeEnd = startISO <= endISO ? endISO : startISO;
  const endExclusive = addDaysISO(safeEnd, 1);
  const dayCount = Math.max(1, getNightsCount(safeStart, endExclusive));

  const activeRooms = rooms
    .filter((r) => r.isActive)
    .slice()
    .sort(compareRoomsAlphabetically);
  const activeRoomSet = new Set(activeRooms.map((r) => r.id));
  const totalRoomNights = activeRooms.length * dayCount;

  const roomNightsMap = new Map<string, number>();
  const roomRevenueMap = new Map<string, number>();
  const dailyOccupiedMap = new Map<string, number>();
  const dailyRevenueMap = new Map<string, number>();

  for (let i = 0; i < dayCount; i += 1) {
    const d = addDaysISO(safeStart, i);
    dailyOccupiedMap.set(d, 0);
    dailyRevenueMap.set(d, 0);
  }

  let occupiedRoomNights = 0;
  let grossRevenue = 0;
  let bookingCount = 0;

  for (const booking of bookings) {
    if (booking.status === 'cancelled') continue;
    const allNights = enumerateOccupiedNights(
      booking.checkInDate,
      booking.checkOutDate
    );
    if (allNights.length === 0) continue;

    const overlapNights = allNights.filter(
      (n) => n >= safeStart && n < endExclusive
    );
    if (overlapNights.length === 0) continue;

    bookingCount += 1;
    const validRooms = booking.roomIds.filter((rid) => activeRoomSet.has(rid));
    const perNightTotalRev = booking.totalAmount / allNights.length;
    const allocTotal = booking.roomAllocations.reduce(
      (sum, a) => sum + a.adjustedPrice,
      0
    );

    for (const rid of validRooms) {
      const alloc = booking.roomAllocations.find((a) => a.roomId === rid);
      const roomShare =
        alloc && allocTotal > 0
          ? alloc.adjustedPrice / allocTotal
          : 1 / Math.max(1, validRooms.length);
      const roomPeriodRev = Math.round(
        booking.totalAmount * roomShare * (overlapNights.length / allNights.length)
      );
      roomNightsMap.set(rid, (roomNightsMap.get(rid) || 0) + overlapNights.length);
      roomRevenueMap.set(rid, (roomRevenueMap.get(rid) || 0) + roomPeriodRev);
      occupiedRoomNights += overlapNights.length;
    }

    grossRevenue += Math.round(
      booking.totalAmount * (overlapNights.length / allNights.length)
    );

    for (const night of overlapNights) {
      dailyOccupiedMap.set(
        night,
        (dailyOccupiedMap.get(night) || 0) + validRooms.length
      );
      dailyRevenueMap.set(
        night,
        (dailyRevenueMap.get(night) || 0) + perNightTotalRev
      );
    }
  }

  const occupancyRate =
    totalRoomNights > 0
      ? Math.round((occupiedRoomNights / totalRoomNights) * 1000) / 10
      : 0;
  const adr =
    occupiedRoomNights > 0 ? Math.round(grossRevenue / occupiedRoomNights) : 0;
  const revpar =
    totalRoomNights > 0 ? Math.round(grossRevenue / totalRoomNights) : 0;

  const byRoom: PeriodRoomPerformance[] = activeRooms.map((room) => {
    const sold = roomNightsMap.get(room.id) || 0;
    const rev = roomRevenueMap.get(room.id) || 0;
    return {
      roomId: room.id,
      roomCode: room.code,
      roomName: room.name,
      building: room.building,
      roomNightsSold: sold,
      availableNights: dayCount,
      occupancyRate: dayCount > 0 ? Math.round((sold / dayCount) * 1000) / 10 : 0,
      revenue: rev,
      adr: sold > 0 ? Math.round(rev / sold) : 0,
    };
  });

  const dailySeries: PeriodDailyRevenuePoint[] = [];
  for (let i = 0; i < dayCount; i += 1) {
    const d = addDaysISO(safeStart, i);
    const occ = dailyOccupiedMap.get(d) || 0;
    dailySeries.push({
      dateISO: d,
      label: d.slice(5).replace('-', '/'),
      occupiedRooms: occ,
      occupancyRate:
        activeRooms.length > 0
          ? Math.round((occ / activeRooms.length) * 1000) / 10
          : 0,
      revenue: Math.round(dailyRevenueMap.get(d) || 0),
    });
  }

  return {
    startISO: safeStart,
    endISO: safeEnd,
    dayCount,
    occupancyRate,
    occupiedRoomNights,
    totalRoomNights,
    grossRevenue,
    adr,
    revpar,
    bookingCount,
    byRoom,
    dailySeries,
  };
}

/**
 * Computes Preno Reconciliation Report (payments recorded grouped by payment method)
 * for stays checking in within [startISO, endISO].
 */
export function calculateReconciliationSummary(
  startISO: string,
  endISO: string,
  bookings: Booking[],
  rooms: Room[]
): ReconciliationSummary {
  const safeStart = startISO <= endISO ? startISO : endISO;
  const safeEnd = startISO <= endISO ? endISO : startISO;
  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  const methodTotals = new Map<PaymentMethod, { count: number; amount: number }>();
  for (const m of PAYMENT_METHOD_ORDER) {
    methodTotals.set(m, { count: 0, amount: 0 });
  }

  let totalCollected = 0;
  let totalDeposit = 0;
  let totalBalance = 0;
  let totalOutstanding = 0;
  const entries: ReconciliationEntry[] = [];

  for (const booking of bookings) {
    if (booking.status === 'cancelled') continue;
    if (booking.checkInDate < safeStart || booking.checkInDate > safeEnd) {
      continue;
    }

    totalOutstanding += getBalanceDue(booking);
    const roomCodes = booking.roomIds
      .map((id) => roomMap.get(id)?.code || id)
      .join(', ');

    const records = getBookingPaymentRecords(booking);
    for (const rec of records) {
      const signedAmount = rec.type === 'refund' ? -rec.amount : rec.amount;
      totalCollected += signedAmount;
      if (rec.type === 'deposit') totalDeposit += rec.amount;
      if (rec.type === 'balance') totalBalance += rec.amount;

      const bucket = methodTotals.get(rec.method) || { count: 0, amount: 0 };
      bucket.count += 1;
      bucket.amount += signedAmount;
      methodTotals.set(rec.method, bucket);

      entries.push({
        id: rec.id,
        bookingId: booking.id,
        guestName: booking.guestName,
        roomCodes,
        checkInDate: booking.checkInDate,
        recordedAt: rec.recordedAt.slice(0, 10),
        type: rec.type,
        method: rec.method,
        amount: signedAmount,
        transferLastFour: rec.transferLastFour,
      });
    }
  }

  entries.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));

  return {
    totalCollected,
    totalDeposit,
    totalBalance,
    totalOutstanding,
    byMethod: PAYMENT_METHOD_ORDER.map((method) => ({
      method,
      count: methodTotals.get(method)?.count || 0,
      amount: methodTotals.get(method)?.amount || 0,
    })),
    entries,
  };
}

/**
 * Computes Preno Sources Report (bookings, room nights, and revenue share by BookingSource).
 */
export function calculateSourcesSummary(
  startISO: string,
  endISO: string,
  bookings: Booking[]
): SourcePerformanceItem[] {
  const safeStart = startISO <= endISO ? startISO : endISO;
  const safeEnd = startISO <= endISO ? endISO : startISO;

  const map = new Map<
    BookingSource,
    { bookingCount: number; roomNights: number; revenue: number }
  >();
  for (const src of BOOKING_SOURCE_ORDER) {
    map.set(src, { bookingCount: 0, roomNights: 0, revenue: 0 });
  }

  let totalRevenue = 0;
  for (const booking of bookings) {
    if (booking.status === 'cancelled') continue;
    if (booking.checkInDate < safeStart || booking.checkInDate > safeEnd) {
      continue;
    }
    const source: BookingSource = booking.bookingSource || 'phone';
    const nights =
      Math.max(1, getNightsCount(booking.checkInDate, booking.checkOutDate)) *
      Math.max(1, booking.roomIds.length);
    const cur = map.get(source) || { bookingCount: 0, roomNights: 0, revenue: 0 };
    cur.bookingCount += 1;
    cur.roomNights += nights;
    cur.revenue += booking.totalAmount;
    map.set(source, cur);
    totalRevenue += booking.totalAmount;
  }

  return BOOKING_SOURCE_ORDER.map((source) => {
    const stat = map.get(source) || { bookingCount: 0, roomNights: 0, revenue: 0 };
    return {
      source,
      bookingCount: stat.bookingCount,
      roomNights: stat.roomNights,
      revenue: stat.revenue,
      sharePercent:
        totalRevenue > 0
          ? Math.round((stat.revenue / totalRevenue) * 1000) / 10
          : 0,
      averageOrderValue:
        stat.bookingCount > 0 ? Math.round(stat.revenue / stat.bookingCount) : 0,
    };
  }).sort((a, b) => b.revenue - a.revenue);
}

/**
 * Computes Preno Guests Report (returning guest rate, average length of stay, top repeat guests).
 */
export function calculateGuestsSummary(
  startISO: string,
  endISO: string,
  allBookings: Booking[]
): GuestsAnalyticsSummary {
  const safeStart = startISO <= endISO ? startISO : endISO;
  const safeEnd = startISO <= endISO ? endISO : startISO;

  /* Historical count per normalized phone across all non-cancelled bookings */
  const lifetimeCountByPhone = new Map<string, number>();
  for (const b of allBookings) {
    if (b.status === 'cancelled') continue;
    const key = b.guestPhone.replace(/\D/g, '') || b.guestName.trim();
    lifetimeCountByPhone.set(key, (lifetimeCountByPhone.get(key) || 0) + 1);
  }

  const periodMap = new Map<
    string,
    {
      guestName: string;
      guestPhone: string;
      stayCount: number;
      totalNights: number;
      totalSpend: number;
      lastCheckIn: string;
      lastNotes: string;
    }
  >();

  let periodStays = 0;
  let periodNightsSum = 0;

  for (const b of allBookings) {
    if (b.status === 'cancelled') continue;
    if (b.checkInDate < safeStart || b.checkInDate > safeEnd) continue;
    const nights = Math.max(1, getNightsCount(b.checkInDate, b.checkOutDate));
    periodStays += 1;
    periodNightsSum += nights;

    const key = b.guestPhone.replace(/\D/g, '') || b.guestName.trim();
    const prev = periodMap.get(key);
    if (!prev) {
      periodMap.set(key, {
        guestName: b.guestName,
        guestPhone: b.guestPhone,
        stayCount: lifetimeCountByPhone.get(key) || 1,
        totalNights: nights,
        totalSpend: b.totalAmount,
        lastCheckIn: b.checkInDate,
        lastNotes: b.notes,
      });
    } else {
      prev.totalNights += nights;
      prev.totalSpend += b.totalAmount;
      if (b.checkInDate >= prev.lastCheckIn) {
        prev.lastCheckIn = b.checkInDate;
        prev.guestName = b.guestName;
        if (b.notes) prev.lastNotes = b.notes;
      }
    }
  }

  const items = Array.from(periodMap.values()).sort(
    (a, b) => b.totalSpend - a.totalSpend || b.stayCount - a.stayCount
  );
  const uniqueGuests = items.length;
  const returningGuests = items.filter((g) => g.stayCount >= 2).length;

  return {
    uniqueGuests,
    returningGuests,
    returningRate:
      uniqueGuests > 0
        ? Math.round((returningGuests / uniqueGuests) * 1000) / 10
        : 0,
    averageStayNights:
      periodStays > 0 ? Math.round((periodNightsSum / periodStays) * 10) / 10 : 0,
    topGuests: items,
  };
}

/* ==================== UTF-8 BOM CSV EXPORTERS ==================== */

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | boolean | null | undefined>>
): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  /* Prefix UTF-8 BOM so Microsoft Excel on Windows/macOS opens Traditional Chinese without mojibake */
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildBookingsCsv(bookings: Booking[], rooms: Room[]): string {
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const headers = [
    '訂單編號',
    '旅客姓名',
    '聯絡電話',
    '訂房來源',
    '入住房號',
    '入住日期',
    '退房日期',
    '晚數',
    '大人',
    '孩童',
    '狀態',
    '總房費',
    '已收訂金',
    '待收尾款',
    '尾款方式',
    '匯款後四碼',
    '備註',
  ];
  const rows = bookings.map((b) => {
    const roomCodes = b.roomIds
      .map((id) => roomMap.get(id)?.code || id)
      .join(' / ');
    const display = getBookingDisplayStatus(b);
    return [
      b.id,
      b.guestName,
      b.guestPhone,
      BOOKING_SOURCE_LABELS[b.bookingSource || 'phone'],
      roomCodes,
      b.checkInDate,
      b.checkOutDate,
      getNightsCount(b.checkInDate, b.checkOutDate),
      b.adults,
      b.children,
      display.label,
      b.totalAmount,
      b.paymentStatus === 'paid_in_full' ? b.totalAmount : b.depositPaid,
      getBalanceDue(b),
      b.balancePaymentMethod ? PAYMENT_METHOD_LABELS[b.balancePaymentMethod] : '',
      b.transferLastFour || '',
      b.notes || '',
    ];
  });
  return buildCsvContent(headers, rows);
}

/**
 * Formats room codes concisely for tables & headers, collapsing full-house or building charters cleanly.
 */
export function formatRoomCodesCompact(
  roomIds: string[],
  rooms: Room[]
): string {
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const activeRooms = rooms.filter((r) => r.isActive);
  const activeXinyue = activeRooms.filter((r) => r.building === 'xinyue');
  const activeYoude = activeRooms.filter((r) => r.building === 'youde');
  const idSet = new Set(roomIds);

  if (
    activeRooms.length > 0 &&
    roomIds.length >= activeRooms.length &&
    activeRooms.every((r) => idSet.has(r.id))
  ) {
    return `全館全包（${roomIds.length}間）`;
  }
  if (
    activeXinyue.length > 0 &&
    roomIds.length === activeXinyue.length &&
    activeXinyue.every((r) => idSet.has(r.id))
  ) {
    return `心悅本館全包（${roomIds.length}間）`;
  }
  if (
    activeYoude.length > 0 &&
    roomIds.length === activeYoude.length &&
    activeYoude.every((r) => idSet.has(r.id))
  ) {
    return `侑德園木屋全包（${roomIds.length}棟）`;
  }
  if (roomIds.length > 4) {
    const firstTwo = roomIds
      .slice(0, 2)
      .map((id) => roomMap.get(id)?.code || id)
      .join(', ');
    return `${firstTwo} 等 ${roomIds.length} 間`;
  }
  return roomIds.map((id) => roomMap.get(id)?.code || id).join(', ');
}

export function buildRevenueCsv(report: PeriodPerformanceReport): string {
  const headers = [
    '房號',
    '房型名稱',
    '館別',
    '已售房晚',
    '可售房晚',
    '住房率(%)',
    '房費總營收',
    '平均房價(ADR)',
  ];
  const rows = report.byRoom.map((r) => [
    r.roomCode,
    r.roomName,
    r.building === 'xinyue' ? '侑德心悅（本館）' : '侑德園（木屋區）',
    r.roomNightsSold,
    r.availableNights,
    r.occupancyRate,
    r.revenue,
    r.adr,
  ]);
  return buildCsvContent(headers, rows);
}

export function buildReconciliationCsv(summary: ReconciliationSummary): string {
  const headers = [
    '收款日期',
    '訂單編號',
    '旅客姓名',
    '房號',
    '入住日期',
    '款項類別',
    '付款方式',
    '實收金額',
    '帳號後四碼',
  ];
  const typeLabel: Record<'deposit' | 'balance' | 'refund', string> = {
    deposit: '訂金',
    balance: '尾款／全額',
    refund: '退款',
  };
  const rows = summary.entries.map((e) => [
    e.recordedAt,
    e.bookingId,
    e.guestName,
    e.roomCodes,
    e.checkInDate,
    typeLabel[e.type],
    PAYMENT_METHOD_LABELS[e.method],
    e.amount,
    e.transferLastFour || '',
  ]);
  return buildCsvContent(headers, rows);
}

export function buildGuestsCsv(summary: GuestsAnalyticsSummary): string {
  const headers = [
    '旅客姓名',
    '聯絡電話',
    '累計來訪次數',
    '區間入住總晚數',
    '區間消費總額',
    '最近入住日',
    '備註偏好',
  ];
  const rows = summary.topGuests.map((g) => [
    g.guestName,
    g.guestPhone,
    g.stayCount,
    g.totalNights,
    g.totalSpend,
    g.lastCheckIn,
    g.lastNotes,
  ]);
  return buildCsvContent(headers, rows);
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}


