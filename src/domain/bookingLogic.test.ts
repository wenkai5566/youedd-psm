import { describe, expect, it } from 'vitest';
import {
  buildInitialDemoBookings,
  buildInitialDemoRoomBlocks,
  INITIAL_XINYUE_ROOMS,
} from '../constants/seedData';
import {
  addDaysISO,
  bookingMatchesDateFilter,
  bookingMatchesSearchQuery,
  buildBookingsCsv,
  buildConfirmationMessageZh,
  calculateBreakfastSummary,
  calculateGuestsSummary,
  calculateMonthlyStats,
  calculatePeriodPerformance,
  calculateReconciliationSummary,
  calculateRoomAllocationStayPrice,
  calculateRoomOptionStayPrice,
  calculateSourcesSummary,
  classifyHousekeepingSections,
  computeGanttBarGeometry,
  computeTimelineWindowAdjustment,
  derivePaymentStatus,
  doDateRangesOverlap,
  enumerateOccupiedNights,
  escapeCsvCell,
  findBookingConflict,
  findConflictForRoomBlock,
  findReturningGuestByPhone,
  findRoomBlockConflictForBooking,
  formatStayRangeZh,
  formatTaiwanPhone,
  getBalanceDue,
  getBookingDisplayStatus,
  getDepositTrackingState,
  getGuestStayHistory,
  getRoomRateOptions,
  getTodayISO,
  isEmailWhitelisted,
  isHolidayNight,
  parseDateISO,
  parseFlexibleDateInput,
  syncExtraBedNotes,
  syncRoomAllocations,
  TIMELINE_MAX_WINDOW_DAYS,
  validateBookingInput,
  validateRoomBlockInput,
} from './bookingLogic';
import type { Booking, BookingInput, RoomBlock } from '../types/domain';

const sampleBooking = (overrides: Partial<Booking> = {}): Booking => ({
  id: 'bk-1',
  roomIds: ['room-a'],
  roomAllocations: [
    {
      roomId: 'room-a',
      rateOptionKey: 'standard',
      rateOptionLabel: '標準4人',
      guests: 4,
      extraBed: false,
      originalPrice: 8000,
      adjustedPrice: 8000,
    },
  ],
  guestName: '測試旅客',
  guestPhone: '0912-345-678',
  checkInDate: '2026-12-01',
  checkOutDate: '2026-12-03',
  adults: 4,
  children: 0,
  totalAmount: 8000,
  depositPaid: 4000,
  depositDueDate: '2026-11-28',
  transferLastFour: '1234',
  paymentStatus: 'deposit_paid',
  status: 'confirmed',
  notes: '靠窗高樓層',
  createdAt: '2026-11-25T00:00:00Z',
  updatedAt: '2026-11-25T00:00:00Z',
  updatedByEmail: 'owner@xinyue.tw',
  ...overrides,
});

describe('bookingLogic double-booking prevention', () => {
  it('allows back-to-back check-out and check-in on the same date', () => {
    expect(
      doDateRangesOverlap('2026-12-01', '2026-12-03', '2026-12-03', '2026-12-05')
    ).toBe(false);
    const existing = [
      sampleBooking({ checkInDate: '2026-12-01', checkOutDate: '2026-12-03' }),
    ];
    expect(
      findBookingConflict(
        {
          roomIds: ['room-a'],
          checkInDate: '2026-12-03',
          checkOutDate: '2026-12-05',
          status: 'confirmed',
        },
        existing
      )
    ).toBeNull();
  });

  it('blocks multi-room booking when any selected room overlaps', () => {
    const existing = [
      sampleBooking({
        roomIds: ['room-a1'],
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-04',
      }),
    ];
    const conflict = findBookingConflict(
      {
        roomIds: ['room-a', 'room-a1'],
        checkInDate: '2026-12-03',
        checkOutDate: '2026-12-05',
        status: 'confirmed',
      },
      existing
    );
    expect(conflict?.roomId).toBe('room-a1');
    expect(conflict?.overlappingDates).toEqual(['2026-12-03']);
  });
});

