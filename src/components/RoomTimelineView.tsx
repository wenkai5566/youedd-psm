import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  LayoutGrid,
  Lock,
  Phone,
  Search,
  Star,
  Users,
  X,
} from 'lucide-react';
import {
  BOOKING_SOURCE_LABELS,
  BUILDING_LABELS,
  HOUSEKEEPING_LABELS,
  WEEKDAY_ZH,
} from '../constants/labels';
import {
  addDaysISO,
  computeGanttBarGeometry,
  computeTimelineWindowAdjustment,
  findBookingConflict,
  findRoomBlockConflictForBooking,
  formatCurrencyTWD,
  formatShortDateZh,
  generateDateRange,
  getBalanceDue,
  getBookingDisplayStatus,
  getDepositTrackingState,
  getNightsCount,
  getTodayISO,
  isHolidayNight,
  parseDateISO,
  syncRoomAllocations,
  TIMELINE_INITIAL_PAST_DAYS,
  TIMELINE_INITIAL_TOTAL_DAYS,
} from '../domain/bookingLogic';
import type {
  Booking,
  BookingInput,
  BuildingZone,
  HousekeepingStatus,
  Room,
  RoomBlock,
} from '../types/domain';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { AvailabilityCalendarView } from './AvailabilityCalendarView';
import type { BookingDraftPreset } from './BookingFormModal';
import { NativeModalDialog } from './NativeModalDialog';
import { SmartDateInput } from './SmartDateInput';

const Campus3DFloorplan = lazy(() =>
  import('./Campus3DFloorplan').then((mod) => ({
    default: mod.Campus3DFloorplan,
  }))
);

export type GridDisplayMode = 'grid' | 'calendar' | 'floorplan';

interface RoomTimelineViewProps {
  rooms: Room[];
  bookings: Booking[];
  roomBlocks: RoomBlock[];
  specialHolidayDates: string[];
  isDesktop: boolean;
  displayMode?: GridDisplayMode;
  onDisplayModeChange?: (mode: GridDisplayMode) => void;
  calendarSheetOpen?: boolean;
  onCalendarSheetOpenChange?: (open: boolean) => void;
  onCreateBookingAt: (preset?: BookingDraftPreset) => void;
  onInspectBooking: (booking: Booking) => void;
  onMoveBooking: (
    booking: Booking,
    nextInput: BookingInput,
    summaryLabel: string
  ) => Promise<void>;
  onCreateRoomBlockAt?: (roomId: string, startDate: string) => void;
  onInspectRoomBlock: (block: RoomBlock) => void;
  onToggleHousekeeping: (
    roomId: string,
    nextStatus: HousekeepingStatus,
    note?: string
  ) => Promise<void>;
  onNotifyError: (message: string) => void;
}

type GanttScale = 'week' | 'fortnight' | 'month';
type PrenoColorMode = 'status' | 'groups' | 'payments' | 'guests';
type GridRowDensity = 'standard' | 'compact';
type PendingScrollAction =
  | { kind: 'date'; dateISO: string; offsetCols: number; behavior: ScrollBehavior }
  | { kind: 'delta'; deltaPx: number }
  | null;

interface DragCreateState {
  roomId: string;
  anchorDate: string;
  currentDate: string;
}

interface DragMoveState {
  booking: Booking;
  sourceRoomId: string;
  nights: number;
}

interface PendingMoveConfirm {
  booking: Booking;
  nextInput: BookingInput;
  fromRoomsLabel: string;
  toRoomsLabel: string;
  fromDatesLabel: string;
  toDatesLabel: string;
  summaryLabel: string;
}

interface HoverPopoverState {
  booking: Booking;
  left: number;
  top: number;
  placeAbove: boolean;
}

const GROUP_PALETTE_CLASSES = [
  'bar-group-0',
  'bar-group-1',
  'bar-group-2',
  'bar-group-3',
] as const;

function BroomIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m19 3-8 8" />
      <path d="M9.5 11.5 5 16c-1.1 1.1-1 3 .2 4.1 1.1 1.1 3 1.2 4.1.1l4.5-4.5-4.3-4.2Z" />
      <path d="m6.5 17.5 2-2" />
      <path d="m10 19 2-2" />
    </svg>
  );
}

