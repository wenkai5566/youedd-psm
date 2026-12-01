import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { WEEKDAY_ZH } from '../constants/labels';
import {
  addDaysISO,
  calculateRoomOptionStayPrice,
  formatDateISO,
  formatShortDateZh,
  getDefaultRoomRateOption,
  isHolidayNight,
  parseDateISO,
} from '../domain/bookingLogic';
import { useOverlayBackDismiss } from '../hooks/useOverlayBackDismiss';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import type { Booking, Room, RoomBlock } from '../types/domain';
import { RoomStatusMatrix } from './RoomStatusMatrix';
import { SmartDateInput } from './SmartDateInput';

interface AvailabilityCalendarViewProps {
  rooms: Room[];
  bookings: Booking[];
  roomBlocks: RoomBlock[];
  specialHolidayDates: string[];
  todayISO: string;
  anchorDate: string;
  isDesktop: boolean;
  mobileSheetOpen?: boolean;
  onMobileSheetOpenChange?: (open: boolean) => void;
  onSelectDateChange: (dateISO: string) => void;
  onJumpToFloorplan?: (dateISO: string) => void;
  onJumpToGrid: (dateISO: string) => void;
  onBookRoomOnDate: (
    room: Room,
    checkInDate: string,
    checkOutDate: string
  ) => void;
  onInspectBooking: (booking: Booking) => void;
  onInspectRoomBlock: (block: RoomBlock) => void;
}

type CalendarRoomFilter = 'all' | 'xinyue' | 'youde' | 'family4' | 'couple2';
type StayNightsOption = 1 | 2 | 3;

const FILTER_OPTIONS: { id: CalendarRoomFilter; label: string }[] = [
  { id: 'all', label: '全部房型' },
  { id: 'xinyue', label: '本館' },
  { id: 'youde', label: '侑德園' },
  { id: 'family4', label: '4人以上' },
  { id: 'couple2', label: '2人房' },
];

const NIGHTS_OPTIONS: StayNightsOption[] = [1, 2, 3];

function getMonthGridDates(year: number, monthIndex: number): string[] {
  const firstDay = new Date(year, monthIndex, 1);
  const startDow = firstDay.getDay(); // 0 = Sun
  const lastDate = new Date(year, monthIndex + 1, 0).getDate();
  const totalCells = Math.ceil((startDow + lastDate) / 7) * 7;

  const dates: string[] = [];
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(year, monthIndex, 1 - startDow + i);
    dates.push(formatDateISO(d));
  }
  return dates;
}

function getUpcomingSaturdays(todayISO: string, count: number): string[] {
  const start = parseDateISO(todayISO);
  const dow = start.getDay(); // 6 = Saturday
  const daysUntilSat = (6 - dow + 7) % 7;
  const firstSat = addDaysISO(todayISO, daysUntilSat);
  const result: string[] = [];
  for (let i = 0; i < count; i += 1) {
    result.push(addDaysISO(firstSat, i * 7));
  }
  return result;
}

/**
 * 3-in-1 「查空房」 Availability Center:
 * 1. Multi-night Range Check Bar (check-in date + 1/2/3 nights + room filter)
 * 2. Upcoming 8 Saturdays Quick-Scan Strip (answers "which Saturday still has rooms?" in 1 second)
 * 3. Monthly Availability Calendar with continuous multi-night vacancy counts + Option 2 dense room list
 */