describe('bookingLogic room pricing options & special holidays', () => {
  it('applies custom special holiday dates as weekend rate even on weekdays', () => {
    const roomA = INITIAL_XINYUE_ROOMS.find((r) => r.id === 'room-a')!;
    const standard = getRoomRateOptions(roomA).find((o) => o.key === 'standard')!;
    // 2026-12-03 is Thursday (normally $4,000), marked as special holiday -> $5,000
    expect(isHolidayNight('2026-12-03', ['2026-12-03'])).toBe(true);
    expect(
      calculateRoomOptionStayPrice(standard, '2026-12-03', '2026-12-04', ['2026-12-03'])
    ).toBe(5000);
    expect(
      calculateRoomOptionStayPrice(standard, '2026-12-03', '2026-12-04', [])
    ).toBe(4000);
  });

  it('treats only Saturday night as default holiday rate (Friday uses weekday rate)', () => {
    const roomA = INITIAL_XINYUE_ROOMS.find((r) => r.id === 'room-a')!;
    const standard = getRoomRateOptions(roomA).find((o) => o.key === 'standard')!;
    // 2026-12-04 is Friday (weekday $4,000), 2026-12-05 is Saturday (holiday $5,000)
    expect(isHolidayNight('2026-12-04', [])).toBe(false);
    expect(isHolidayNight('2026-12-05', [])).toBe(true);
    expect(calculateRoomOptionStayPrice(standard, '2026-12-04', '2026-12-05', [])).toBe(4000);
    expect(calculateRoomOptionStayPrice(standard, '2026-12-05', '2026-12-06', [])).toBe(5000);
    // Fri + Sat = $4,000 + $5,000 = $9,000
    expect(calculateRoomOptionStayPrice(standard, '2026-12-04', '2026-12-06', [])).toBe(9000);
  });

  it('matches official xinyue.tw occupancy plans and multi-person extra beds (+$500/person/night)', () => {
    const roomA = INITIAL_XINYUE_ROOMS.find((r) => r.id === 'room-a')!;
    const roomAOpts = getRoomRateOptions(roomA);
    expect(roomAOpts).toHaveLength(1);
    expect(roomAOpts[0].label).toBe('4人');
    // 2026-12-04 Fri ($4,000) + 2026-12-05 Sat ($5,000) = $9,000
    expect(calculateRoomAllocationStayPrice(roomAOpts[0], 0, '2026-12-04', '2026-12-06')).toBe(9000);
    // +1 extra bed * 2 nights = +$1,000 -> $10,000; +2 extra beds * 2 nights = +$2,000 -> $11,000
    expect(calculateRoomAllocationStayPrice(roomAOpts[0], 1, '2026-12-04', '2026-12-06')).toBe(10000);
    expect(calculateRoomAllocationStayPrice(roomAOpts[0], 2, '2026-12-04', '2026-12-06')).toBe(11000);
    // 2026-12-03 Thu ($4,000) + 2026-12-04 Fri ($4,000) = $8,000
    expect(calculateRoomAllocationStayPrice(roomAOpts[0], 0, '2026-12-03', '2026-12-05')).toBe(8000);

    const cabin = INITIAL_XINYUE_ROOMS.find((r) => r.id === 'room-cabin-24')!;
    const cabinOpts = getRoomRateOptions(cabin);
    expect(cabinOpts.map((o) => o.label)).toEqual(['2人', '4人']);

    const villa = INITIAL_XINYUE_ROOMS.find((r) => r.id === 'room-villa-10')!;
    const villaOpts = getRoomRateOptions(villa);
    expect(villaOpts.map((o) => o.label)).toEqual(['8人以下', '9~10人']);

    const roomMap = new Map(INITIAL_XINYUE_ROOMS.map((r) => [r.id, r]));
    const syncedNotes = syncExtraBedNotes(
      '全素',
      [
        {
          roomId: 'room-a',
          rateOptionKey: 'standard',
          rateOptionLabel: '4人 + 加床2人',
          guests: 6,
          extraBed: true,
          extraBedCount: 2,
          originalPrice: 11000,
          adjustedPrice: 11000,
        },
      ],
      roomMap
    );
    expect(syncedNotes).toBe('[加床：A +2人]；全素');
    // Removing extra beds cleanly removes only the auto tag while preserving manual notes
    expect(syncExtraBedNotes(syncedNotes, [], roomMap)).toBe('全素');
  });

  it('preserves manual room discounts while syncing allocations', () => {
    const initial = syncRoomAllocations(
      ['room-a', 'room-a1'],
      INITIAL_XINYUE_ROOMS,
      '2026-12-03',
      '2026-12-05'
    );
    const discounted = [initial[0], { ...initial[1], adjustedPrice: 5123 }];
    const updated = syncRoomAllocations(
      ['room-a', 'room-a1', 'room-b'],
      INITIAL_XINYUE_ROOMS,
      '2026-12-03',
      '2026-12-05',
      discounted
    );
    expect(updated[1].adjustedPrice).toBe(5123);
  });
});

