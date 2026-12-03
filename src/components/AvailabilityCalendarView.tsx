import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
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
  { id: 'xinyue', label: '本館（11間）' },
  { id: 'youde', label: '侑德園（4棟）' },
  { id: 'family4', label: '4人以上' },
  { id: 'couple2', label: '2人房' },
];

const NIGHTS_OPTIONS: StayNightsOption[] = [1, 2, 3];

/**
 * Always returns an exact 6-row × 7-column (42-cell) month matrix so switching
 * months never changes calendar height or causes layout jump.
 */
function getFixedMonthGridDates(year: number, monthIndex: number): string[] {
  const firstDay = new Date(year, monthIndex, 1);
  const startDow = firstDay.getDay(); // 0 = Sun
  const totalCells = 42;

  const dates: string[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const d = new Date(year, monthIndex, 1 - startDow + i);
    dates.push(formatDateISO(d));
  }
  return dates;
}

/**
 * Streamlined Calendar-First 「查空房」 View:
 * - Compact 2-row header (Month Nav + single-line Nights/Room filter)
 * - Fixed 6×7 (42-cell) grid that never jumps height when changing months
 * - Mobile: tap any date to open pull-down Bottom Sheet with available rooms
 * - Desktop: persistent side-by-side 6-row calendar + room status matrix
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

  /* Interactive Bottom Sheet pull-down-to-dismiss state */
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
    () => getFixedMonthGridDates(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  /* Precompute unavailable room-ID set for every date covering the 6-week grid + lookahead nights */
  const unavailableByDate = useMemo(() => {
    const allowedRoomIds = new Set(filteredRooms.map((r) => r.id));
    const dateSet = new Set<string>();
    for (const d of calendarDates) {
      dateSet.add(d);
      for (let i = 1; i < nights; i += 1) {
        dateSet.add(addDaysISO(d, i));
      }
    }

    const activeBookings = bookings.filter((b) => b.status !== 'cancelled');
    const map = new Map<string, Set<string>>();

    for (const dateISO of dateSet) {
      const busy = new Set<string>();
      for (const b of activeBookings) {
        if (b.checkInDate <= dateISO && b.checkOutDate > dateISO) {
          for (const rid of b.roomIds) {
            if (allowedRoomIds.has(rid)) busy.add(rid);
          }
        }
      }
      for (const blk of roomBlocks) {
        if (
          allowedRoomIds.has(blk.roomId) &&
          blk.startDate <= dateISO &&
          blk.endDate > dateISO
        ) {
          busy.add(blk.roomId);
        }
      }
      map.set(dateISO, busy);
    }

    return map;
  }, [bookings, roomBlocks, filteredRooms, calendarDates, nights]);

  const countContinuousVacant = (startISO: string): number => {
    if (nights === 1) {
      const busy = unavailableByDate.get(startISO);
      return Math.max(0, filteredRooms.length - (busy ? busy.size : 0));
    }
    let count = 0;
    for (const room of filteredRooms) {
      let freeAllNights = true;
      for (let i = 0; i < nights; i += 1) {
        const d = addDaysISO(startISO, i);
        if (unavailableByDate.get(d)?.has(room.id)) {
          freeAllNights = false;
          break;
        }
      }
      if (freeAllNights) count += 1;
    }
    return count;
  };

  const selectedCheckOutDate = addDaysISO(selectedDate, nights);

  /* Selected date-range room matrix snapshot */
  const selectedRangeSnapshot = useMemo(() => {
    const stayMap = new Map<string, Booking>();
    const departMap = new Map<string, Booking>();
    const blockMap = new Map<string, RoomBlock>();
    const vacantPriceMap = new Map<string, number>();

    const activeBookings = bookings.filter((b) => b.status !== 'cancelled');
    for (const b of activeBookings) {
      if (b.checkInDate < selectedCheckOutDate && b.checkOutDate > selectedDate) {
        b.roomIds.forEach((rid) => {
          if (!stayMap.has(rid)) stayMap.set(rid, b);
        });
      }
      if (b.checkOutDate === selectedDate) {
        b.roomIds.forEach((rid) => departMap.set(rid, b));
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
        <div className="preno-cal-layout">
          <section
            className="preno-cal-main"
            aria-label="月曆空房查詢"
            {...monthSwipe.swipeHandlers}
          >
            {/* Row 1: Compact Month Navigation */}
            <div className="preno-cal-head">
              <div className="preno-cal-month-nav">
                <button
                  id="btn-cal-prev-month"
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
                  id="btn-cal-next-month"
                  type="button"
                  className="btn-icon"
                  aria-label="下個月"
                  onClick={() => handleStepMonthButton(1)}
                >
                  <ChevronRight size={18} />
                </button>
              </div>

              <button
                id="btn-cal-today-month"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={jumpToCurrentMonth}
              >
                本月
              </button>
            </div>

            {/* Row 2: Single-Line Compact Filter Bar (Nights + Room Type Select) */}
            <div className="preno-cal-toolbar" data-no-swipe="true">
              <div
                className="preno-range-group"
                role="tablist"
                aria-label="入住晚數"
              >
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

              <select
                id="select-cal-room-filter"
                aria-label="篩選房型"
                className="select preno-cal-filter-select"
                value={filter}
                onChange={(e) => setFilter(e.target.value as CalendarRoomFilter)}
              >
                {FILTER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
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
                  {dow}
                </div>
              ))}
            </div>

            {/* Fixed 6×7 (42-cell) Calendar Grid — constant height across all months */}
            <div className="swipe-stage">
              <div
                key={`${viewYear}-${viewMonth}-${monthSwipe.slideTick}`}
                className={`preno-cal-grid is-fixed-6rows ${monthSwipe.slideClassName}`}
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
                充裕
              </span>
              <span className="preno-legend-item">
                <span className="preno-cal-dot is-low" />
                剩 1～3 間
              </span>
              <span className="preno-legend-item">
                <span className="preno-cal-dot is-full" />
                滿房
              </span>
              <span className="preno-legend-item">
                <span>六＝假日</span>
              </span>
              <span className="preno-legend-item">
                <span>★ 特殊假日</span>
              </span>
            </div>
          </section>

          {/* Desktop/Tablet: Persistent Right Panel with Room List */}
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