export function AvailabilityCalendarView({
  rooms,
  bookings,
  roomBlocks,
  specialHolidayDates,
  todayISO,
  anchorDate,
  isDesktop,
  mobileSheetOpen: controlledSheetOpen,
  onMobileSheetOpenChange,
  onSelectDateChange,
  onJumpToFloorplan,
  onJumpToGrid,
  onBookRoomOnDate,
  onInspectBooking,
  onInspectRoomBlock,
}: AvailabilityCalendarViewProps) {
  const initialParsed = parseDateISO(anchorDate);
  const [viewYear, setViewYear] = useState(initialParsed.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialParsed.getMonth());
  const [selectedDate, setSelectedDate] = useState(anchorDate);
  const [nights, setNights] = useState<StayNightsOption>(1);
  const [filter, setFilter] = useState<CalendarRoomFilter>('all');
  const [localSheetOpen, setLocalSheetOpen] = useState(false);

  const mobileSheetOpen = controlledSheetOpen ?? localSheetOpen;
  const setMobileSheetOpen = (open: boolean) => {
    setLocalSheetOpen(open);
    onMobileSheetOpenChange?.(open);
  };

  /* Interactive Bottom Sheet pull-down-to-dismiss state (blocks browser pull-to-refresh) */
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const [sheetDragY, setSheetDragY] = useState(0);
  const [sheetDragging, setSheetDragging] = useState(false);
  const closeSheetRef = useRef(() => setMobileSheetOpen(false));
  useEffect(() => {
    closeSheetRef.current = () => {
      setSheetDragging(false);
      setSheetDragY(0);
      setMobileSheetOpen(false);
    };
  });

  useOverlayBackDismiss({
    active: !isDesktop && mobileSheetOpen,
    onClose: () => closeSheetRef.current(),
  });

  /* Lock background body scroll while mobile Bottom Sheet is open */
  useEffect(() => {
    if (isDesktop || !mobileSheetOpen) {
      return undefined;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isDesktop, mobileSheetOpen]);

  /* Non-passive native touch listeners so downward sheet drag prevents Chrome Android pull-to-refresh */
  useEffect(() => {
    const sheetEl = sheetRef.current;
    if (isDesktop || !mobileSheetOpen || !sheetEl) {
      return undefined;
    }

    let startY = 0;
    let startX = 0;
    let startTime = 0;
    let canDragSheet = false;
    let activePull = false;
    let currentDragY = 0;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      const inScroll = Boolean(target?.closest('.preno-cal-sheet-body'));
      const scrollTop = sheetScrollRef.current?.scrollTop ?? 0;

      canDragSheet = !inScroll || scrollTop <= 1;
      activePull = false;
      currentDragY = 0;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      startTime = Date.now();
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!canDragSheet || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;

      if (!activePull) {
        if (dy > 6 && dy > Math.abs(dx) * 1.15) {
          activePull = true;
          setSheetDragging(true);
        } else if (dy < -6 || Math.abs(dx) > 12) {
          canDragSheet = false;
          return;
        } else {
          return;
        }
      }

      if (e.cancelable) {
        e.preventDefault();
      }
      currentDragY = Math.max(0, Math.min(340, dy));
      setSheetDragY(currentDragY);
    };

    const handleTouchEnd = () => {
      if (!activePull) return;
      const elapsed = Date.now() - startTime;
      const shouldDismiss =
        currentDragY >= 72 || (currentDragY >= 34 && elapsed < 240);

      activePull = false;
      canDragSheet = false;
      setSheetDragging(false);

      if (shouldDismiss) {
        closeSheetRef.current();
      } else {
        setSheetDragY(0);
      }
    };

    sheetEl.addEventListener('touchstart', handleTouchStart, { passive: true });
    sheetEl.addEventListener('touchmove', handleTouchMove, { passive: false });
    sheetEl.addEventListener('touchend', handleTouchEnd, { passive: true });
    sheetEl.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    return () => {
      sheetEl.removeEventListener('touchstart', handleTouchStart);
      sheetEl.removeEventListener('touchmove', handleTouchMove);
      sheetEl.removeEventListener('touchend', handleTouchEnd);
      sheetEl.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [isDesktop, mobileSheetOpen]);

  const filteredRooms = useMemo(() => {
    return rooms.filter((room) => {
      if (filter === 'xinyue') return room.building === 'xinyue';
      if (filter === 'youde') return room.building === 'youde';
      if (filter === 'family4') return room.maxCapacity >= 4;
      if (filter === 'couple2') return room.standardCapacity <= 2;
      return true;
    });
  }, [rooms, filter]);

  const calendarDates = useMemo(
    () => getMonthGridDates(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const upcomingSaturdays = useMemo(
    () => getUpcomingSaturdays(todayISO, 8),
    [todayISO]
  );

  /* Compute unavailable room IDs per date covering both the month grid (+ lookahead) and upcoming 8 Saturdays (+ lookahead) */
  const unavailableByDate = useMemo(() => {
    const dateSet = new Set<string>();
    for (const d of calendarDates) {
      for (let i = 0; i < nights; i += 1) {
        dateSet.add(addDaysISO(d, i));
      }
    }
    for (const sat of upcomingSaturdays) {
      for (let i = 0; i < nights; i += 1) {
        dateSet.add(addDaysISO(sat, i));
      }
    }

    const map = new Map<string, Set<string>>();
    dateSet.forEach((d) => map.set(d, new Set()));
    if (dateSet.size === 0) return map;

    const sortedDates = Array.from(dateSet).sort();
    const minDate = sortedDates[0];
    const maxEndExclusive = addDaysISO(sortedDates[sortedDates.length - 1], 1);

    for (const b of bookings) {
      if (b.status === 'cancelled') continue;
      if (b.checkOutDate <= minDate || b.checkInDate >= maxEndExclusive) {
        continue;
      }
      let cur = b.checkInDate < minDate ? minDate : b.checkInDate;
      const stop = b.checkOutDate > maxEndExclusive ? maxEndExclusive : b.checkOutDate;
      while (cur < stop) {
        const set = map.get(cur);
        if (set) {
          for (const rid of b.roomIds) set.add(rid);
        }
        cur = addDaysISO(cur, 1);
      }
    }

    for (const blk of roomBlocks) {
      if (blk.endDate <= minDate || blk.startDate >= maxEndExclusive) {
        continue;
      }
      let cur = blk.startDate < minDate ? minDate : blk.startDate;
      const stop = blk.endDate > maxEndExclusive ? maxEndExclusive : blk.endDate;
      while (cur < stop) {
        const set = map.get(cur);
        if (set) set.add(blk.roomId);
        cur = addDaysISO(cur, 1);
      }
    }

    return map;
  }, [bookings, roomBlocks, calendarDates, upcomingSaturdays, nights]);

  /* Helper: count filtered rooms continuously vacant for [startISO, startISO + nights) */
  const countContinuousVacant = (startISO: string): number => {
    let vacant = 0;
    for (const room of filteredRooms) {
      let ok = true;
      for (let i = 0; i < nights; i += 1) {
        const nightISO = addDaysISO(startISO, i);
        if (unavailableByDate.get(nightISO)?.has(room.id)) {
          ok = false;
          break;
        }
      }
      if (ok) vacant += 1;
    }
    return vacant;
  };

  const selectedCheckOutDate = addDaysISO(selectedDate, nights);

  /* Continuous multi-night snapshot for [selectedDate, selectedCheckOutDate) */
  const selectedRangeSnapshot = useMemo(() => {
    const stayMap = new Map<string, Booking>();
    const departMap = new Map<string, Booking>();
    const blockMap = new Map<string, RoomBlock>();
    const vacantPriceMap = new Map<string, number>();

    for (const b of bookings) {
      if (b.status === 'cancelled') continue;
      if (b.checkInDate < selectedCheckOutDate && b.checkOutDate > selectedDate) {
        for (const rid of b.roomIds) {
          if (!stayMap.has(rid)) stayMap.set(rid, b);
        }
      }
      if (b.checkOutDate === selectedDate) {
        for (const rid of b.roomIds) departMap.set(rid, b);
      }
    }
    for (const blk of roomBlocks) {
      if (blk.startDate < selectedCheckOutDate && blk.endDate > selectedDate) {
        if (!blockMap.has(blk.roomId)) blockMap.set(blk.roomId, blk);
      }
    }

    let bookedCount = 0;
    let blockedCount = 0;
    for (const room of filteredRooms) {
      if (stayMap.has(room.id)) {
        bookedCount += 1;
      } else if (blockMap.has(room.id)) {
        blockedCount += 1;
      } else {
        const defaultOpt = getDefaultRoomRateOption(room);
        const totalPrice = calculateRoomOptionStayPrice(
          defaultOpt,
          selectedDate,
          selectedCheckOutDate,
          specialHolidayDates
        );
        vacantPriceMap.set(room.id, totalPrice);
      }
    }
    const vacantCount = Math.max(
      0,
      filteredRooms.length - bookedCount - blockedCount
    );

    return {
      stayMap,
      departMap,
      blockMap,
      vacantPriceMap,
      bookedCount,
      blockedCount,
      vacantCount,
    };
  }, [
    bookings,
    roomBlocks,
    filteredRooms,
    selectedDate,
    selectedCheckOutDate,
    specialHolidayDates,
  ]);

  /* Determine whether any night in the selected range is a holiday/special holiday */
  const rangeRateBadge = useMemo(() => {
    let holidayNights = 0;
    let specialNights = 0;
    for (let i = 0; i < nights; i += 1) {
      const d = addDaysISO(selectedDate, i);
      if (specialHolidayDates.includes(d)) {
        specialNights += 1;
        holidayNights += 1;
      } else if (isHolidayNight(d, specialHolidayDates)) {
        holidayNights += 1;
      }
    }
    if (nights === 1) {
      if (specialNights > 0) return '特殊假日價';
      if (holidayNights > 0) return '假日價';
      return '平日價';
    }
    if (holidayNights === 0) return `${nights}晚平日`;
    if (holidayNights === nights) return `${nights}晚假日`;
    return `含${holidayNights}晚假日`;
  }, [selectedDate, nights, specialHolidayDates]);

  const stepMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
    const nextIso = formatDateISO(next);
    setSelectedDate(nextIso);
    onSelectDateChange(nextIso);
  };

  const monthSwipe = useSwipeGesture({
    onSwipeLeft: () => stepMonth(1),
    onSwipeRight: () => stepMonth(-1),
  });

  const handleStepMonthButton = (delta: -1 | 1) => {
    monthSwipe.triggerSlide(delta > 0 ? 'next' : 'prev');
    stepMonth(delta);
  };

  const jumpToCurrentMonth = () => {
    const t = parseDateISO(todayISO);
    setViewYear(t.getFullYear());
    setViewMonth(t.getMonth());
    setSelectedDate(todayISO);
    onSelectDateChange(todayISO);
  };

  const handleSelectDay = (dateISO: string, openSheetOnMobile = true) => {
    setSelectedDate(dateISO);
    onSelectDateChange(dateISO);
    const parsed = parseDateISO(dateISO);
    if (
      parsed.getFullYear() !== viewYear ||
      parsed.getMonth() !== viewMonth
    ) {
      setViewYear(parsed.getFullYear());
      setViewMonth(parsed.getMonth());
    }
    if (!isDesktop && openSheetOnMobile) {
      setSheetDragY(0);
      setSheetDragging(false);
      setMobileSheetOpen(true);
    }
  };

  const renderDetailContent = (inSheet: boolean) => (
    <>
      <div
        className={`preno-cal-detail-head ${
          inSheet ? 'preno-cal-sheet-drag-zone' : ''
        }`}
      >
        <div>
          <div className="preno-cal-detail-date tabular-nums">
            <span>
              {formatShortDateZh(selectedDate, WEEKDAY_ZH)}
              {nights > 1
                ? ` → ${formatShortDateZh(selectedCheckOutDate, WEEKDAY_ZH)}`
                : ''}
            </span>
            <span className="preno-cal-rate-tag">{rangeRateBadge}</span>
          </div>
          <div className="preno-cal-detail-sub tabular-nums">
            {nights > 1 ? `連住 ${nights} 晚：` : ''}
            可訂{' '}
            <strong style={{ color: 'var(--brand-teal-ink)' }}>
              {selectedRangeSnapshot.vacantCount}
            </strong>{' '}
            · 已訂 <strong>{selectedRangeSnapshot.bookedCount}</strong>
            {selectedRangeSnapshot.blockedCount > 0 && (
              <>
                {' '}· 鎖房 <strong>{selectedRangeSnapshot.blockedCount}</strong>
              </>
            )}
          </div>
        </div>
        <div className="preno-cal-detail-jumps">
          {isDesktop && onJumpToFloorplan && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onJumpToFloorplan(selectedDate)}
            >
              <LayoutGrid size={14} />
              <span>3D 園區</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              if (inSheet) setMobileSheetOpen(false);
              onJumpToGrid(selectedDate);
            }}
          >
            <CalendarDays size={14} />
            <span>時間軸</span>
          </button>
          {inSheet && (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="關閉空房視窗"
              onClick={() => setMobileSheetOpen(false)}
            >
              <X size={18} />
            </button>
          )}
        </div>
      </div>

      <div
        className="preno-cal-sheet-body"
        ref={inSheet ? sheetScrollRef : undefined}
      >
        <RoomStatusMatrix
          rooms={filteredRooms}
          stayMap={selectedRangeSnapshot.stayMap}
          departMap={selectedRangeSnapshot.departMap}
          blockMap={selectedRangeSnapshot.blockMap}
          vacantPriceMap={selectedRangeSnapshot.vacantPriceMap}
          nights={nights}
          todayISO={todayISO}
          compact
          onSelectVacant={(room) => {
            if (inSheet) setMobileSheetOpen(false);
            onBookRoomOnDate(room, selectedDate, selectedCheckOutDate);
          }}
          onInspectBooking={(booking) => {
            if (inSheet) setMobileSheetOpen(false);
            onInspectBooking(booking);
          }}
          onInspectRoomBlock={(block) => {
            if (inSheet) setMobileSheetOpen(false);
            onInspectRoomBlock(block);
          }}
        />
      </div>
    </>
  );

  const backdropAlpha = Math.max(0.12, 0.45 * (1 - sheetDragY / 320));

  return (
    <div className="preno-cal-wrap">
      <div className="preno-cal-shell">
        {/* 1. Multi-Night Range Check Bar + Room Type Filter */}
        <section className="preno-cal-searchbar" aria-label="快速空房查詢">
          <div className="preno-cal-searchbar-top">
            <div className="preno-cal-search-field">
              <span className="preno-cal-search-label">入住日</span>
              <div style={{ width: 142 }}>
                <SmartDateInput
                  id="input-cal-checkin-date"
                  ariaLabel="查詢入住日期"
                  value={selectedDate}
                  className="smart-date-compact"
                  onChange={(d) => handleSelectDay(d, false)}
                />
              </div>
            </div>

            <div className="preno-cal-search-field">
              <span className="preno-cal-search-label">晚數</span>
              <div className="preno-range-group" role="tablist" aria-label="入住晚數">
                {NIGHTS_OPTIONS.map((n) => (
                  <button
                    key={n}
                    id={`btn-cal-nights-${n}`}
                    type="button"
                    role="tab"
                    aria-selected={nights === n}
                    className={`preno-range-btn tabular-nums ${
                      nights === n ? 'active' : ''
                    }`}
                    onClick={() => setNights(n)}
                  >
                    {n}晚
                  </button>
                ))}
              </div>
            </div>

            <div className="preno-cal-search-summary tabular-nums">
              <Search size={14} color="var(--brand-teal)" />
              <span>
                {formatShortDateZh(selectedDate, WEEKDAY_ZH)} 起 {nights} 晚：
                {selectedRangeSnapshot.vacantCount > 0 ? (
                  <strong style={{ color: 'var(--brand-teal-ink)' }}>
                    尚有 {selectedRangeSnapshot.vacantCount} 間可訂
                  </strong>
                ) : (
                  <strong style={{ color: 'var(--status-overdue)' }}>已滿房</strong>
                )}
              </span>
              {!isDesktop && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setSheetDragY(0);
                    setSheetDragging(false);
                    setMobileSheetOpen(true);
                  }}
                >
                  查看房型
                </button>
              )}
            </div>
          </div>

          <div
            className="preno-cal-filters"
            role="tablist"
            aria-label="篩選房型"
            data-no-swipe="true"
          >
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={filter === opt.id}
                className={`preno-cal-chip ${filter === opt.id ? 'is-active' : ''}`}
                onClick={() => setFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* 2. Upcoming 8 Saturdays Quick-Scan Strip */}
        <section className="preno-sat-strip-card" aria-label="未來週六空房快覽">
          <div className="preno-sat-strip-head">
            <span className="preno-sat-strip-title">
              <Sparkles size={13} color="#d97706" />
              未來週六快覽
              {nights > 1 ? `（週六起連住 ${nights} 晚）` : '（假日夜）'}
            </span>
            <span className="preno-sat-strip-hint">點選即可查看該週末空房</span>
          </div>

          <div className="preno-sat-strip-list" data-no-swipe="true">
            {upcomingSaturdays.map((satISO) => {
              const parsed = parseDateISO(satISO);
              const vacant = countContinuousVacant(satISO);
              const tone =
                vacant === 0 ? 'is-full' : vacant <= 3 ? 'is-low' : 'is-open';
              const isSelectedSat = selectedDate === satISO;

              return (
                <button
                  key={satISO}
                  type="button"
                  className={`preno-sat-chip tabular-nums ${tone} ${
                    isSelectedSat ? 'is-selected' : ''
                  }`}
                  onClick={() => handleSelectDay(satISO, true)}
                >
                  <span className="preno-sat-date">
                    {parsed.getMonth() + 1}/{parsed.getDate()}(六)
                  </span>
                  <span className={`preno-sat-avail ${tone}`}>
                    {vacant === 0 ? '滿房' : `餘${vacant}`}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Monthly Calendar + Right Persistent Room List (Desktop) */}
        <div className="preno-cal-layout">
          <section
            className="preno-cal-main"
            aria-label="月曆空房查詢"
            {...monthSwipe.swipeHandlers}
          >
            <div className="preno-cal-head">
              <div className="preno-cal-month-nav">
                <button
                  type="button"
                  className="btn-icon"
                  aria-label="上個月"
                  onClick={() => handleStepMonthButton(-1)}
                >
                  <ChevronLeft size={18} />
                </button>
                <h2 className="preno-cal-month-title tabular-nums">
                  {viewYear} 年 {viewMonth + 1} 月
                </h2>
                <button
                  type="button"
                  className="btn-icon"
                  aria-label="下個月"
                  onClick={() => handleStepMonthButton(1)}
                >
                  <ChevronRight size={18} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={jumpToCurrentMonth}
                >
                  本月
                </button>
              </div>

              <span className="preno-cal-mode-note tabular-nums">
                {nights > 1
                  ? `格內數字＝當日入住連住 ${nights} 晚可訂間數`
                  : '格內數字＝當晚剩餘空房數'}
              </span>
            </div>

            {/* Weekday Header Row (Saturday highlighted as holiday) */}
            <div className="preno-cal-dow-row">
              {WEEKDAY_ZH.map((dow, idx) => (
                <div
                  key={dow}
                  className={`preno-cal-dow-cell ${
                    idx === 6 ? 'is-saturday' : ''
                  }`}
                >
                  週{dow}
                </div>
              ))}
            </div>

            {/* 7-Column Calendar Cells with smooth horizontal page-slide transition */}
            <div className="swipe-stage">
              <div
                key={`${viewYear}-${viewMonth}-${monthSwipe.slideTick}`}
                className={`preno-cal-grid ${monthSwipe.slideClassName}`}
                style={monthSwipe.dragStyle}
              >
                {calendarDates.map((dateISO) => {
                  const parsed = parseDateISO(dateISO);
                  const inMonth = parsed.getMonth() === viewMonth;
                  const isToday = dateISO === todayISO;
                  const isSelected = dateISO === selectedDate;
                  const isInSelectedRange =
                    nights > 1 &&
                    dateISO > selectedDate &&
                    dateISO < selectedCheckOutDate;
                  const isSpecial = specialHolidayDates.includes(dateISO);
                  const holiday = isHolidayNight(dateISO, specialHolidayDates);
                  const totalCount = filteredRooms.length;
                  const vacantCount = countContinuousVacant(dateISO);
                  const occupiedRatio =
                    totalCount > 0
                      ? Math.round(((totalCount - vacantCount) / totalCount) * 100)
                      : 0;

                  const availTone =
                    vacantCount === 0
                      ? 'is-full'
                      : vacantCount <= 3
                        ? 'is-low'
                        : 'is-open';

                  return (
                    <button
                      key={dateISO}
                      type="button"
                      className={`preno-cal-cell ${inMonth ? '' : 'is-outside'} ${
                        holiday ? 'is-holiday' : ''
                      } ${isToday ? 'is-today' : ''} ${
                        isSelected ? 'is-selected' : ''
                      } ${isInSelectedRange ? 'is-in-range' : ''}`}
                      onClick={() => handleSelectDay(dateISO, true)}
                    >
                      <div className="preno-cal-cell-top">
                        <span className="preno-cal-day-num tabular-nums">
                          {parsed.getDate()}
                        </span>
                        {isSpecial && (
                          <span className="preno-cal-star" title="特殊假日">
                            ★
                          </span>
                        )}
                      </div>
                      <div className={`preno-cal-badge tabular-nums ${availTone}`}>
                        {vacantCount === 0 ? '滿房' : `餘${vacantCount}`}
                      </div>
                      <div className="preno-cal-occ-track" aria-hidden="true">
                        <div
                          className={`preno-cal-occ-fill ${availTone}`}
                          style={{ width: `${occupiedRatio}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="preno-cal-legend">
              <span className="preno-legend-item">
                <span className="preno-cal-dot is-open" />
                空房充裕
              </span>
              <span className="preno-legend-item">
                <span className="preno-cal-dot is-low" />
                僅剩 1～3 間
              </span>
              <span className="preno-legend-item">
                <span className="preno-cal-dot is-full" />
                已滿房
              </span>
              <span className="preno-legend-item">
                <span>週六欄＝假日價</span>
              </span>
              <span className="preno-legend-item">
                <span>★ 特殊假日</span>
              </span>
            </div>
          </section>

          {/* Desktop/Tablet: Persistent Right Panel with Option 2 Dense Room List */}
          {isDesktop && (
            <aside className="preno-cal-detail" aria-label="選定區間全房況">
              {renderDetailContent(false)}
            </aside>
          )}
        </div>
      </div>

      {/* Mobile: Pull-down-to-dismiss Bottom Sheet */}
      {!isDesktop && mobileSheetOpen && (
        <div
          className="preno-cal-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="選定區間全房況"
          style={{
            backgroundColor: `rgba(15, 23, 42, ${backdropAlpha.toFixed(3)})`,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSheetOpen(false);
          }}
        >
          <div
            ref={sheetRef}
            className={`preno-cal-sheet ${sheetDragging ? 'is-dragging' : ''}`}
            style={
              sheetDragY > 0
                ? { transform: `translate3d(0, ${sheetDragY}px, 0)` }
                : undefined
            }
          >
            <div
              className="preno-cal-sheet-handle-bar preno-cal-sheet-drag-zone"
              aria-hidden="true"
            >
              <div className="preno-cal-sheet-handle" />
            </div>
            {renderDetailContent(true)}
          </div>
        </div>
      )}
    </div>
  );
}