describe('bookingLogic returning guest lookup, confirmation template & monthly stats', () => {
  it('recognizes returning guests by phone digits ignoring hyphens', () => {
    const history = [
      sampleBooking({ id: 'old-1', checkInDate: '2026-08-10', guestName: '陳老客' }),
      sampleBooking({ id: 'old-2', checkInDate: '2026-10-15', guestName: '陳老客', notes: '素食早餐' }),
      sampleBooking({ id: 'old-cancelled', checkInDate: '2026-11-01', status: 'cancelled' }),
    ];
    const match = findReturningGuestByPhone('0912345678', history);
    expect(match).not.toBeNull();
    expect(match?.visitCount).toBe(2);
    expect(match?.lastNotes).toBe('素食早餐');
  });

  it('generates LINE confirmation message with xinyue.tw bank info when unpaid', () => {
    const msg = buildConfirmationMessageZh(
      sampleBooking({ paymentStatus: 'unpaid', depositPaid: 0 }),
      INITIAL_XINYUE_ROOMS
    );
    expect(msg).toContain('侑德心悅・侑德園');
    expect(msg).toContain('33062567975');
    expect(msg).toContain('羅素貞');
  });

  it('computes monthly occupancy rate and projected revenue accurately', () => {
    const bookings = [
      sampleBooking({
        id: 'm1',
        roomIds: ['room-a', 'room-a1'],
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03',
        totalAmount: 13000,
        depositPaid: 6500,
      }),
    ];
    const stats = calculateMonthlyStats(2026, 11, INITIAL_XINYUE_ROOMS, bookings);
    expect(stats.occupiedRoomNights).toBe(4); // 2 rooms * 2 nights
    expect(stats.projectedRevenue).toBe(13000);
    expect(stats.depositCollected).toBe(6500);
    expect(stats.balanceDue).toBe(6500);
  });

  it('handles phone formatting, manual dates, deposit states, whitelist & validation', () => {
    expect(formatTaiwanPhone('0912345678')).toBe('0912-345-678');
    expect(parseFlexibleDateInput('20261205')).toBe('2026-12-05');
    expect(enumerateOccupiedNights('2026-12-04', '2026-12-06')).toHaveLength(2);
    expect(
      getDepositTrackingState(
        {
          paymentStatus: 'unpaid',
          depositPaid: 0,
          totalAmount: 4550,
          depositDueDate: '2026-11-25',
          status: 'confirmed',
        },
        '2026-11-26'
      )
    ).toBe('deposit_overdue');
    expect(getBalanceDue({ totalAmount: 4550, depositPaid: 1250, paymentStatus: 'deposit_paid' })).toBe(3300);
    expect(derivePaymentStatus(4550, 4550)).toBe('paid_in_full');
    expect(isEmailWhitelisted('ONE@xinyue.tw', ['one@xinyue.tw'])).toBe(true);

    const validInput: BookingInput = {
      roomIds: ['room-a'],
      roomAllocations: [
        {
          roomId: 'room-a',
          rateOptionKey: 'standard',
          rateOptionLabel: '標準4人',
          guests: 4,
          extraBed: false,
          originalPrice: 4000,
          adjustedPrice: 3888,
        },
      ],
      guestName: '王小明',
      guestPhone: '0912345678',
      checkInDate: '2026-12-01',
      checkOutDate: '2026-12-02',
      adults: 2,
      children: 1,
      totalAmount: 3888,
      depositPaid: 1234,
      depositDueDate: '2026-11-28',
      transferLastFour: '',
      paymentStatus: 'deposit_paid',
      status: 'confirmed',
      notes: '',
    };
    expect(validateBookingInput(validInput)).toBeNull();
  });
});

