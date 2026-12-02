import type {
  AppView,
  BookingSource,
  BookingStatus,
  BuildingZone,
  DepositTrackingState,
  HousekeepingSectionKey,
  HousekeepingStatus,
  PaymentMethod,
  PaymentStatus,
  RemittanceConfig,
} from '../types/domain';

export const APP_BRAND = {
  title: '侑德心悅・侑德園',
  subtitle: '拉拉山民宿訂房管理系統',
  shortTitle: '侑德訂房',
} as const;

export const BANK_REMITTANCE_INFO = {
  bankCode: '050',
  bankName: '台灣中小企業銀行 八德分行（活儲）',
  accountNumber: '33062567975',
  accountHolder: '羅素貞',
  contactPhones: '03-3912731 或 0910-264643',
} as const;

export const DEFAULT_REMITTANCE_CONFIG: RemittanceConfig = {
  bankCode: BANK_REMITTANCE_INFO.bankCode,
  bankName: BANK_REMITTANCE_INFO.bankName,
  accountNumber: BANK_REMITTANCE_INFO.accountNumber,
  accountHolder: BANK_REMITTANCE_INFO.accountHolder,
  contactPhones: BANK_REMITTANCE_INFO.contactPhones,
  extraLineNote: '期待在拉拉山與您相見！',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedByEmail: 'system',
};

export const BUILDING_LABELS: Record<BuildingZone, string> = {
  xinyue: '侑德心悅（本館）',
  youde: '侑德園（木屋區）',
};

export const BUILDING_SHORT_LABELS: Record<BuildingZone, string> = {
  xinyue: '心悅館',
  youde: '侑德園',
};

export const HOUSEKEEPING_LABELS: Record<HousekeepingStatus, string> = {
  clean: '已清潔',
  cleaning: '清掃中',
  dirty: '待打掃',
};

export const HOUSEKEEPING_SECTION_META: Record<
  HousekeepingSectionKey,
  { label: string; desc: string }
> = {
  turnovers: { label: '同日交接（退→入）', desc: '今日退房且同日有新客入住，最優先整理' },
  departures: { label: '今日退房', desc: '旅客今日退房，需全面更換床組與衛浴清潔' },
  stayovers: { label: '續住客房', desc: '旅客續住中，依需求補充備品或更換床單' },
  arrivals: { label: '空房待入', desc: '前晚空房、今日有新客入住，入前巡檢開窗備品' },
  closed: { label: '鎖房／維護', desc: '維修保養或保留中，暫停接待' },
  empty: { label: '當日空房', desc: '今日無入住與退房，可安排深度清潔或巡房' },
};

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  confirmed: '已預訂',
  checked_in: '入住中',
  checked_out: '已退房',
  cancelled: '已取消',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: '待付訂',
  deposit_paid: '已付訂',
  paid_in_full: '已付清',
};

export const DEPOSIT_TRACKING_LABELS: Record<DepositTrackingState, string> = {
  awaiting_deposit: '待付訂',
  deposit_overdue: '逾期未匯',
  deposit_paid: '已付訂',
  paid_in_full: '已付清',
};

export const BOOKING_SOURCE_LABELS: Record<BookingSource, string> = {
  phone: '電話',
  line: 'LINE',
  walk_in: '現場',
  other: '其他（親友等）',
};

export const BOOKING_SOURCE_SHORT_LABELS: Record<BookingSource, string> = {
  phone: '電話',
  line: 'LINE',
  walk_in: '現場',
  other: '其他',
};

export const BOOKING_SOURCE_ORDER: BookingSource[] = [
  'phone',
  'line',
  'walk_in',
  'other',
];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: '銀行匯款',
  cash: '現金',
  credit_card: '刷卡',
  travel_card: '國旅卡',
  line_pay: 'LINE Pay',
};

export const PAYMENT_METHOD_ORDER: PaymentMethod[] = [
  'bank_transfer',
  'cash',
  'credit_card',
  'travel_card',
  'line_pay',
];

export const NAV_LABELS: Record<AppView, string> = {
  today: '今日',
  timeline: '房況',
  bookings: '訂單',
  housekeeping: '房務',
  reports: '報表',
  settings: '設定',
};

export const WEEKDAY_ZH = ['日', '一', '二', '三', '四', '五', '六'] as const;

export const ROOM_BLOCK_REASON_PRESETS = [
  '設備維修',
  '冷氣保養',
  '油漆／裝修',
  '老闆親友自留',
  '公休不開放',
] as const;
