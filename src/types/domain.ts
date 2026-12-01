export type BuildingZone = 'xinyue' | 'youde';

export type HousekeepingStatus = 'clean' | 'cleaning' | 'dirty';

export type BookingStatus =
  | 'confirmed'
  | 'checked_in'
  | 'checked_out'
  | 'cancelled';

export type PaymentStatus = 'unpaid' | 'deposit_paid' | 'paid_in_full';

export type DepositTrackingState =
  | 'awaiting_deposit'
  | 'deposit_overdue'
  | 'deposit_paid'
  | 'paid_in_full';

export type BookingSource =
  | 'line'
  | 'phone'
  | 'website'
  | 'booking_com'
  | 'agoda'
  | 'walk_in';

export type PaymentMethod =
  | 'bank_transfer'
  | 'cash'
  | 'credit_card'
  | 'travel_card'
  | 'line_pay';

export interface PaymentRecord {
  id: string;
  type: 'deposit' | 'balance' | 'refund';
  amount: number;
  method: PaymentMethod;
  recordedAt: string; // ISO timestamp or YYYY-MM-DD
  transferLastFour?: string;
  note?: string;
  recordedByEmail: string;
}

export interface RemittanceConfig {
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  contactPhones: string;
  extraLineNote: string;
  updatedAt: string;
  updatedByEmail: string;
}

export type AppView =
  | 'today'
  | 'timeline'
  | 'bookings'
  | 'housekeeping'
  | 'reports'
  | 'settings';

export type BackendMode = 'firebase' | 'demo';

export interface RateTier {
  label: string;
  maxGuests: number;
  standardRate: number;
  weekendRate: number;
}

export interface RoomRateOption {
  key: string;
  label: string;
  guests: number;
  extraBed: boolean;
  standardRate: number;
  weekendRate: number;
}

export interface Room {
  id: string;
  code: string;
  name: string;
  building: BuildingZone;
  floorLabel: string;
  roomType: string;
  standardCapacity: number;
  maxCapacity: number;
  standardRate: number;
  weekendRate: number;
  rateTiers?: RateTier[];
  connectingRoomId?: string;
  housekeepingStatus: HousekeepingStatus;
  housekeepingNote?: string;
  sortOrder: number;
  notes: string;
  isActive: boolean;
}

export interface RoomAllocation {
  roomId: string;
  rateOptionKey: string;
  rateOptionLabel: string;
  guests: number;
  extraBed: boolean;
  extraBedCount?: number;
  originalPrice: number;
  adjustedPrice: number;
}

export interface Booking {
  id: string;
  roomIds: string[];
  roomAllocations: RoomAllocation[];
  guestName: string;
  guestPhone: string;
  checkInDate: string; // YYYY-MM-DD
  checkOutDate: string; // YYYY-MM-DD
  adults: number;
  children: number;
  totalAmount: number;
  depositPaid: number;
  depositDueDate: string; // YYYY-MM-DD remittance deadline for unpaid bookings
  transferLastFour?: string;
  paymentStatus: PaymentStatus;
  status: BookingStatus;
  bookingSource?: BookingSource;
  balancePaymentMethod?: PaymentMethod;
  paymentRecords?: PaymentRecord[];
  roomLocked?: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
  updatedByEmail: string;
}

export type BookingInput = Omit<
  Booking,
  'id' | 'createdAt' | 'updatedAt' | 'updatedByEmail'
>;

export type RoomInput = Omit<Room, 'id'>;

export interface StaffUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
}

export interface AccessControlConfig {
  allowedEmails: string[];
  updatedAt: string;
  updatedByEmail: string;
}

export interface SpecialHolidaysConfig {
  dates: string[]; // Sorted YYYY-MM-DD dates treated as holiday pricing
  updatedAt: string;
  updatedByEmail: string;
}