describe('bookingLogic room blocks & daily breakfast count', () => {
  const sampleBlock: RoomBlock = {
    id: 'blk-1',
    roomId: 'room-d1',
    startDate: '2026-12-05',
    endDate: '2026-12-07',
    reason: '冷氣清洗保養',
    createdAt: '2026-11-25T00:00:00Z',
    updatedByEmail: 'owner@xinyue.tw',
  };

  it('prevents double-booking between guest bookings and maintenance room blocks', () => {
    expect(
      validateRoomBlockInput({
        roomId: 'room-d1',
        startDate: '2026-12-05',
        endDate: '2026-12-07',
        reason: '設備維修',
      })
    ).toBeNull();

    // Booking overlapping a block is rejected
    const blockConflict = findRoomBlockConflictForBooking(
      {
        roomIds: ['room-d1'],
        checkInDate: '2026-12-06',
        checkOutDate: '2026-12-08',
        status: 'confirmed',
      },
      [sampleBlock]
    );
    expect(blockConflict?.conflictingBlock.id).toBe('blk-1');
    expect(blockConflict?.overlappingDates).toEqual(['2026-12-06']);

    // Back-to-back check-in on block's endDate is allowed
    expect(
      findRoomBlockConflictForBooking(
        {
          roomIds: ['room-d1'],
          checkInDate: '2026-12-07',
          checkOutDate: '2026-12-08',
          status: 'confirmed',
        },
        [sampleBlock]
      )
    ).toBeNull();

    // Block overlapping an active guest booking is rejected
    const existingBookings = [
      sampleBooking({
        roomIds: ['room-a'],
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03',
      }),
    ];
    expect(
      findConflictForRoomBlock(
        {
          roomId: 'room-a',
          startDate: '2026-12-02',
          endDate: '2026-12-04',
          reason: '油漆工程',
        },
        existingBookings,
        [sampleBlock],
        INITIAL_XINYUE_ROOMS
      )
    ).toContain('無法鎖房');
  });

  it('calculates daily breakfast portions for departures and stayovers and highlights dietary notes', () => {
    const bookings: Booking[] = [
      // Departing today (stayed last night -> eats breakfast)
      sampleBooking({
        id: 'b-dep',
        roomIds: ['room-c1'],
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-02',
        adults: 2,
        children: 0,
        notes: '準時退房',
      }),
      // Stayover (stayed last night -> eats breakfast + dietary note)
      sampleBooking({
        id: 'b-stay',
        roomIds: ['room-a', 'room-a1'],
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-04',
        adults: 4,
        children: 2,
        notes: '早餐 2 位蛋奶素',
      }),
      // Arriving today afternoon -> does NOT eat this morning's breakfast
      sampleBooking({
        id: 'b-arr',
        roomIds: ['room-e'],
        checkInDate: '2026-12-02',
        checkOutDate: '2026-12-03',
        adults: 4,
        children: 0,
        notes: '素食',
      }),
      // No breakfast requested -> excluded from portion count, still highlighted in notes
      sampleBooking({
        id: 'b-nobf',
        roomIds: ['room-d'],
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-02',
        adults: 4,
        children: 0,
        notes: '不需早餐',
      }),
      // Cancelled -> excluded
      sampleBooking({
        id: 'b-cancel',
        roomIds: ['room-b'],
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03',
        adults: 4,
        children: 0,
        status: 'cancelled',
      }),
    ];

    const summary = calculateBreakfastSummary(
      '2026-12-02',
      bookings,
      INITIAL_XINYUE_ROOMS
    );
    expect(summary.totalAdults).toBe(6);
    expect(summary.totalChildren).toBe(2);
    expect(summary.totalPortions).toBe(8);
    expect(summary.roomCount).toBe(3);
    expect(summary.skippedBreakfastRooms).toBe(1);
    expect(summary.dietaryNotes).toHaveLength(2);
    expect(summary.dietaryNotes[0].roomCodes).toBe('A+A1');
    expect(summary.dietaryNotes[1].roomCodes).toBe('D');
  });
});