export function RoomTimelineView({
  rooms,
  bookings,
  roomBlocks,
  specialHolidayDates,
  isDesktop,
  displayMode: controlledDisplayMode,
  onDisplayModeChange,
  calendarSheetOpen,
  onCalendarSheetOpenChange,
  onCreateBookingAt,
  onInspectBooking,
  onMoveBooking,
  onCreateRoomBlockAt,
  onInspectRoomBlock,
  onToggleHousekeeping,
  onNotifyError,
}: RoomTimelineViewProps) {
  const todayISO = getTodayISO();
  const isTabletOrDesktop = useMediaQuery('(min-width: 768px)');
  const [localDisplayMode, setLocalDisplayMode] = useState<GridDisplayMode>('grid');
  const rawDisplayMode = controlledDisplayMode ?? localDisplayMode;
  const displayMode: GridDisplayMode =
    rawDisplayMode === 'floorplan' && !isTabletOrDesktop
      ? 'grid'
      : rawDisplayMode;

  const [scale, setScale] = useState<GanttScale>('fortnight');
  const [colorMode, setColorMode] = useState<PrenoColorMode>('status');
  const [rowDensity, setRowDensity] = useState<GridRowDensity>('standard');
  const [collapsedZones, setCollapsedZones] = useState<Record<string, boolean>>({});
  const [anchorDate, setAnchorDate] = useState<string>(todayISO);
  const [windowStart, setWindowStart] = useState<string>(() =>
    addDaysISO(todayISO, -TIMELINE_INITIAL_PAST_DAYS)
  );
  const [windowDays, setWindowDays] = useState<number>(TIMELINE_INITIAL_TOTAL_DAYS);
  const [visibleMonthKey, setVisibleMonthKey] = useState<string>(() =>
    todayISO.slice(0, 7)
  );
  const [isTodayInView, setIsTodayInView] = useState<boolean>(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const [hoveredBookingId, setHoveredBookingId] = useState<string | null>(null);
  const [popover, setPopover] = useState<HoverPopoverState | null>(null);
  const [activeRoomModalId, setActiveRoomModalId] = useState<string | null>(null);
  const [roomNoteDraft, setRoomNoteDraft] = useState('');

  const [dragCreate, setDragCreate] = useState<DragCreateState | null>(null);
  const [dragMove, setDragMove] = useState<DragMoveState | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    roomId: string;
    dateISO: string;
  } | null>(null);
  const [pendingMove, setPendingMove] = useState<PendingMoveConfirm | null>(null);
  const [movingBusy, setMovingBusy] = useState(false);

  const colWidthPx = isTabletOrDesktop
    ? scale === 'month'
      ? 64
      : scale === 'fortnight'
        ? 108
        : 156
    : 66;
  const roomColWidthPx = isTabletOrDesktop ? 164 : 70;

  const suppressNextClickRef = useRef(false);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const prevColWidthRef = useRef(colWidthPx);
  const visibleLeftDateRef = useRef(todayISO);
  const ganttStartRef = useRef(windowStart);
  const ganttDaysRef = useRef(windowDays);
  const colWidthRef = useRef(colWidthPx);
  const roomColWidthRef = useRef(roomColWidthPx);
  const pendingScrollActionRef = useRef<PendingScrollAction>({
    kind: 'date',
    dateISO: todayISO,
    offsetCols: 0,
    behavior: 'auto',
  });

  useLayoutEffect(() => {
    colWidthRef.current = colWidthPx;
    roomColWidthRef.current = roomColWidthPx;
    ganttStartRef.current = windowStart;
    ganttDaysRef.current = windowDays;
  }, [colWidthPx, roomColWidthPx, windowStart, windowDays]);

  const syncVisibleMetrics = useCallback(
    (el: HTMLDivElement) => {
      const cw = colWidthRef.current;
      const rw = roomColWidthRef.current;
      const start = ganttStartRef.current;
      const total = ganttDaysRef.current;
      const firstCol = Math.max(
        0,
        Math.min(total - 1, Math.floor((el.scrollLeft + 4) / cw))
      );
      const visibleCols = Math.max(1, Math.floor((el.clientWidth - rw) / cw));
      const leftDate = addDaysISO(start, firstCol);
      visibleLeftDateRef.current = leftDate;

      const nextMonthKey = leftDate.slice(0, 7);
      setVisibleMonthKey((prev) => (prev === nextMonthKey ? prev : nextMonthKey));

      const todayCol = getNightsCount(start, todayISO);
      const inView = todayCol >= firstCol && todayCol < firstCol + visibleCols;
      setIsTodayInView((prev) => (prev === inView ? prev : inView));

      return { firstCol, visibleCols, start, total };
    },
    [todayISO]
  );

  const evaluateTimelineBuffer = useCallback(
    (el: HTMLDivElement, allowLeftMutation: boolean) => {
      const { firstCol, visibleCols, start, total } = syncVisibleMetrics(el);
      const adj = computeTimelineWindowAdjustment(
        start,
        total,
        firstCol,
        visibleCols,
        { allowLeftMutation }
      );
      if (!adj) return;

      if (adj.deltaLeftCols !== 0) {
        const prevDelta =
          pendingScrollActionRef.current?.kind === 'delta'
            ? pendingScrollActionRef.current.deltaPx
            : 0;
        pendingScrollActionRef.current = {
          kind: 'delta',
          deltaPx: prevDelta + adj.deltaLeftCols * colWidthRef.current,
        };
      }
      ganttStartRef.current = adj.nextStart;
      ganttDaysRef.current = adj.nextTotalDays;
      setWindowStart(adj.nextStart);
      setWindowDays(adj.nextTotalDays);
    },
    [syncVisibleMetrics]
  );

  const jumpToTimelineDate = useCallback(
    (targetISO: string, smooth = true) => {
      setAnchorDate(targetISO);
      const offsetCols = 0;
      const el = timelineScrollRef.current;

      if (displayMode === 'grid' && el) {
        const start = ganttStartRef.current;
        const total = ganttDaysRef.current;
        const targetCol = getNightsCount(start, targetISO) + offsetCols;
        const visibleCols = Math.max(
          1,
          Math.floor(
            (el.clientWidth - roomColWidthRef.current) / colWidthRef.current
          )
        );
        if (targetCol >= 2 && targetCol + visibleCols <= total - 4) {
          el.scrollTo({
            left: targetCol * colWidthRef.current,
            behavior: smooth ? 'smooth' : 'auto',
          });
          return;
        }
      }

      const nextStart = addDaysISO(targetISO, -TIMELINE_INITIAL_PAST_DAYS);
      ganttStartRef.current = nextStart;
      ganttDaysRef.current = TIMELINE_INITIAL_TOTAL_DAYS;
      pendingScrollActionRef.current = {
        kind: 'date',
        dateISO: targetISO,
        offsetCols,
        behavior: 'auto',
      };
      setWindowStart(nextStart);
      setWindowDays(TIMELINE_INITIAL_TOTAL_DAYS);
      setVisibleMonthKey(targetISO.slice(0, 7));
      visibleLeftDateRef.current = targetISO;
    },
    [displayMode]
  );

  const setDisplayMode = (mode: GridDisplayMode, targetDateISO?: string) => {
    const safeMode = mode === 'floorplan' && !isTabletOrDesktop ? 'grid' : mode;
    if (safeMode === 'grid' && displayMode !== 'grid') {
      const focusDate = targetDateISO ?? anchorDate;
      const offsetCols = 0;
      const start = ganttStartRef.current;
      const total = ganttDaysRef.current;
      const col = getNightsCount(start, focusDate) + offsetCols;
      if (col < 2 || col > total - 12) {
        const nextStart = addDaysISO(focusDate, -TIMELINE_INITIAL_PAST_DAYS);
        ganttStartRef.current = nextStart;
        ganttDaysRef.current = TIMELINE_INITIAL_TOTAL_DAYS;
        setWindowStart(nextStart);
        setWindowDays(TIMELINE_INITIAL_TOTAL_DAYS);
      }
      pendingScrollActionRef.current = {
        kind: 'date',
        dateISO: focusDate,
        offsetCols,
        behavior: 'auto',
      };
      setVisibleMonthKey(focusDate.slice(0, 7));
      visibleLeftDateRef.current = focusDate;
    }
    setLocalDisplayMode(safeMode);
    onDisplayModeChange?.(safeMode);
  };

  const activeRooms = useMemo(() => rooms.filter((r) => r.isActive), [rooms]);
  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);
  const activeBookings = useMemo(
    () => bookings.filter((b) => b.status !== 'cancelled'),
    [bookings]
  );

  /* Identify returning guests (>= 2 non-cancelled stays by phone digits) */
  const returningPhoneSet = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of activeBookings) {
      const digits = b.guestPhone.replace(/\D/g, '');
      if (digits.length >= 8) {
        counts.set(digits, (counts.get(digits) || 0) + 1);
      }
    }
    const set = new Set<string>();
    counts.forEach((c, digits) => {
      if (c >= 2) set.add(digits);
    });
    return set;
  }, [activeBookings]);

  /* Assign deterministic color bucket to multi-room group bookings */
  const groupColorMap = useMemo(() => {
    const map = new Map<string, string>();
    let idx = 0;
    for (const b of activeBookings) {
      if (b.roomIds.length > 1) {
        map.set(
          b.id,
          GROUP_PALETTE_CLASSES[idx % GROUP_PALETTE_CLASSES.length]
        );
        idx += 1;
      }
    }
    return map;
  }, [activeBookings]);

  /* Instant guest search dropdown matches */
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return activeBookings
      .filter((b) => {
        const roomCodes = b.roomIds
          .map((rid) => roomMap.get(rid)?.code.toLowerCase() || '')
          .join(' ');
        return (
          b.guestName.toLowerCase().includes(q) ||
          b.guestPhone.toLowerCase().includes(q) ||
          roomCodes.includes(q) ||
          (b.transferLastFour || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 6);
  }, [searchQuery, activeBookings, roomMap]);

  const scrollTimelineByDays = (deltaDays: number) => {
    if (displayMode !== 'grid') {
      setAnchorDate((d) => addDaysISO(d, deltaDays));
      return;
    }
    const el = timelineScrollRef.current;
    if (!el) {
      jumpToTimelineDate(addDaysISO(anchorDate, deltaDays), true);
      return;
    }
    const cw = colWidthRef.current;
    const rw = roomColWidthRef.current;
    const firstCol = Math.floor((el.scrollLeft + 4) / cw);
    const visibleCols = Math.max(1, Math.floor((el.clientWidth - rw) / cw));
    const targetCol = firstCol + deltaDays;
    if (targetCol >= 2 && targetCol + visibleCols <= ganttDaysRef.current - 4) {
      el.scrollTo({ left: targetCol * cw, behavior: 'smooth' });
    } else {
      const baseDate = addDaysISO(ganttStartRef.current, firstCol);
      jumpToTimelineDate(addDaysISO(baseDate, deltaDays), false);
    }
  };

  const shiftSingleDay = (direction: -1 | 1) => {
    scrollTimelineByDays(direction);
  };

  const shiftWindow = (direction: -1 | 1) => {
    if (displayMode === 'floorplan') {
      setAnchorDate((d) => addDaysISO(d, direction * 7));
      return;
    }
    const stepDays = scale === 'week' ? 7 : scale === 'fortnight' ? 14 : 30;
    scrollTimelineByDays(direction * stepDays);
  };

  const ganttStartDate = windowStart;
  const ganttDates = useMemo(
    () => generateDateRange(windowStart, windowDays),
    [windowStart, windowDays]
  );
  const ganttEndExclusive = addDaysISO(ganttStartDate, ganttDates.length);

  /* Defer left-edge prepends & far-end trimming until scroll settles (scrollend + fallback) */
  useEffect(() => {
    if (displayMode !== 'grid') return undefined;
    const el = timelineScrollRef.current;
    if (!el) return undefined;

    let fallbackTimer: number | null = null;
    const handleScrollEnd = () => {
      evaluateTimelineBuffer(el, true);
    };

    const supportsScrollEnd = 'onscrollend' in window;
    const handleScrollFallback = () => {
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
      }
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = null;
        handleScrollEnd();
      }, 120);
    };

    if (supportsScrollEnd) {
      el.addEventListener('scrollend', handleScrollEnd, { passive: true });
    } else {
      el.addEventListener('scroll', handleScrollFallback, { passive: true });
    }

    return () => {
      if (supportsScrollEnd) {
        el.removeEventListener('scrollend', handleScrollEnd);
      } else {
        el.removeEventListener('scroll', handleScrollFallback);
      }
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
      }
    };
  }, [displayMode, evaluateTimelineBuffer]);

  /* Synchronously position/compensate scrollLeft before paint so infinite extension is 0px jank */
  useLayoutEffect(() => {
    if (displayMode !== 'grid') return;
    const el = timelineScrollRef.current;
    if (!el) return;

    if (prevColWidthRef.current !== colWidthPx) {
      const keepDate = visibleLeftDateRef.current || anchorDate;
      const col = Math.max(0, getNightsCount(windowStart, keepDate));
      prevColWidthRef.current = colWidthPx;
      el.scrollLeft = col * colWidthPx;
      syncVisibleMetrics(el);
      return;
    }

    const action = pendingScrollActionRef.current;
    if (!action) return;
    pendingScrollActionRef.current = null;

    if (action.kind === 'delta') {
      el.scrollLeft = Math.max(0, el.scrollLeft + action.deltaPx);
      syncVisibleMetrics(el);
      return;
    }

    const targetCol = Math.max(
      0,
      getNightsCount(windowStart, action.dateISO) + action.offsetCols
    );
    const targetPx = targetCol * colWidthPx;
    if (action.behavior === 'smooth') {
      el.scrollTo({ left: targetPx, behavior: 'smooth' });
    } else {
      el.scrollLeft = targetPx;
      syncVisibleMetrics(el);
    }
  }, [
    displayMode,
    windowStart,
    windowDays,
    colWidthPx,
    anchorDate,
    syncVisibleMetrics,
  ]);

  /* Finalize horizontal multi-day drag-to-book (single clicks fall through to cell onClick) */
  useEffect(() => {
    if (!dragCreate) {
      return undefined;
    }
    const handleWindowMouseUp = () => {
      if (dragCreate.anchorDate === dragCreate.currentDate) {
        setDragCreate(null);
        return;
      }

      const start =
        dragCreate.anchorDate <= dragCreate.currentDate
          ? dragCreate.anchorDate
          : dragCreate.currentDate;
      const endInclusive =
        dragCreate.anchorDate <= dragCreate.currentDate
          ? dragCreate.currentDate
          : dragCreate.anchorDate;
      const checkOutDate = addDaysISO(endInclusive, 1);
      const roomId = dragCreate.roomId;

      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 120);

      setDragCreate(null);
      /* Defer past mouseup/click so native <dialog closedby="any"> does not light-dismiss */
      window.setTimeout(() => {
        onCreateBookingAt({
          roomIds: [roomId],
          checkInDate: start,
          checkOutDate,
        });
      }, 0);
    };

    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => window.removeEventListener('mouseup', handleWindowMouseUp);
  }, [dragCreate, onCreateBookingAt]);

  const groupedRooms = useMemo(() => {
    const groups: Array<{ zone: BuildingZone; items: Room[] }> = [];
    const xinyueRooms = activeRooms.filter((r) => r.building === 'xinyue');
    const youdeRooms = activeRooms.filter((r) => r.building === 'youde');
    if (xinyueRooms.length > 0) {
      groups.push({ zone: 'xinyue', items: xinyueRooms });
    }
    if (youdeRooms.length > 0) {
      groups.push({ zone: 'youde', items: youdeRooms });
    }
    return groups;
  }, [activeRooms]);

  /* Available rooms count per column */
  const ganttUnavailableByDate = useMemo(() => {
    const counts = new Map<string, number>();
    for (const dateISO of ganttDates) {
      const unavailableIds = new Set<string>();
      for (const b of activeBookings) {
        if (b.checkInDate <= dateISO && b.checkOutDate > dateISO) {
          b.roomIds.forEach((rid) => unavailableIds.add(rid));
        }
      }
      for (const blk of roomBlocks) {
        if (blk.startDate <= dateISO && blk.endDate > dateISO) {
          unavailableIds.add(blk.roomId);
        }
      }
      counts.set(dateISO, unavailableIds.size);
    }
    return counts;
  }, [ganttDates, activeBookings, roomBlocks]);

  /* Include bookings occupying at least one stay night inside the current rolling window */
  const ganttBookingsByRoom = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of activeBookings) {
      if (b.checkOutDate <= ganttStartDate || b.checkInDate >= ganttEndExclusive) {
        continue;
      }
      for (const rid of b.roomIds) {
        const list = map.get(rid) || [];
        list.push(b);
        map.set(rid, list);
      }
    }
    return map;
  }, [activeBookings, ganttStartDate, ganttEndExclusive]);

  const ganttBlocksByRoom = useMemo(() => {
    const map = new Map<string, RoomBlock[]>();
    for (const blk of roomBlocks) {
      if (blk.endDate <= ganttStartDate || blk.startDate >= ganttEndExclusive) {
        continue;
      }
      const list = map.get(blk.roomId) || [];
      list.push(blk);
      map.set(blk.roomId, list);
    }
    return map;
  }, [roomBlocks, ganttStartDate, ganttEndExclusive]);

  /* Floorplan day snapshot data */
  const floorplanData = useMemo(() => {
    const stayMap = new Map<string, Booking>();
    const departMap = new Map<string, Booking>();
    const blockMap = new Map<string, RoomBlock>();

    for (const b of activeBookings) {
      if (b.checkInDate <= anchorDate && b.checkOutDate > anchorDate) {
        b.roomIds.forEach((rid) => stayMap.set(rid, b));
      }
      if (b.checkOutDate === anchorDate) {
        b.roomIds.forEach((rid) => departMap.set(rid, b));
      }
    }
    for (const blk of roomBlocks) {
      if (blk.startDate <= anchorDate && blk.endDate > anchorDate) {
        blockMap.set(blk.roomId, blk);
      }
    }
    return { stayMap, departMap, blockMap };
  }, [activeBookings, roomBlocks, anchorDate]);

  /* Drag-to-move drop feasibility */
  const dropPreview = useMemo(() => {
    if (!dragMove || !dropTarget) {
      return null;
    }
    const { booking, sourceRoomId, nights } = dragMove;
    const nextCheckIn = dropTarget.dateISO;
    const nextCheckOut = addDaysISO(nextCheckIn, Math.max(1, nights));

    let nextRoomIds = [...booking.roomIds];
    if (dropTarget.roomId !== sourceRoomId) {
      if (booking.roomIds.length === 1) {
        nextRoomIds = [dropTarget.roomId];
      } else if (!booking.roomIds.includes(dropTarget.roomId)) {
        nextRoomIds = booking.roomIds.map((rid) =>
          rid === sourceRoomId ? dropTarget.roomId : rid
        );
      }
    }

    const candidate = {
      roomIds: nextRoomIds,
      checkInDate: nextCheckIn,
      checkOutDate: nextCheckOut,
      status: booking.status,
    };

    const bookingConflict = findBookingConflict(candidate, bookings, booking.id);
    const blockConflict = findRoomBlockConflictForBooking(candidate, roomBlocks);

    return {
      roomId: dropTarget.roomId,
      startDate: nextCheckIn,
      endDate: nextCheckOut,
      nextRoomIds,
      bookingConflict,
      blockConflict,
      hasConflict: Boolean(bookingConflict || blockConflict),
    };
  }, [dragMove, dropTarget, bookings, roomBlocks]);

  /* On drop: validate conflicts, then open senior-friendly confirmation dialog */
  const handleDropBooking = () => {
    if (!dragMove || !dropPreview) {
      setDragMove(null);
      setDropTarget(null);
      return;
    }

    const { booking } = dragMove;
    const {
      nextRoomIds,
      startDate: nextCheckIn,
      endDate: nextCheckOut,
      bookingConflict,
      blockConflict,
    } = dropPreview;

    setDragMove(null);
    setDropTarget(null);

    const sameDates =
      nextCheckIn === booking.checkInDate &&
      nextCheckOut === booking.checkOutDate;
    const sameRooms =
      nextRoomIds.length === booking.roomIds.length &&
      nextRoomIds.every((id, idx) => id === booking.roomIds[idx]);

    if (sameDates && sameRooms) {
      return;
    }

    if (bookingConflict) {
      const code =
        roomMap.get(bookingConflict.roomId)?.code || bookingConflict.roomId;
      onNotifyError(
        `無法移動：「${code}」於 ${bookingConflict.overlappingDates[0]} 已有「${bookingConflict.conflictingBooking.guestName}」訂房`
      );
      return;
    }
    if (blockConflict) {
      const code =
        roomMap.get(blockConflict.roomId)?.code || blockConflict.roomId;
      onNotifyError(
        `無法移動：「${code}」於 ${blockConflict.overlappingDates[0]} 已被鎖房（${blockConflict.conflictingBlock.reason}）`
      );
      return;
    }

    const nextAllocations = syncRoomAllocations(
      nextRoomIds,
      rooms,
      nextCheckIn,
      nextCheckOut,
      booking.roomAllocations,
      specialHolidayDates
    );
    const oldSum = booking.roomAllocations.reduce(
      (s, a) => s + a.adjustedPrice,
      0
    );
    const hadManualTotal = oldSum > 0 && booking.totalAmount !== oldSum;
    const nextAdjustedSum = nextAllocations.reduce(
      (s, a) => s + a.adjustedPrice,
      0
    );
    const nextTotal = hadManualTotal ? booking.totalAmount : nextAdjustedSum;

    const nextInput: BookingInput = {
      roomIds: nextRoomIds,
      roomAllocations: nextAllocations,
      guestName: booking.guestName,
      guestPhone: booking.guestPhone,
      checkInDate: nextCheckIn,
      checkOutDate: nextCheckOut,
      adults: booking.adults,
      children: booking.children,
      totalAmount: nextTotal,
      depositPaid:
        booking.paymentStatus === 'paid_in_full'
          ? nextTotal
          : Math.min(booking.depositPaid, nextTotal),
      depositDueDate: booking.depositDueDate,
      transferLastFour: booking.transferLastFour || '',
      paymentStatus: booking.paymentStatus,
      status: booking.status,
      bookingSource: booking.bookingSource,
      balancePaymentMethod: booking.balancePaymentMethod,
      paymentRecords: booking.paymentRecords,
      roomLocked: booking.roomLocked,
      notes: booking.notes,
    };

    const fromRoomsLabel = booking.roomIds
      .map((rid) => roomMap.get(rid)?.code || rid)
      .join(' + ');
    const toRoomsLabel = nextRoomIds
      .map((rid) => roomMap.get(rid)?.code || rid)
      .join(' + ');
    const fromDatesLabel = `${formatShortDateZh(
      booking.checkInDate,
      WEEKDAY_ZH
    )} ～ ${formatShortDateZh(booking.checkOutDate, WEEKDAY_ZH)}`;
    const toDatesLabel = `${formatShortDateZh(
      nextCheckIn,
      WEEKDAY_ZH
    )} ～ ${formatShortDateZh(nextCheckOut, WEEKDAY_ZH)}`;

    setPendingMove({
      booking,
      nextInput,
      fromRoomsLabel,
      toRoomsLabel,
      fromDatesLabel,
      toDatesLabel,
      summaryLabel: `已將「${booking.guestName}」移至 ${toRoomsLabel}（${formatShortDateZh(
        nextCheckIn,
        WEEKDAY_ZH
      )}）`,
    });
  };

  const confirmPendingMove = async () => {
    if (!pendingMove) return;
    try {
      setMovingBusy(true);
      await onMoveBooking(
        pendingMove.booking,
        pendingMove.nextInput,
        pendingMove.summaryLabel
      );
      setPendingMove(null);
    } finally {
      setMovingBusy(false);
    }
  };

  /* Resolve authentic Preno Native Grid Default Theme color class based on active colorMode */
  const resolveBarColorClass = (booking: Booking): string => {
    const depState = getDepositTrackingState(booking, todayISO);
    const isReturning = returningPhoneSet.has(
      booking.guestPhone.replace(/\D/g, '')
    );

    if (colorMode === 'payments') {
      if (depState === 'paid_in_full') return 'bar-pay-paid';
      if (depState === 'deposit_paid') return 'bar-pay-partial';
      if (depState === 'deposit_overdue') return 'bar-pay-overdue';
      return 'bar-pay-unpaid';
    }
    if (colorMode === 'groups') {
      return groupColorMap.get(booking.id) || 'bar-preno-muted';
    }
    if (colorMode === 'guests') {
      return isReturning ? 'bar-guest-returning' : 'bar-preno-muted';
    }
    /* Default: Authentic Preno Status Palette (Checked out=Grey, In-house=Blue, Arriving=Light Green, Future=Ice Blue + Blue Border, Unconfirmed/Overdue=White + Dashed Red Border) */
    if (booking.status === 'checked_out') return 'bar-preno-out';
    if (depState === 'deposit_overdue') return 'bar-preno-unconfirmed';
    if (booking.status === 'checked_in') return 'bar-preno-inhouse';
    if (booking.checkInDate === todayISO) return 'bar-preno-arriving';
    return 'bar-preno-future';
  };

  const openPopoverForBar = (
    booking: Booking,
    targetEl: HTMLButtonElement
  ) => {
    if (!isDesktop || dragMove || dragCreate) return;
    const rect = targetEl.getBoundingClientRect();
    const popoverWidth = 286;
    const idealLeft = rect.left + rect.width / 2 - popoverWidth / 2;
    const clampedLeft = Math.max(
      12,
      Math.min(window.innerWidth - popoverWidth - 12, idealLeft)
    );
    const placeAbove = rect.bottom + 186 > window.innerHeight;
    const top = placeAbove ? rect.top - 10 : rect.bottom + 10;
    setPopover({ booking, left: clampedLeft, top, placeAbove });
  };

  const totalCols = ganttDates.length;
  const scaleOptions: Array<{ id: GanttScale; label: string }> = [
    { id: 'week', label: '7天' },
    { id: 'fortnight', label: '14天' },
    { id: 'month', label: '30天' },
  ];

  /* Authentic Native Preno Full-Cell Flat Alignment: 1 column = 1 occupied night, 0px corners */
  const computeFullNightBarStyle = (startDateISO: string, endDateISO: string) => {
    const geom = computeGanttBarGeometry(
      ganttStartDate,
      totalCols,
      startDateISO,
      endDateISO,
      colWidthPx
    );
    return {
      left: `${geom.leftPx}px`,
      width: `${geom.widthPx}px`,
    };
  };

  const [visibleYearStr, visibleMonthStr] = visibleMonthKey.split('-');
  const visibleYear = Number(visibleYearStr) || parseDateISO(anchorDate).getFullYear();
  const visibleMonthNum =
    Number(visibleMonthStr) || parseDateISO(anchorDate).getMonth() + 1;

  const periodTitle =
    displayMode === 'floorplan'
      ? formatShortDateZh(anchorDate, WEEKDAY_ZH)
      : displayMode === 'calendar'
        ? '查空房'
        : `${visibleYear} 年 ${visibleMonthNum} 月`;

  const mobileMonthCompactLabel = `${visibleYear}/${String(visibleMonthNum).padStart(2, '0')}`;

  return (
    <section
      className={`preno-page preno-grid-page ${
        dragCreate ? 'is-drag-selecting' : ''
      }`}
      aria-label="房況時間軸"
    >
      {/* Clean Top Utility Bar (Single compact 44px row on Mobile; Pixel-locked 60px on Desktop) */}
      <div className="preno-grid-toolbar">
        <div className="preno-toolbar-left">
          {displayMode === 'grid' && !isTabletOrDesktop ? (
            <>
              <label
                className="preno-mobile-month-picker tabular-nums"
                aria-label="選擇跳轉日期"
              >
                <span id="mobile-grid-month-label">
                  {mobileMonthCompactLabel}
                </span>
                <ChevronDown size={13} color="var(--ink-muted)" />
                <input
                  id="input-mobile-grid-date"
                  type="date"
                  className="preno-mobile-month-input"
                  value={anchorDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      jumpToTimelineDate(e.target.value, false);
                    }
                  }}
                />
              </label>

              <button
                id="btn-grid-today"
                type="button"
                className={`preno-mobile-today-btn ${
                  !isTodayInView ? 'is-away' : ''
                }`}
                onClick={() => jumpToTimelineDate(todayISO, true)}
              >
                今天
              </button>
            </>
          ) : (
            <>
              {displayMode !== 'calendar' && (
                <div className="preno-date-pill-group">
                  <button
                    id="btn-grid-prev-window"
                    type="button"
                    className="preno-step-btn"
                    aria-label="上一區間"
                    title="往前切換整個區間"
                    onClick={() => shiftWindow(-1)}
                  >
                    <ChevronsLeft size={16} />
                  </button>
                  <button
                    id="btn-grid-prev"
                    type="button"
                    className="preno-step-btn"
                    aria-label="前一天"
                    title="往前一天"
                    onClick={() => shiftSingleDay(-1)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    id="btn-grid-today"
                    type="button"
                    className={`preno-step-today ${
                      displayMode === 'grid' && !isTodayInView ? 'is-away' : ''
                    }`}
                    onClick={() => jumpToTimelineDate(todayISO, true)}
                  >
                    今天
                  </button>
                  <button
                    id="btn-grid-next"
                    type="button"
                    className="preno-step-btn"
                    aria-label="後一天"
                    title="往後一天"
                    onClick={() => shiftSingleDay(1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                  <button
                    id="btn-grid-next-window"
                    type="button"
                    className="preno-step-btn"
                    aria-label="下一區間"
                    title="往後切換整個區間"
                    onClick={() => shiftWindow(1)}
                  >
                    <ChevronsRight size={16} />
                  </button>
                </div>
              )}

              <span className="preno-period-label tabular-nums">
                {periodTitle}
              </span>

              {displayMode !== 'calendar' && (
                <div className="desktop-only-flex" style={{ width: 138 }}>
                  <SmartDateInput
                    id="input-grid-jump-date"
                    ariaLabel="跳轉日期"
                    value={anchorDate}
                    className="smart-date-compact"
                    onChange={(dateISO) => jumpToTimelineDate(dateISO, false)}
                  />
                </div>
              )}
            </>
          )}
        </div>

        <div className="preno-toolbar-right">
          {displayMode === 'grid' && isTabletOrDesktop && (
            <div className="preno-grid-search">
              <Search size={14} className="preno-search-icon" />
              <input
                id="input-grid-search"
                name="gridGuestSearch"
                type="search"
                autoComplete="off"
                aria-label="搜尋旅客或電話"
                className="input preno-search-input preno-search-sm"
                placeholder="搜尋旅客或電話…"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => window.setTimeout(() => setSearchFocused(false), 160)}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="preno-search-clear"
                  aria-label="清除搜尋"
                  onClick={() => setSearchQuery('')}
                >
                  <X size={13} />
                </button>
              )}
              {searchFocused && searchQuery.trim() && (
                <div className="preno-search-dropdown">
                  {searchMatches.length === 0 ? (
                    <div className="preno-search-empty">查無符合訂房</div>
                  ) : (
                    searchMatches.map((b) => {
                      const codes = b.roomIds
                        .map((rid) => roomMap.get(rid)?.code || rid)
                        .join('+');
                      return (
                        <button
                          key={b.id}
                          type="button"
                          className="preno-search-hit"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            jumpToTimelineDate(b.checkInDate, true);
                            setSearchQuery('');
                            setSearchFocused(false);
                            onInspectBooking(b);
                          }}
                        >
                          <div>
                            <strong>{b.guestName}</strong>
                            <div className="preno-search-hit-sub tabular-nums">
                              {codes}・{formatShortDateZh(b.checkInDate, WEEKDAY_ZH)}
                            </div>
                          </div>
                          <span className="preno-search-hit-phone tabular-nums">
                            {b.guestPhone}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}

          {/* Desktop Column-Density Zoom Switcher (7天|14天|30天) */}
          {displayMode === 'grid' && isTabletOrDesktop && (
            <div className="preno-range-group" role="tablist" aria-label="欄寬密度">
              {scaleOptions.map((opt) => (
                <button
                  key={opt.id}
                  id={`btn-scale-${opt.id}`}
                  type="button"
                  role="tab"
                  aria-selected={scale === opt.id}
                  className={`preno-range-btn ${scale === opt.id ? 'active' : ''}`}
                  onClick={() => setScale(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* Desktop Row-Height Density Toggle (Standard / Compact) */}
          {displayMode === 'grid' && isTabletOrDesktop && (
            <div className="preno-range-group" role="group" aria-label="格線行高密度">
              <button
                id="btn-density-standard"
                type="button"
                className={`preno-range-btn ${rowDensity === 'standard' ? 'active' : ''}`}
                onClick={() => setRowDensity('standard')}
              >
                標準
              </button>
              <button
                id="btn-density-compact"
                type="button"
                className={`preno-range-btn ${rowDensity === 'compact' ? 'active' : ''}`}
                onClick={() => setRowDensity('compact')}
              >
                精簡
              </button>
            </div>
          )}

          {/* Mode Switcher: Mobile (時間軸 | 查空房) / Desktop (時間軸 | 查空房 | 3D 園區) */}
          <div className="preno-range-group" role="tablist" aria-label="檢視方式">
            <button
              id="btn-mode-grid"
              type="button"
              role="tab"
              aria-selected={displayMode === 'grid'}
              className={`preno-range-btn ${displayMode === 'grid' ? 'active' : ''}`}
              onClick={() => setDisplayMode('grid')}
            >
              時間軸
            </button>
            <button
              id="btn-mode-calendar"
              type="button"
              role="tab"
              aria-selected={displayMode === 'calendar'}
              className={`preno-range-btn ${displayMode === 'calendar' ? 'active' : ''}`}
              onClick={() => setDisplayMode('calendar')}
            >
              <CalendarDays size={13} style={{ verticalAlign: '-2px', marginRight: 3 }} />
              查空房
            </button>
            {isTabletOrDesktop && (
              <button
                id="btn-toggle-floorplan"
                type="button"
                role="tab"
                aria-selected={displayMode === 'floorplan'}
                className={`preno-range-btn ${displayMode === 'floorplan' ? 'active' : ''}`}
                onClick={() => setDisplayMode('floorplan')}
              >
                <LayoutGrid size={13} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                3D 園區
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ==================== 3-IN-1 查空房 AVAILABILITY VIEW ==================== */}
      {displayMode === 'calendar' ? (
        <AvailabilityCalendarView
          rooms={activeRooms}
          bookings={bookings}
          roomBlocks={roomBlocks}
          specialHolidayDates={specialHolidayDates}
          todayISO={todayISO}
          anchorDate={anchorDate}
          isDesktop={isTabletOrDesktop}
          mobileSheetOpen={calendarSheetOpen}
          onMobileSheetOpenChange={onCalendarSheetOpenChange}
          onSelectDateChange={setAnchorDate}
          onJumpToFloorplan={
            isTabletOrDesktop
              ? (dateISO) => {
                  setAnchorDate(dateISO);
                  setDisplayMode('floorplan');
                }
              : undefined
          }
          onJumpToGrid={(dateISO) => {
            setAnchorDate(dateISO);
            setDisplayMode('grid', dateISO);
          }}
          onBookRoomOnDate={(room, checkInDate, checkOutDate) =>
            onCreateBookingAt({
              roomIds: [room.id],
              checkInDate,
              checkOutDate,
            })
          }
          onInspectBooking={onInspectBooking}
          onInspectRoomBlock={onInspectRoomBlock}
        />
      ) : displayMode === 'floorplan' ? (() => {
        const renderFlatRoomTile = (room: Room) => {
          const staying = floorplanData.stayMap.get(room.id);
          const departing = floorplanData.departMap.get(room.id);
          const activeBlock = floorplanData.blockMap.get(room.id);
          const isDirty = room.housekeepingStatus === 'dirty';

          const broomBtn = (
            <button
              type="button"
              className={`preno-broom-btn preno-fp-broom ${
                isDirty ? 'is-dirty' : 'is-clean'
              }`}
              title={`${HOUSEKEEPING_LABELS[room.housekeepingStatus]}（點擊切換）`}
              onClick={(e) => {
                e.stopPropagation();
                void onToggleHousekeeping(
                  room.id,
                  isDirty ? 'clean' : 'dirty'
                );
              }}
            >
              <BroomIcon size={13} />
            </button>
          );

          if (!staying && activeBlock) {
            return (
              <div
                className="preno-fp-tile is-blocked"
                role="button"
                tabIndex={0}
                onClick={() => onInspectRoomBlock(activeBlock)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onInspectRoomBlock(activeBlock);
                  }
                }}
              >
                <div className="preno-fp-top">
                  <strong className="preno-fp-code">{room.code}</strong>
                  {broomBtn}
                </div>
                <div className="preno-fp-mid">
                  <Lock size={12} style={{ flexShrink: 0 }} />
                  <span className="preno-fp-ellipsis">
                    {activeBlock.reason}
                  </span>
                </div>
                <div className="preno-fp-bot fp-hide-mobile tabular-nums">
                  <span>鎖房中</span>
                  <span>
                    至 {formatShortDateZh(activeBlock.endDate, WEEKDAY_ZH)}
                  </span>
                </div>
              </div>
            );
          }

          if (!staying) {
            return (
              <div
                className="preno-fp-tile is-vacant"
                role="button"
                tabIndex={0}
                onClick={() =>
                  onCreateBookingAt({
                    roomIds: [room.id],
                    checkInDate: anchorDate,
                    checkOutDate: addDaysISO(anchorDate, 1),
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onCreateBookingAt({
                      roomIds: [room.id],
                      checkInDate: anchorDate,
                      checkOutDate: addDaysISO(anchorDate, 1),
                    });
                  }
                }}
              >
                <div className="preno-fp-top">
                  <strong className="preno-fp-code">{room.code}</strong>
                  {broomBtn}
                </div>
                {departing ? (
                  <div
                    className="preno-fp-turnover"
                    title={`上午退房：${departing.guestName}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onInspectBooking(departing);
                    }}
                  >
                    退：{departing.guestName}
                  </div>
                ) : (
                  <div className="preno-fp-vacant-cta">
                    <span>空房</span>
                  </div>
                )}
                <div className="preno-fp-bot fp-hide-mobile tabular-nums">
                  <span>{room.standardCapacity}人房</span>
                  <span>${room.standardRate.toLocaleString()}</span>
                </div>
              </div>
            );
          }

          const displayStatus = getBookingDisplayStatus(staying, todayISO);
          const balance = getBalanceDue(staying);
          const barCls = resolveBarColorClass(staying);

          return (
            <div
              className={`preno-fp-tile is-occupied ${barCls}`}
              role="button"
              tabIndex={0}
              onClick={() => onInspectBooking(staying)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onInspectBooking(staying);
                }
              }}
            >
              <div className="preno-fp-top">
                <strong className="preno-fp-code">{room.code}</strong>
                {broomBtn}
              </div>
              {departing && departing.id !== staying.id && (
                <div
                  className="preno-fp-turnover fp-hide-mobile"
                  onClick={(e) => {
                    e.stopPropagation();
                    onInspectBooking(departing);
                  }}
                >
                  退：{departing.guestName} → 入：{staying.guestName}
                </div>
              )}
              <div className="preno-fp-guest">{staying.guestName}</div>
              <div className="preno-fp-bot fp-hide-mobile tabular-nums">
                <span>{displayStatus.label}</span>
                <strong>
                  {balance > 0 ? `尾款 $${balance.toLocaleString()}` : '已付清'}
                </strong>
              </div>
            </div>
          );
        };

        return (
          <div className="preno-floorplan-wrap">
            <div className="preno-fp-container is-campus3d">
              <div className="preno-fp-summary tabular-nums">
                <span>
                  {formatShortDateZh(anchorDate, WEEKDAY_ZH)} 住房狀況：已訂{' '}
                  <strong>{floorplanData.stayMap.size}</strong> / {activeRooms.length} 間
                </span>
                {floorplanData.blockMap.size > 0 && (
                  <span>
                    鎖房 <strong>{floorplanData.blockMap.size}</strong> 間
                  </span>
                )}
                <span>
                  空房{' '}
                  <strong style={{ color: 'var(--brand-teal-ink)' }}>
                    {Math.max(
                      0,
                      activeRooms.length -
                        floorplanData.stayMap.size -
                        floorplanData.blockMap.size
                    )}{' '}
                    間
                  </strong>
                </span>
              </div>

              <Suspense
                fallback={
                  <div className="preno-empty" style={{ minHeight: 360 }}>
                    <div className="preno-empty-title">載入 3D 園區模型中…</div>
                  </div>
                }
              >
                <Campus3DFloorplan
                  rooms={activeRooms}
                  stayMap={floorplanData.stayMap}
                  departMap={floorplanData.departMap}
                  blockMap={floorplanData.blockMap}
                  todayISO={todayISO}
                  resolveBarColorClass={resolveBarColorClass}
                  onSelectVacant={(room) =>
                    onCreateBookingAt({
                      roomIds: [room.id],
                      checkInDate: anchorDate,
                      checkOutDate: addDaysISO(anchorDate, 1),
                    })
                  }
                  onInspectBooking={onInspectBooking}
                  onInspectRoomBlock={onInspectRoomBlock}
                  onToggleHousekeeping={onToggleHousekeeping}
                  renderExtraRoom={renderFlatRoomTile}
                />
              </Suspense>

              <div className="preno-fp-legend">
                <span className="preno-legend-item">
                  <span className="preno-swatch is-vacant-swatch" />
                  空房
                </span>
                <span className="preno-legend-item">
                  <span className="preno-swatch bar-blue" />
                  已預訂
                </span>
                <span className="preno-legend-item">
                  <span className="preno-swatch bar-green" />
                  入住中
                </span>
                <span className="preno-legend-item">
                  <span className="preno-swatch bar-amber" />
                  待付訂
                </span>
                <span className="preno-legend-item">
                  <span className="preno-swatch bar-red" />
                  逾期未匯
                </span>
                <span className="preno-legend-item">
                  <span className="preno-swatch is-hatched" />
                  鎖房
                </span>
              </div>
            </div>
          </div>
        );
      })() : (
        /* ==================== AUTHENTIC PRENO FULL-WHITE GRID ==================== */
        <>
          <div
            className="preno-grid-frame"
            ref={timelineScrollRef}
            onScroll={(e) => {
              if (popover) setPopover(null);
              /* Update visible month / today indicator & extend right edge seamlessly without shifting scrollLeft */
              evaluateTimelineBuffer(e.currentTarget, false);
            }}
          >
            <div
              className={`preno-grid-table ${
                rowDensity === 'compact' ? 'is-compact' : ''
              }`}
              style={{
                gridTemplateColumns: `${roomColWidthPx}px repeat(${totalCols}, ${colWidthPx}px)`,
              }}
            >
              {/* Top-left corner (above OCCUPANCY row) */}
              <div className="preno-grid-corner">
                <span>房間</span>
                <span className="tabular-nums preno-grid-corner-count">
                  {activeRooms.length}間
                </span>
              </div>

              {/* Date Columns Header (Authentic Native Preno Flat White Headers + Weekend Tint) */}
              {ganttDates.map((dateISO) => {
                const parsed = parseDateISO(dateISO);
                const isSpecial = specialHolidayDates.includes(dateISO);
                const holiday = isHolidayNight(dateISO, specialHolidayDates);
                const isToday = dateISO === todayISO;
                const isMonthStart = parsed.getDate() === 1;
                const unavailable = ganttUnavailableByDate.get(dateISO) || 0;
                const vacant = Math.max(0, activeRooms.length - unavailable);
                const occPct =
                  activeRooms.length > 0
                    ? Math.round((unavailable / activeRooms.length) * 100)
                    : 0;
                const dayNum = parsed.getDate();
                const monthLabel = `${parsed.getMonth() + 1}月`;

                return (
                  <button
                    key={dateISO}
                    type="button"
                    className={`preno-date-col-head ${
                      holiday ? 'is-weekend' : ''
                    } ${isToday ? 'is-today' : ''} ${
                      isMonthStart ? 'is-month-start' : ''
                    }`}
                    title={`點擊檢視 ${dateISO}（住房率 ${occPct}%｜餘 ${vacant} 間）${
                      isSpecial ? '（特殊假日）' : ''
                    }`}
                    onClick={() => {
                      setAnchorDate(dateISO);
                      if (isTabletOrDesktop) {
                        setDisplayMode('floorplan');
                      } else {
                        setDisplayMode('calendar');
                        onCalendarSheetOpenChange?.(true);
                      }
                    }}
                  >
                    <span className="preno-col-day tabular-nums">
                      週{WEEKDAY_ZH[parsed.getDay()]} {dayNum}
                      {isSpecial ? '★' : ''}
                    </span>
                    <span className="preno-col-month tabular-nums">
                      {isToday ? '今天' : monthLabel}
                    </span>
                  </button>
                );
              })}

              {/* Dedicated Native Preno OCCUPANCY Row */}
              <div className="preno-occ-label-cell">住房率</div>
              {ganttDates.map((dateISO) => {
                const unavailable = ganttUnavailableByDate.get(dateISO) || 0;
                const vacant = Math.max(0, activeRooms.length - unavailable);
                const occPct =
                  activeRooms.length > 0
                    ? Math.round((unavailable / activeRooms.length) * 100)
                    : 0;
                const isToday = dateISO === todayISO;
                const holiday = isHolidayNight(dateISO, specialHolidayDates);

                return (
                  <div
                    key={`occ-${dateISO}`}
                    className={`preno-occ-cell tabular-nums ${
                      isToday ? 'is-today' : ''
                    } ${holiday ? 'is-weekend' : ''} ${
                      vacant === 0 ? 'is-full' : ''
                    }`}
                    title={`${dateISO}｜住房率 ${occPct}%｜剩餘 ${vacant} 間`}
                  >
                    <span>{occPct}%</span>
                    {isTabletOrDesktop && scale !== 'month' && (
                      <span className="preno-occ-vacant">
                        {vacant === 0 ? '滿' : `餘${vacant}`}
                      </span>
                    )}
                  </div>
                );
              })}

              {/* Room Rows grouped by Building with Native Preno Dark Charcoal Collapsible Headers */}
              {groupedRooms.map((group) => {
                const isCollapsed = Boolean(collapsedZones[group.zone]);
                return (
                  <div key={group.zone} style={{ display: 'contents' }}>
                    <button
                      type="button"
                      className="preno-grid-group-row"
                      aria-expanded={!isCollapsed}
                      onClick={() =>
                        setCollapsedZones((prev) => ({
                          ...prev,
                          [group.zone]: !prev[group.zone],
                        }))
                      }
                    >
                      <span className="preno-grid-group-label">
                        {isCollapsed ? (
                          <ChevronRight size={13} aria-hidden="true" />
                        ) : (
                          <ChevronDown size={13} aria-hidden="true" />
                        )}
                        <span>{BUILDING_LABELS[group.zone]}</span>
                      </span>
                    </button>

                    {!isCollapsed &&
                      group.items.map((room) => {
                        const roomBookings = ganttBookingsByRoom.get(room.id) || [];
                        const blocksForRoom = ganttBlocksByRoom.get(room.id) || [];
                        const hkStatus = room.housekeepingStatus;

                        /* Native Preno 5-State Room Status Key: Out of Order > Dirty > Cleaning > Occupied > Clean */
                        const isBlockedToday = blocksForRoom.some(
                          (blk) => blk.startDate <= todayISO && blk.endDate > todayISO
                        );
                        const isOccupiedToday = roomBookings.some(
                          (b) =>
                            b.status === 'checked_in' &&
                            b.checkInDate <= todayISO &&
                            b.checkOutDate > todayISO
                        );
                        const roomTileState = isBlockedToday
                          ? 'out_of_order'
                          : hkStatus === 'dirty'
                            ? 'dirty'
                            : hkStatus === 'cleaning'
                              ? 'cleaning'
                              : isOccupiedToday
                                ? 'occupied'
                                : 'clean';
                        const roomTileLabelMap: Record<string, string> = {
                          clean: '已清潔',
                          occupied: '入住中',
                          cleaning: '清掃中',
                          dirty: '待打掃',
                          out_of_order: '鎖房／維修',
                        };

                        const createRange =
                          dragCreate &&
                          dragCreate.roomId === room.id &&
                          dragCreate.anchorDate !== dragCreate.currentDate
                            ? {
                                start:
                                  dragCreate.anchorDate <= dragCreate.currentDate
                                    ? dragCreate.anchorDate
                                    : dragCreate.currentDate,
                                endExclusive: addDaysISO(
                                  dragCreate.anchorDate <= dragCreate.currentDate
                                    ? dragCreate.currentDate
                                    : dragCreate.anchorDate,
                                  1
                                ),
                              }
                            : null;

                        return (
                          <div key={room.id} className="preno-grid-row">
                            {/* Sticky Left Room Cell (Native Preno Flat Grey Tile + Left 5-State Solid Dot + Code) */}
                            <button
                              type="button"
                              className="preno-room-cell is-clickable"
                              title={`點擊更新「${room.name}」房務狀態或排程鎖房（目前：${roomTileLabelMap[roomTileState]}／房務：${HOUSEKEEPING_LABELS[hkStatus]}）`}
                              onClick={() => {
                                setActiveRoomModalId(room.id);
                                setRoomNoteDraft(room.housekeepingNote || '');
                              }}
                            >
                              <span
                                className={`preno-hk-status-dot is-${roomTileState}`}
                                aria-label={roomTileLabelMap[roomTileState]}
                              />
                              <span className="preno-room-cell-code">
                                {room.code}
                              </span>
                            </button>

                            {/* Day Cells Track */}
                            <div
                              className="preno-cells-track"
                              style={{
                                gridColumn: `2 / span ${totalCols}`,
                                gridTemplateColumns: `repeat(${totalCols}, ${colWidthPx}px)`,
                              }}
                            >
                              {ganttDates.map((dateISO) => {
                                const holiday = isHolidayNight(
                                  dateISO,
                                  specialHolidayDates
                                );
                                const isToday = dateISO === todayISO;
                                const isPast = dateISO < todayISO;
                                const isCellOccupied =
                                  roomBookings.some(
                                    (b) =>
                                      b.checkInDate <= dateISO &&
                                      b.checkOutDate > dateISO
                                  ) ||
                                  blocksForRoom.some(
                                    (blk) =>
                                      blk.startDate <= dateISO &&
                                      blk.endDate > dateISO
                                  );

                                return (
                                  <button
                                    key={dateISO}
                                    type="button"
                                    className={`preno-day-cell ${
                                      holiday ? 'is-weekend' : ''
                                    } ${isToday ? 'is-today' : ''} ${
                                      isPast ? 'is-past' : ''
                                    }`}
                                    aria-label={`為 ${room.code} 於 ${dateISO} 新增訂房`}
                                    onMouseDown={(e) => {
                                      if (
                                        !isTabletOrDesktop ||
                                        e.button !== 0 ||
                                        isCellOccupied
                                      ) {
                                        return;
                                      }
                                      setPopover(null);
                                      setDragCreate({
                                        roomId: room.id,
                                        anchorDate: dateISO,
                                        currentDate: dateISO,
                                      });
                                    }}
                                    onMouseEnter={() => {
                                      if (
                                        dragCreate &&
                                        dragCreate.roomId === room.id
                                      ) {
                                        setDragCreate((prev) =>
                                          prev
                                            ? { ...prev, currentDate: dateISO }
                                            : null
                                        );
                                      }
                                    }}
                                    onClick={() => {
                                      if (suppressNextClickRef.current) return;
                                      onCreateBookingAt({
                                        roomIds: [room.id],
                                        checkInDate: dateISO,
                                        checkOutDate: addDaysISO(dateISO, 1),
                                      });
                                    }}
                                    onDragOver={(e) => {
                                      if (!dragMove) return;
                                      e.preventDefault();
                                      e.dataTransfer.dropEffect = 'move';
                                      if (
                                        !dropTarget ||
                                        dropTarget.roomId !== room.id ||
                                        dropTarget.dateISO !== dateISO
                                      ) {
                                        setDropTarget({ roomId: room.id, dateISO });
                                      }
                                    }}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      handleDropBooking();
                                    }}
                                  >
                                    {!isPast && !isCellOccupied && (
                                      <span className="preno-cell-plus" aria-hidden="true">
                                        +
                                      </span>
                                    )}
                                  </button>
                                );
                              })}

                              {/* Drag-to-book Live Preview */}
                              {createRange && (
                                <div
                                  className="preno-drag-create-bar tabular-nums"
                                  style={computeFullNightBarStyle(
                                    createRange.start,
                                    createRange.endExclusive
                                  )}
                                >
                                  {getNightsCount(
                                    createRange.start,
                                    createRange.endExclusive
                                  )}{' '}
                                  晚
                                </div>
                              )}

                              {/* Drag-to-move Live Target Preview */}
                              {dropPreview && dropPreview.roomId === room.id && (
                                <div
                                  className={`preno-drop-target-bar ${
                                    dropPreview.hasConflict
                                      ? 'is-conflict'
                                      : 'is-valid'
                                  }`}
                                  style={computeFullNightBarStyle(
                                    dropPreview.startDate,
                                    dropPreview.endDate
                                  )}
                                >
                                  {dropPreview.hasConflict ? '撞期衝突' : '放開確認'}
                                </div>
                              )}

                              {/* Authentic Native Preno Solid Dark Grey Room Closure Blocks */}
                              {blocksForRoom.map((block) => (
                                <button
                                  key={block.id}
                                  type="button"
                                  className="preno-block-bar"
                                  style={computeFullNightBarStyle(
                                    block.startDate,
                                    block.endDate
                                  )}
                                  title={`鎖房：${block.reason}（${block.startDate} ~ ${block.endDate}）`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onInspectRoomBlock(block);
                                  }}
                                >
                                  <Lock size={11} style={{ flexShrink: 0 }} aria-hidden="true" />
                                  <span className="preno-bar-text">
                                    {block.reason}
                                  </span>
                                </button>
                              ))}

                              {/* Authentic Native Preno Full-Cell Flat Booking Blocks */}
                              {roomBookings.map((booking) => {
                                const barClass = resolveBarColorClass(booking);
                                const isReturning = returningPhoneSet.has(
                                  booking.guestPhone.replace(/\D/g, '')
                                );
                                const hasNotes = booking.notes.trim().length > 0;
                                const isGroupHovered =
                                  hoveredBookingId === booking.id;
                                const isDragging =
                                  dragMove?.booking.id === booking.id;
                                const canDrag =
                                  isTabletOrDesktop &&
                                  booking.status !== 'checked_out' &&
                                  !booking.roomLocked;

                                return (
                                  <button
                                    key={`${booking.id}-${room.id}`}
                                    type="button"
                                    draggable={canDrag}
                                    className={`preno-booking-bar ${barClass} ${
                                      booking.roomLocked ? 'is-locked-bar' : ''
                                    } ${isGroupHovered ? 'is-linked' : ''} ${
                                      isDragging ? 'is-dragging' : ''
                                    }`}
                                    style={computeFullNightBarStyle(
                                      booking.checkInDate,
                                      booking.checkOutDate
                                    )}
                                    onDragStart={(e) => {
                                      if (!canDrag) return;
                                      setPopover(null);
                                      setHoveredBookingId(null);
                                      e.dataTransfer.effectAllowed = 'move';
                                      e.dataTransfer.setData('text/plain', booking.id);
                                      setDragMove({
                                        booking,
                                        sourceRoomId: room.id,
                                        nights: getNightsCount(
                                          booking.checkInDate,
                                          booking.checkOutDate
                                        ),
                                      });
                                    }}
                                    onDragEnd={() => {
                                      setDragMove(null);
                                      setDropTarget(null);
                                    }}
                                    onMouseEnter={(e) => {
                                      setHoveredBookingId(booking.id);
                                      openPopoverForBar(booking, e.currentTarget);
                                    }}
                                    onMouseLeave={() => {
                                      setHoveredBookingId(null);
                                      setPopover(null);
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPopover(null);
                                      onInspectBooking(booking);
                                    }}
                                  >
                                    {booking.roomLocked && (
                                      <Lock
                                        size={10}
                                        style={{ flexShrink: 0, opacity: 0.85 }}
                                        aria-label="已鎖定房號"
                                      />
                                    )}
                                    {hasNotes && (
                                      <AlertTriangle
                                        size={11}
                                        className="preno-bar-note-icon"
                                        aria-label="有旅客備註"
                                      />
                                    )}
                                    {isReturning && colorMode === 'guests' && (
                                      <Star
                                        size={11}
                                        fill="currentColor"
                                        style={{ flexShrink: 0 }}
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span className="preno-bar-text">
                                      {booking.guestName}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Authentic Native Preno Dark Charcoal Bottom Bar (View Options + Exact Rectangular Swatches) */}
          <div className="preno-grid-footer-bar">
            <div className="preno-footer-view-options">
              <span className="preno-footer-label desktop-only-inline">檢視模式</span>
              <div className="preno-footer-tabs" role="tablist" aria-label="格線著色模式">
                {(
                  [
                    { id: 'status', label: '住房狀態' },
                    { id: 'groups', label: '團體' },
                    { id: 'payments', label: '收款狀態' },
                    { id: 'guests', label: '老顧客' },
                  ] as Array<{ id: PrenoColorMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    id={`btn-preno-mode-${m.id}`}
                    type="button"
                    role="tab"
                    aria-selected={colorMode === m.id}
                    className={`preno-footer-tab ${colorMode === m.id ? 'active' : ''}`}
                    onClick={() => setColorMode(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="preno-footer-legend" aria-label="色塊圖例">
              {colorMode === 'payments' ? (
                <>
                  <span className="preno-legend-chip bar-pay-paid">已付清</span>
                  <span className="preno-legend-chip bar-pay-overdue">逾期未匯</span>
                  <span className="preno-legend-chip bar-pay-partial">已付訂</span>
                  <span className="preno-legend-chip bar-pay-unpaid">未付款</span>
                </>
              ) : colorMode === 'groups' ? (
                <>
                  <span className="preno-legend-chip bar-group-0">團體訂單</span>
                  <span className="preno-legend-chip bar-preno-muted">單房訂單</span>
                  <span className="preno-legend-chip is-closed-chip">鎖房／維修</span>
                </>
              ) : colorMode === 'guests' ? (
                <>
                  <span className="preno-legend-chip bar-guest-returning">★ 老顧客</span>
                  <span className="preno-legend-chip bar-preno-muted">首次入住</span>
                </>
              ) : (
                <>
                  <span className="preno-legend-chip bar-preno-out">已退房</span>
                  <span className="preno-legend-chip bar-preno-inhouse">入住中</span>
                  <span className="preno-legend-chip bar-preno-arriving">今日入住</span>
                  <span className="preno-legend-chip bar-preno-future">未來已訂</span>
                  <span className="preno-legend-chip bar-preno-unconfirmed">未確認／逾期</span>
                  <span className="preno-legend-chip is-closed-chip">鎖房／維修</span>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* Desktop Hover Preview Popover */}
      {popover && !dragMove && !dragCreate && !pendingMove && (() => {
        const b = popover.booking;
        const displayStatus = getBookingDisplayStatus(b, todayISO);
        const balance = getBalanceDue(b);
        const nights = getNightsCount(b.checkInDate, b.checkOutDate);
        const roomCodes = b.roomIds
          .map((rid) => roomMap.get(rid)?.code || rid)
          .join(' + ');

        return (
          <div
            className={`gantt-hover-popover ${
              popover.placeAbove ? 'place-above' : ''
            }`}
            style={{ left: popover.left, top: popover.top }}
            role="tooltip"
          >
            <div className="gantt-pop-header">
              <strong>{b.guestName}</strong>
              <span className={`pill pill-display-${displayStatus.key}`}>
                {displayStatus.label}
              </span>
            </div>
            <div className="gantt-pop-meta tabular-nums">
              <span>
                {formatShortDateZh(b.checkInDate, WEEKDAY_ZH)} →{' '}
                {formatShortDateZh(b.checkOutDate, WEEKDAY_ZH)}（{nights} 晚）·{' '}
                {BOOKING_SOURCE_LABELS[b.bookingSource || 'phone']}
              </span>
              <span className="gantt-pop-line">
                <Users size={12} />
                {roomCodes}・大人 {b.adults}
                {b.children > 0 ? `、孩童 ${b.children}` : ''}
              </span>
              <span className="gantt-pop-line">
                <Phone size={12} />
                {b.guestPhone}
              </span>
            </div>
            <div className="gantt-pop-money tabular-nums">
              <span>總額 {formatCurrencyTWD(b.totalAmount)}</span>
              <strong
                style={{
                  color:
                    balance > 0 ? 'var(--status-overdue)' : 'var(--brand-teal)',
                }}
              >
                {balance > 0 ? `尾款 ${formatCurrencyTWD(balance)}` : '已付清'}
              </strong>
            </div>
            {b.notes && <div className="gantt-pop-notes">{b.notes}</div>}
          </div>
        );
      })()}

      {/* Preno Native Room Tile Quick-Status & Closure Modal */}
      {activeRoomModalId && (() => {
        const targetRoom = roomMap.get(activeRoomModalId);
        if (!targetRoom) return null;
        return (
          <NativeModalDialog
            labelledBy="grid-room-quick-title"
            maxWidth={440}
            onClose={() => setActiveRoomModalId(null)}
          >
            <div className="modal-card">
              <div className="modal-header">
                <div>
                  <h3 id="grid-room-quick-title" className="modal-title">
                    {targetRoom.code} · {targetRoom.name}
                  </h3>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {targetRoom.floorLabel}｜平日 {formatCurrencyTWD(targetRoom.standardRate)}｜假日{' '}
                    {formatCurrencyTWD(targetRoom.weekendRate)}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="關閉"
                  onClick={() => setActiveRoomModalId(null)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="modal-body" style={{ gap: 14 }}>
                <div className="field-group">
                  <span className="field-label">房務清潔狀態</span>
                  <div className="preno-hk-status-seg is-large" role="group">
                    {(['dirty', 'cleaning', 'clean'] as HousekeepingStatus[]).map(
                      (st) => (
                        <button
                          key={st}
                          type="button"
                          aria-pressed={targetRoom.housekeepingStatus === st}
                          className={`preno-hk-seg-btn is-${st} ${
                            targetRoom.housekeepingStatus === st ? 'active' : ''
                          }`}
                          onClick={() =>
                            void onToggleHousekeeping(targetRoom.id, st)
                          }
                        >
                          {HOUSEKEEPING_LABELS[st]}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="field-group">
                  <label htmlFor="grid-room-hk-note" className="field-label">
                    房務備註（同步顯示於房務頁）
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      id="grid-room-hk-note"
                      type="text"
                      className="input"
                      placeholder="例：加兒童澡盆、冷氣濾網待清…"
                      value={roomNoteDraft}
                      onChange={(e) => setRoomNoteDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={async () => {
                        await onToggleHousekeeping(
                          targetRoom.id,
                          targetRoom.housekeepingStatus,
                          roomNoteDraft
                        );
                        setActiveRoomModalId(null);
                      }}
                    >
                      儲存
                    </button>
                  </div>
                </div>
              </div>

              <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
                {onCreateRoomBlockAt ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      const rid = targetRoom.id;
                      setActiveRoomModalId(null);
                      onCreateRoomBlockAt(rid, anchorDate);
                    }}
                  >
                    <Lock size={14} /> 排程鎖房／維護
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setActiveRoomModalId(null)}
                >
                  完成
                </button>
              </div>
            </div>
          </NativeModalDialog>
        );
      })()}

      {/* Senior-Friendly Large Confirmation Dialog for Drag-to-Move */}
      {pendingMove && (
        <NativeModalDialog
          labelledBy="confirm-move-title"
          maxWidth={440}
          dismissible={!movingBusy}
          onClose={() => {
            if (!movingBusy) setPendingMove(null);
          }}
        >
          <div className="modal-card preno-confirm-modal">
            <div className="modal-header">
              <h2 id="confirm-move-title" style={{ fontSize: 19, fontWeight: 700 }}>
                確認移動訂房？
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="關閉"
                disabled={movingBusy}
                onClick={() => setPendingMove(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ gap: 12 }}>
              <p style={{ fontSize: 16.5, lineHeight: 1.6, color: 'var(--ink-primary)' }}>
                確定要將 <strong>「{pendingMove.booking.guestName}」</strong> 移動至以下新房位與日期嗎？
              </p>
              <div className="preno-move-compare tabular-nums">
                <div>
                  <div className="preno-move-label">原本</div>
                  <div className="preno-move-val">
                    {pendingMove.fromRoomsLabel}｜{pendingMove.fromDatesLabel}
                  </div>
                </div>
                <div className="preno-move-arrow">↓</div>
                <div>
                  <div className="preno-move-label is-new">移動後</div>
                  <div className="preno-move-val is-new">
                    {pendingMove.toRoomsLabel}｜{pendingMove.toDatesLabel}
                  </div>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                disabled={movingBusy}
                onClick={() => setPendingMove(null)}
              >
                取消
              </button>
              <button
                id="btn-confirm-drag-move"
                type="button"
                className="btn btn-primary btn-lg"
                disabled={movingBusy}
                onClick={() => void confirmPendingMove()}
              >
                {movingBusy ? '移動中…' : '確定移動'}
              </button>
            </div>
          </div>
        </NativeModalDialog>
      )}
    </section>
  );
}