export interface GuestHistoryMatch {
  guestName: string;
  guestPhone: string;
  visitCount: number;
  lastCheckIn: string;
  lastNotes: string;
}

export interface MonthlyStatsSummary {
  occupancyRate: number;
  occupiedRoomNights: number;
  totalRoomNights: number;
  projectedRevenue: number;
  depositCollected: number;
  balanceDue: number;
}

export type HousekeepingSectionKey =
  | 'turnovers'
  | 'departures'
  | 'stayovers'
  | 'arrivals'
  | 'closed'
  | 'empty';

export interface HousekeepingRoomItem {
  room: Room;
  section: HousekeepingSectionKey;
  departingBooking?: Booking;
  arrivingBooking?: Booking;
  stayoverBooking?: Booking;
  stayNightIndex?: number;
  stayTotalNights?: number;
  activeBlock?: RoomBlock;
}

export interface PeriodRoomPerformance {
  roomId: string;
  roomCode: string;
  roomName: string;
  building: BuildingZone;
  roomNightsSold: number;
  availableNights: number;
  occupancyRate: number;
  revenue: number;
  adr: number;
}

export interface PeriodDailyRevenuePoint {
  dateISO: string;
  label: string;
  occupiedRooms: number;
  occupancyRate: number;
  revenue: number;
}

export interface PeriodPerformanceReport {
  startISO: string;
  endISO: string;
  dayCount: number;
  occupancyRate: number;
  occupiedRoomNights: number;
  totalRoomNights: number;
  grossRevenue: number;
  adr: number;
  revpar: number;
  bookingCount: number;
  byRoom: PeriodRoomPerformance[];
  dailySeries: PeriodDailyRevenuePoint[];
}

export interface ReconciliationEntry {
  id: string;
  bookingId: string;
  guestName: string;
  roomCodes: string;
  checkInDate: string;
  recordedAt: string;
  type: 'deposit' | 'balance' | 'refund';
  method: PaymentMethod;
  amount: number;
  transferLastFour?: string;
}

export interface ReconciliationSummary {
  totalCollected: number;
  totalDeposit: number;
  totalBalance: number;
  totalOutstanding: number;
  byMethod: Array<{
    method: PaymentMethod;
    count: number;
    amount: number;
  }>;
  entries: ReconciliationEntry[];
}

export interface SourcePerformanceItem {
  source: BookingSource;
  bookingCount: number;
  roomNights: number;
  revenue: number;
  sharePercent: number;
  averageOrderValue: number;
}

export interface GuestAnalyticsItem {
  guestName: string;
  guestPhone: string;
  stayCount: number;
  totalNights: number;
  totalSpend: number;
  lastCheckIn: string;
  lastNotes: string;
}

export interface GuestsAnalyticsSummary {
  uniqueGuests: number;
  returningGuests: number;
  returningRate: number;
  averageStayNights: number;
  topGuests: GuestAnalyticsItem[];
}

export interface RoomBlock {
  id: string;
  roomId: string;
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string; // YYYY-MM-DD exclusive
  reason: string;
  createdAt: string;
  updatedByEmail: string;
}

export type RoomBlockInput = Omit<
  RoomBlock,
  'id' | 'createdAt' | 'updatedByEmail'
>;

export interface BreakfastDietaryNote {
  bookingId: string;
  roomCodes: string;
  guestName: string;
  note: string;
}

export interface BreakfastSummary {
  totalAdults: number;
  totalChildren: number;
  totalPortions: number;
  roomCount: number;
  skippedBreakfastRooms?: number;
  dietaryNotes: BreakfastDietaryNote[];
}

export interface BookingConflict {
  roomId: string;
  conflictingBooking: Booking;
  overlappingDates: string[];
}

export interface RoomBlockConflict {
  roomId: string;
  conflictingBlock: RoomBlock;
  overlappingDates: string[];
}

export interface ToastItem {
  id: string;
  tone: 'success' | 'error' | 'info';
  message: string;
}