describe('seedData 1-month demo schedule & room naming integrity', () => {
  it('uses consistent Chinese numerals for 景觀四人木屋', () => {
    const view4 = INITIAL_XINYUE_ROOMS.find((r) => r.id === 'room-cabin-view-4');
    expect(view4?.code).toBe('景觀四人木屋');
  });

  it('generates a conflict-free 1-month schedule with 2-3 rooms/weekday and 10-15 rooms/Saturday', () => {
    const bookings = buildInitialDemoBookings();
    const blocks = buildInitialDemoRoomBlocks();
    const active = bookings.filter((b) => b.status !== 'cancelled');

    // Verify zero booking-vs-booking and zero booking-vs-block conflicts
    for (const b of active) {
      expect(findBookingConflict(b, active, b.id)).toBeNull();
      expect(findRoomBlockConflictForBooking(b, blocks)).toBeNull();
    }

    // Verify occupancy distribution across 31 nights (today .. today + 30)
    const today = getTodayISO();
    let weekdayNights = 0;
    let saturdayNights = 0;
    for (let offset = 0; offset < 31; offset += 1) {
      const dateISO = addDaysISO(today, offset);
      const occupiedRoomIds = new Set<string>();
      for (const b of active) {
        if (b.checkInDate <= dateISO && b.checkOutDate > dateISO) {
          b.roomIds.forEach((rid) => occupiedRoomIds.add(rid));
        }
      }
      const isSat = parseDateISO(dateISO).getDay() === 6;
      if (isSat) {
        saturdayNights += 1;
        expect(occupiedRoomIds.size).toBeGreaterThanOrEqual(10);
        expect(occupiedRoomIds.size).toBeLessThanOrEqual(15);
      } else {
        weekdayNights += 1;
        expect(occupiedRoomIds.size).toBeGreaterThanOrEqual(2);
        expect(occupiedRoomIds.size).toBeLessThanOrEqual(3);
      }
    }

    expect(weekdayNights).toBeGreaterThanOrEqual(25);
    expect(saturdayNights).toBeGreaterThanOrEqual(4);

    // Returning guests (repeat phone across non-cancelled stays) should be realistic (3-5 guests)
    const phoneCounts = new Map<string, number>();
    for (const b of active) {
      const digits = b.guestPhone.replace(/\D/g, '');
      phoneCounts.set(digits, (phoneCounts.get(digits) || 0) + 1);
    }
    const returningCount = Array.from(phoneCounts.values()).filter(
      (count) => count >= 2
    ).length;
    expect(returningCount).toBeGreaterThanOrEqual(2);
    expect(returningCount).toBeLessThanOrEqual(5);
  });

  it('maps every booking into exactly one intuitive display status via getBookingDisplayStatus', () => {
    const today = '2026-12-01';

    expect(
      getBookingDisplayStatus(
        sampleBooking({
          status: 'confirmed',
          paymentStatus: 'unpaid',
          depositPaid: 0,
          depositDueDate: '2026-11-30',
        }),
        today
      )
    ).toMatchObject({ key: 'overdue', label: '逾期未匯', barClass: 'bar-red' });

    expect(
      getBookingDisplayStatus(
        sampleBooking({
          status: 'confirmed',
          paymentStatus: 'unpaid',
          depositPaid: 0,
          depositDueDate: '2026-12-03',
        }),
        today
      )
    ).toMatchObject({ key: 'awaiting', label: '待付訂', barClass: 'bar-amber' });

    expect(
      getBookingDisplayStatus(
        sampleBooking({
          status: 'confirmed',
          paymentStatus: 'deposit_paid',
          depositPaid: 1000,
        }),
        today
      )
    ).toMatchObject({ key: 'booked', label: '已預訂', barClass: 'bar-blue' });

    expect(
      getBookingDisplayStatus(
        sampleBooking({
          status: 'confirmed',
          paymentStatus: 'paid_in_full',
          depositPaid: 4000,
          totalAmount: 4000,
        }),
        today
      )
    ).toMatchObject({ key: 'booked', label: '已預訂', barClass: 'bar-blue' });

    expect(
      getBookingDisplayStatus(
        sampleBooking({
          status: 'checked_in',
          paymentStatus: 'deposit_paid',
          depositPaid: 1000,
        }),
        today
      )
    ).toMatchObject({ key: 'checked_in', label: '入住中', barClass: 'bar-green' });

    expect(
      getBookingDisplayStatus(
        sampleBooking({ status: 'checked_out', paymentStatus: 'paid_in_full' }),
        today
      )
    ).toMatchObject({ key: 'checked_out', label: '已退房', barClass: 'bar-gray' });

    expect(
      getBookingDisplayStatus(
        sampleBooking({ status: 'cancelled', paymentStatus: 'unpaid' }),
        today
      )
    ).toMatchObject({ key: 'cancelled', label: '已取消', barClass: 'bar-gray' });
  });

  it('extends and trims rolling horizontal timeline buffer while preserving exact visible date', () => {
    const start = '2026-11-17';

    // Mid-window: no adjustment needed
    expect(
      computeTimelineWindowAdjustment(start, 60, 20, 6, { allowLeftMutation: true })
    ).toBeNull();

    // Near right edge while actively scrolling: append 30 days on right with 0 left shift
    const rightExtend = computeTimelineWindowAdjustment(start, 60, 48, 6, {
      allowLeftMutation: false,
    });
    expect(rightExtend).toEqual({
      nextStart: start,
      nextTotalDays: 90,
      deltaLeftCols: 0,
    });

    // Near left edge while scrolling (allowLeftMutation: false): defer until scrollend
    expect(
      computeTimelineWindowAdjustment(start, 60, 4, 6, { allowLeftMutation: false })
    ).toBeNull();

    // Near left edge on scrollend (allowLeftMutation: true): prepend 30 days and shift scrollLeft +30 cols
    const leftExtend = computeTimelineWindowAdjustment(start, 60, 4, 6, {
      allowLeftMutation: true,
    });
    expect(leftExtend).not.toBeNull();
    expect(leftExtend?.deltaLeftCols).toBe(30);
    expect(leftExtend?.nextTotalDays).toBe(90);
    expect(addDaysISO(leftExtend!.nextStart, 4 + leftExtend!.deltaLeftCols)).toBe(
      addDaysISO(start, 4)
    );

    // Beyond max window (120 days) on scrollend: trims far-left columns and keeps visible date identical
    const trimmed = computeTimelineWindowAdjustment(start, 150, 120, 6, {
      allowLeftMutation: true,
    });
    expect(trimmed).not.toBeNull();
    expect(trimmed!.nextTotalDays).toBeLessThanOrEqual(TIMELINE_MAX_WINDOW_DAYS);
    expect(trimmed!.deltaLeftCols).toBeLessThan(0);
    expect(addDaysISO(trimmed!.nextStart, 120 + trimmed!.deltaLeftCols)).toBe(
      addDaysISO(start, 120)
    );
  });

  it('formats stay ranges with explicit years and matches bookings by date or search query', () => {
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'] as const;
    expect(formatStayRangeZh('2026-12-05', '2026-12-06', weekdays)).toBe(
      '2026/12/5(六) → 12/6(日)'
    );
    expect(formatStayRangeZh('2026-12-31', '2027-01-02', weekdays)).toBe(
      '2026/12/31(四) → 2027/1/2(六)'
    );

    const stay = sampleBooking({
      roomIds: ['room-a'],
      guestName: '林美玲',
      guestPhone: '0912-345-678',
      checkInDate: '2026-12-31',
      checkOutDate: '2027-01-02',
    });

    // Night occupancy check: Dec 31 and Jan 1 occupied; Jan 2 checkout day is not
    expect(bookingMatchesDateFilter(stay, '2026-12-31')).toBe(true);
    expect(bookingMatchesDateFilter(stay, '2027-01-01')).toBe(true);
    expect(bookingMatchesDateFilter(stay, '2027-01-02')).toBe(false);

    const roomMap = new Map(INITIAL_XINYUE_ROOMS.map((r) => [r.id, r]));
    expect(bookingMatchesSearchQuery(stay, '2027/1/1', roomMap)).toBe(true);
    expect(bookingMatchesSearchQuery(stay, '2026-12', roomMap)).toBe(true);
    expect(bookingMatchesSearchQuery(stay, '12/31', roomMap)).toBe(true);
    expect(bookingMatchesSearchQuery(stay, '2027/1/5', roomMap)).toBe(false);
  });

  it('aligns Gantt bars strictly to occupied stay nights via computeGanttBarGeometry', () => {
    // Window starts 2026-12-01, 14 cols, 62px/col
    // 1-night stay on 12/5 (col 4): left = 4*62 + 1 = 249, width = 62 - 2 = 60 (native Preno full-cell fill)
    const oneNight = computeGanttBarGeometry(
      '2026-12-01',
      14,
      '2026-12-05',
      '2026-12-06',
      62
    );
    expect(oneNight).toEqual({
      leftPx: 249,
      widthPx: 60,
      startsInside: true,
      endsInside: true,
    });

    // Back-to-back stay starting 12/6 (col 5): left = 5*62 + 1 = 311 -> exact 2px hairline seam after 249 + 60 = 309
    const nextNight = computeGanttBarGeometry(
      '2026-12-01',
      14,
      '2026-12-06',
      '2026-12-08',
      62
    );
    expect(nextNight.leftPx - (oneNight.leftPx + oneNight.widthPx)).toBe(2);
    expect(nextNight.widthPx).toBe(2 * 62 - 2);

    // Stay clipped at left window boundary: startsInside = false, leftPx = 0
    const clippedLeft = computeGanttBarGeometry(
      '2026-12-01',
      14,
      '2026-11-29',
      '2026-12-02',
      62
    );
    expect(clippedLeft).toEqual({
      leftPx: 0,
      widthPx: 62 - 1,
      startsInside: false,
      endsInside: true,
    });
  });
});

describe('Preno 2026 commercial features (housekeeping, reports, CSV, remittance)', () => {
  it('classifies rooms into all 6 Preno housekeeping workflow sections accurately', () => {
    const rooms = INITIAL_XINYUE_ROOMS.slice(0, 6);
    const dateISO = '2026-12-10';
    const bookings: Booking[] = [
      // Room 0: Turnover (departing & arriving same day)
      sampleBooking({
        id: 'hk-dep',
        roomIds: [rooms[0].id],
        guestName: '前客',
        checkInDate: '2026-12-08',
        checkOutDate: '2026-12-10',
        status: 'checked_in',
      }),
      sampleBooking({
        id: 'hk-arr-turn',
        roomIds: [rooms[0].id],
        guestName: '新客',
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-12',
        status: 'confirmed',
      }),
      // Room 1: Departure only
      sampleBooking({
        id: 'hk-dep-only',
        roomIds: [rooms[1].id],
        guestName: '退房客',
        checkInDate: '2026-12-09',
        checkOutDate: '2026-12-10',
        status: 'checked_in',
      }),
      // Room 2: Stayover (night 2 of 3)
      sampleBooking({
        id: 'hk-stay',
        roomIds: [rooms[2].id],
        guestName: '續住客',
        checkInDate: '2026-12-09',
        checkOutDate: '2026-12-12',
        status: 'checked_in',
      }),
      // Room 3: Arrival only
      sampleBooking({
        id: 'hk-arr-only',
        roomIds: [rooms[3].id],
        guestName: '今日入住客',
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-11',
        status: 'confirmed',
      }),
    ];
    const blocks: RoomBlock[] = [
      // Room 4: Closed / Maintenance
      {
        id: 'blk-hk',
        roomId: rooms[4].id,
        startDate: '2026-12-09',
        endDate: '2026-12-12',
        reason: '冷氣保養',
        createdAt: '2026-12-01T00:00:00Z',
        updatedByEmail: 'owner@xinyue.tw',
      },
    ];
    // Room 5: Empty

    const classified = classifyHousekeepingSections(dateISO, rooms, bookings, blocks);
    expect(classified.turnovers).toHaveLength(1);
    expect(classified.turnovers[0].room.id).toBe(rooms[0].id);
    expect(classified.departures).toHaveLength(1);
    expect(classified.departures[0].room.id).toBe(rooms[1].id);
    expect(classified.stayovers).toHaveLength(1);
    expect(classified.stayovers[0].stayNightIndex).toBe(2);
    expect(classified.stayovers[0].stayTotalNights).toBe(3);
    expect(classified.arrivals).toHaveLength(1);
    expect(classified.arrivals[0].room.id).toBe(rooms[3].id);
    expect(classified.closed).toHaveLength(1);
    expect(classified.closed[0].room.id).toBe(rooms[4].id);
    expect(classified.empty).toHaveLength(1);
    expect(classified.empty[0].room.id).toBe(rooms[5].id);
  });

  it('computes Occupancy, ADR, RevPAR, Reconciliation, Sources, and Returning Guests accurately', () => {
    const rooms = INITIAL_XINYUE_ROOMS.slice(0, 2); // 2 active rooms
    const bookings: Booking[] = [
      sampleBooking({
        id: 'rep-1',
        roomIds: [rooms[0].id],
        guestName: '王小明',
        guestPhone: '0912-345-678',
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03', // 2 nights
        totalAmount: 8000,
        depositPaid: 2400,
        balancePaymentMethod: 'cash',
        paymentStatus: 'paid_in_full',
        bookingSource: 'line',
        status: 'checked_out',
      }),
      sampleBooking({
        id: 'rep-2',
        roomIds: [rooms[1].id],
        guestName: '王小明',
        guestPhone: '0912345678',
        checkInDate: '2026-12-02',
        checkOutDate: '2026-12-03', // 1 night
        totalAmount: 4000,
        depositPaid: 1200,
        paymentRecords: [
          {
            id: 'pay-lp-1',
            type: 'deposit',
            amount: 1200,
            method: 'line_pay',
            recordedAt: '2026-12-01T10:00:00Z',
            recordedByEmail: 'owner@xinyue.tw',
          },
        ],
        paymentStatus: 'deposit_paid',
        bookingSource: 'phone',
        status: 'confirmed',
      }),
    ];

    // Period 2026-12-01..2026-12-02 (2 days * 2 rooms = 4 available room-nights; 3 occupied)
    const perf = calculatePeriodPerformance('2026-12-01', '2026-12-02', rooms, bookings);
    expect(perf.totalRoomNights).toBe(4);
    expect(perf.occupiedRoomNights).toBe(3);
    expect(perf.occupancyRate).toBe(75);
    expect(perf.grossRevenue).toBe(12000);
    expect(perf.adr).toBe(4000);
    expect(perf.revpar).toBe(3000);
    expect(perf.dailySeries).toHaveLength(2);

    // Reconciliation
    const recon = calculateReconciliationSummary('2026-12-01', '2026-12-05', bookings, rooms);
    expect(recon.totalCollected).toBe(9200); // 8000 + 1200
    expect(recon.totalOutstanding).toBe(2800); // 4000 - 1200
    const bankRow = recon.byMethod.find((m) => m.method === 'bank_transfer');
    const cashRow = recon.byMethod.find((m) => m.method === 'cash');
    const linePayRow = recon.byMethod.find((m) => m.method === 'line_pay');
    expect(bankRow?.amount).toBe(2400);
    expect(cashRow?.amount).toBe(5600);
    expect(linePayRow?.amount).toBe(1200);

    // Sources
    const sources = calculateSourcesSummary('2026-12-01', '2026-12-05', bookings);
    expect(sources[0].source).toBe('line');
    expect(sources[0].revenue).toBe(8000);
    expect(sources[0].sharePercent).toBeCloseTo(66.7, 1);

    // Returning guests & stay history
    const guests = calculateGuestsSummary('2026-12-01', '2026-12-05', bookings);
    expect(guests.uniqueGuests).toBe(1);
    expect(guests.returningGuests).toBe(1);
    expect(guests.returningRate).toBe(100);
    expect(guests.topGuests[0].totalSpend).toBe(12000);

    const history = getGuestStayHistory('0912-345-678', bookings, 'rep-2');
    expect(history).toHaveLength(1);
    expect(history[0].id).toBe('rep-1');
  });

  it('escapes CSV cells properly and prepends UTF-8 BOM for Excel Chinese compatibility', () => {
    expect(escapeCsvCell('普通文字')).toBe('普通文字');
    expect(escapeCsvCell('含逗號,與"引號"')).toBe('"含逗號,與""引號"""');
    expect(escapeCsvCell('換行\n文字')).toBe('"換行\n文字"');

    const csv = buildBookingsCsv(
      [sampleBooking({ notes: '素食, 不吃蔥' })],
      INITIAL_XINYUE_ROOMS
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"素食, 不吃蔥"');
  });

  it('uses custom RemittanceConfig when generating unpaid LINE confirmation notice', () => {
    const msg = buildConfirmationMessageZh(
      sampleBooking({
        guestName: '林小姐',
        paymentStatus: 'unpaid',
        depositPaid: 0,
      }),
      INITIAL_XINYUE_ROOMS,
      {
        bankCode: '808',
        bankName: '玉山銀行桃園分行',
        accountNumber: '0123-456-789012',
        accountHolder: '拉拉山侑德測試戶',
        contactPhones: '0911-222-333',
        extraLineNote: '請於入住前一日聯繫山區路況。',
        updatedAt: '2026-12-01T00:00:00Z',
        updatedByEmail: 'owner@xinyue.tw',
      }
    );
    expect(msg).toContain('銀行代碼：808（玉山銀行桃園分行）');
    expect(msg).toContain('0123-456-789012');
    expect(msg).toContain('拉拉山侑德測試戶');
    expect(msg).toContain('0911-222-333');
    expect(msg).toContain('請於入住前一日聯繫山區路況。');
  });

  it('verifies SHA-256 hashing and rejects invalid or empty demo gate credentials', async () => {
    const { sha256Hex, verifyDemoCredentials } = await import('./demoAuth');
    // NIST standard SHA-256 vector for "abc"
    await expect(sha256Hex('abc')).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
    await expect(verifyDemoCredentials('', '')).resolves.toBe(false);
    await expect(verifyDemoCredentials('admin', 'wrongpass')).resolves.toBe(false);
  });

  it('enforces the 4 guesthouse booking sources (default phone), demo-only guest names, and curated 全包 charters', async () => {
    const { BOOKING_SOURCE_ORDER } = await import('../constants/labels');
    const { formatRoomCodesCompact, normalizeBookingRecord } = await import(
      './bookingLogic'
    );

    expect(BOOKING_SOURCE_ORDER).toEqual(['phone', 'line', 'walk_in', 'other']);

    // Missing or legacy OTA sources normalize to default 'phone'
    const normalized = normalizeBookingRecord({
      id: 'legacy-1',
      roomIds: ['room-a'],
      bookingSource: 'agoda' as never,
    });
    expect(normalized.bookingSource).toBe('phone');

    const demoBookings = buildInitialDemoBookings();
    const validSourceSet = new Set<string>(BOOKING_SOURCE_ORDER);
    for (const b of demoBookings) {
      expect(validSourceSet.has(b.bookingSource || '')).toBe(true);
      expect(b.guestName.includes('（範例）')).toBe(true);
      expect(b.guestPhone.startsWith('0900-000-')).toBe(true);
    }

    // Must include full-house (all 15 rooms) and building charter (全包) bookings
    const fullHouse = demoBookings.find(
      (b) => b.roomIds.length === INITIAL_XINYUE_ROOMS.length
    );
    expect(fullHouse).toBeDefined();
    expect(
      formatRoomCodesCompact(fullHouse!.roomIds, INITIAL_XINYUE_ROOMS)
    ).toBe('全館全包（15間）');

    const xinyueIds = INITIAL_XINYUE_ROOMS.filter(
      (r) => r.building === 'xinyue'
    ).map((r) => r.id);
    const youdeIds = INITIAL_XINYUE_ROOMS.filter(
      (r) => r.building === 'youde'
    ).map((r) => r.id);
    expect(formatRoomCodesCompact(xinyueIds, INITIAL_XINYUE_ROOMS)).toBe(
      '心悅本館全包（11間）'
    );
    expect(formatRoomCodesCompact(youdeIds, INITIAL_XINYUE_ROOMS)).toBe(
      '侑德園木屋全包（4棟）'
    );
  });
});


