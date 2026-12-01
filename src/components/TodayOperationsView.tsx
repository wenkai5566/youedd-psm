import { useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Phone,
  Plus,
  Sparkles,
  Star,
} from 'lucide-react';
import { WEEKDAY_ZH } from '../constants/labels';
import {
  addDaysISO,
  calculateBreakfastSummary,
  formatShortDateZh,
  getBalanceDue,
  getBookingDisplayStatus,
  getNightsCount,
  getTodayISO,
  sanitizePhoneForTel,
} from '../domain/bookingLogic';
import { groupRoomsByBuilding } from '../domain/roomLayout';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import type {
  Booking,
  HousekeepingStatus,
  Room,
  RoomBlock,
} from '../types/domain';
import { SmartDateInput } from './SmartDateInput';

interface TodayOperationsViewProps {
  rooms: Room[];
  bookings: Booking[];
  roomBlocks: RoomBlock[];
  selectedDate: string;
  onChangeDate: (dateISO: string) => void;
  onCreateBooking: () => void;
  onInspectBooking: (booking: Booking) => void;
  onToggleHousekeeping: (
    roomId: string,
    nextStatus: HousekeepingStatus
  ) => Promise<void>;
}

type TodayTab = 'arrivals' | 'departures' | 'in_house' | 'housekeeping';
type HkFilter = 'all' | 'dirty' | 'clean';
const TODAY_TAB_ORDER: TodayTab[] = [
  'arrivals',
  'departures',
  'in_house',
  'housekeeping',
];

export function TodayOperationsView({
  rooms,
  bookings,
  roomBlocks,
  selectedDate,
  onChangeDate,
  onCreateBooking,
  onInspectBooking,
  onToggleHousekeeping,
}: TodayOperationsViewProps) {
  const todayISO = getTodayISO();
  const [activeTab, setActiveTab] = useState<TodayTab>('arrivals');
  const [hkFilter, setHkFilter] = useState<HkFilter>('all');

  const stepTab = (delta: -1 | 1) => {
    setActiveTab((prev) => {
      const idx = TODAY_TAB_ORDER.indexOf(prev);
      const next = Math.max(0, Math.min(TODAY_TAB_ORDER.length - 1, idx + delta));
      return TODAY_TAB_ORDER[next];
    });
  };

  const dateSwipe = useSwipeGesture({
    onSwipeLeft: () => onChangeDate(addDaysISO(selectedDate, 1)),
    onSwipeRight: () => onChangeDate(addDaysISO(selectedDate, -1)),
  });

  const listSwipe = useSwipeGesture({
    onSwipeLeft: () => stepTab(1),
    onSwipeRight: () => stepTab(-1),
  });

  const handleSelectTab = (nextTab: TodayTab) => {
    const curIdx = TODAY_TAB_ORDER.indexOf(activeTab);
    const nextIdx = TODAY_TAB_ORDER.indexOf(nextTab);
    if (nextIdx !== curIdx) {
      listSwipe.triggerSlide(nextIdx > curIdx ? 'next' : 'prev');
    }
    setActiveTab(nextTab);
  };

  const activeRooms = useMemo(() => rooms.filter((r) => r.isActive), [rooms]);
  const roomMap = useMemo(
    () => new Map(rooms.map((room) => [room.id, room])),
    [rooms]
  );

  /* Track returning guest phones (>= 2 non-cancelled stays) for Preno ★ badge */
  const returningPhoneSet = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of bookings) {
      if (b.status === 'cancelled') continue;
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
  }, [bookings]);

  const breakfastSummary = useMemo(
    () => calculateBreakfastSummary(selectedDate, bookings, rooms),
    [selectedDate, bookings, rooms]
  );

  const { arrivals, departures, inHouse } = useMemo(() => {
    const active = bookings.filter((b) => b.status !== 'cancelled');

    const arrivalList = active
      .filter((b) => b.checkInDate === selectedDate)
      .sort((a, b) =>
        a.status === 'confirmed' && b.status !== 'confirmed' ? -1 : 1
      );

    const departureList = active
      .filter((b) => b.checkOutDate === selectedDate)
      .sort((a, b) =>
        a.status === 'checked_in' && b.status !== 'checked_in' ? -1 : 1
      );

    const inHouseList = active.filter(
      (b) => b.checkInDate < selectedDate && b.checkOutDate > selectedDate
    );

    return {
      arrivals: arrivalList,
      departures: departureList,
      inHouse: inHouseList,
    };
  }, [bookings, selectedDate]);

  /* Housekeeping room context reactive to selectedDate (enables previewing tomorrow's turnovers) */
  const roomContextMap = useMemo(() => {
    const active = bookings.filter((b) => b.status !== 'cancelled');
    const map = new Map<
      string,
      {
        departing?: Booking;
        arriving?: Booking;
        staying?: Booking;
        block?: RoomBlock;
      }
    >();

    for (const room of activeRooms) {
      map.set(room.id, {});
    }

    for (const b of active) {
      for (const rid of b.roomIds) {
        const entry = map.get(rid);
        if (!entry) continue;
        if (b.checkOutDate === selectedDate) entry.departing = b;
        if (b.checkInDate === selectedDate) entry.arriving = b;
        if (b.checkInDate < selectedDate && b.checkOutDate > selectedDate) {
          entry.staying = b;
        }
      }
    }

    for (const blk of roomBlocks) {
      if (blk.startDate <= selectedDate && blk.endDate > selectedDate) {
        const entry = map.get(blk.roomId);
        if (entry) entry.block = blk;
      }
    }

    return map;
  }, [activeRooms, bookings, roomBlocks, selectedDate]);

  const dirtyCount = useMemo(
    () => activeRooms.filter((r) => r.housekeepingStatus === 'dirty').length,
    [activeRooms]
  );
  const cleanCount = activeRooms.length - dirtyCount;

  const filteredHkRooms = useMemo(() => {
    if (hkFilter === 'all') return activeRooms;
    return activeRooms.filter((r) => r.housekeepingStatus === hkFilter);
  }, [activeRooms, hkFilter]);

  const hkGroups = useMemo(
    () => groupRoomsByBuilding(filteredHkRooms),
    [filteredHkRooms]
  );

  const handleMarkAllClean = async () => {
    const dirtyRooms = activeRooms.filter(
      (r) => r.housekeepingStatus === 'dirty'
    );
    for (const r of dirtyRooms) {
      await onToggleHousekeeping(r.id, 'clean');
    }
  };

  const isToday = selectedDate === todayISO;

  const currentList =
    activeTab === 'arrivals'
      ? arrivals
      : activeTab === 'departures'
        ? departures
        : inHouse;

  return (
    <section className="preno-page" aria-label="今日房務與清潔">
      {/* Desktop/Tablet Clean White Top Bar (Mobile uses AppShell dark header + swipeable date bar below) */}
      <div className="preno-topbar preno-today-topbar" {...dateSwipe.swipeHandlers}>
        <div className="preno-date-nav">
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="前一天"
            onClick={() => {
              dateSwipe.triggerSlide('prev');
              onChangeDate(addDaysISO(selectedDate, -1));
            }}
          >
            <ChevronLeft size={19} />
          </button>

          <span
            key={`${selectedDate}-${dateSwipe.slideTick}`}
            className={`preno-date-heading tabular-nums ${dateSwipe.slideClassName}`}
          >
            {formatShortDateZh(selectedDate, WEEKDAY_ZH)}
            {isToday ? ' 今天' : ''}
          </span>

          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="後一天"
            onClick={() => {
              dateSwipe.triggerSlide('next');
              onChangeDate(addDaysISO(selectedDate, 1));
            }}
          >
            <ChevronRight size={19} />
          </button>

          {!isToday && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onChangeDate(todayISO)}
            >
              回今天
            </button>
          )}

          <div className="desktop-only-flex" style={{ width: 138, marginLeft: 4 }}>
            <SmartDateInput
              id="input-today-jump-date"
              ariaLabel="切換日期"
              value={selectedDate}
              className="smart-date-compact"
              onChange={onChangeDate}
            />
          </div>
        </div>

        <div className="preno-topbar-right desktop-only-flex">
          <button
            id="btn-today-new-booking"
            type="button"
            className="btn btn-primary preno-topbar-cta"
            onClick={onCreateBooking}
          >
            <Plus size={15} />
            <span>新增訂房</span>
          </button>
        </div>
      </div>

      {/* Preno Native Underline Tabs: 入住｜退房｜在館｜房務清潔 */}
      <div className="preno-underline-tabs" role="tablist" aria-label="今日分類">
        {(
          [
            { id: 'arrivals', label: '入住', count: arrivals.length },
            { id: 'departures', label: '退房', count: departures.length },
            { id: 'in_house', label: '在館', count: inHouse.length },
            {
              id: 'housekeeping',
              label: '房務清潔',
              count: dirtyCount,
              warn: dirtyCount > 0,
            },
          ] as Array<{
            id: TodayTab;
            label: string;
            count: number;
            warn?: boolean;
          }>
        ).map((tab) => (
          <button
            key={tab.id}
            id={`tab-today-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`preno-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => handleSelectTab(tab.id)}
          >
            <span>{tab.label}</span>
            <span
              className={`preno-tab-count tabular-nums ${
                tab.warn ? 'is-warn' : ''
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Compact Single-Line Morning Breakfast Strip (shown for Arrivals/Departures/In-House) */}
      {activeTab !== 'housekeeping' && (
        <div className="preno-breakfast-line tabular-nums" aria-label="今日早餐份數">
          <div className="preno-breakfast-left">
            <Coffee size={15} color="var(--brand-teal)" style={{ flexShrink: 0 }} />
            <span>
              {isToday ? '今日早餐' : `${formatShortDateZh(selectedDate, WEEKDAY_ZH)} 早餐`}：
              <strong>共 {breakfastSummary.totalPortions} 份</strong>
              {breakfastSummary.totalPortions > 0 ? (
                <span className="preno-muted-inline">
                  （大人 {breakfastSummary.totalAdults}
                  {breakfastSummary.totalChildren > 0
                    ? `、孩童 ${breakfastSummary.totalChildren}`
                    : ''}
                  {(breakfastSummary.skippedBreakfastRooms ?? 0) > 0
                    ? `；另 ${breakfastSummary.skippedBreakfastRooms} 房不需早餐`
                    : ''}
                  ）
                </span>
              ) : (
                <span className="preno-muted-inline">
                  {(breakfastSummary.skippedBreakfastRooms ?? 0) > 0
                    ? `（${breakfastSummary.skippedBreakfastRooms} 房皆不需早餐）`
                    : '（無過夜旅客）'}
                </span>
              )}
            </span>
          </div>

          {breakfastSummary.dietaryNotes.length > 0 && (
            <div className="preno-dietary-tags">
              {breakfastSummary.dietaryNotes.map((item) => {
                const target = bookings.find((b) => b.id === item.bookingId);
                return (
                  <button
                    key={item.bookingId}
                    type="button"
                    className="preno-dietary-chip"
                    onClick={() => {
                      if (target) onInspectBooking(target);
                    }}
                  >
                    <strong>{item.roomCodes}</strong>：{item.note}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Housekeeping Filter Sub-Bar (shown inside 房務清潔 sub-tab) */}
      {activeTab === 'housekeeping' && (
        <div className="preno-hk-subbar">
          <div
            className="preno-cal-filters"
            role="tablist"
            aria-label="房務狀態篩選"
            data-no-swipe="true"
          >
            {(
              [
                { id: 'all', label: `全部 ${activeRooms.length}` },
                { id: 'dirty', label: `待打掃 ${dirtyCount}` },
                { id: 'clean', label: `已清潔 ${cleanCount}` },
              ] as Array<{ id: HkFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={hkFilter === opt.id}
                className={`preno-cal-chip tabular-nums ${
                  hkFilter === opt.id ? 'is-active' : ''
                }`}
                onClick={() => setHkFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {dirtyCount > 0 && (
            <button
              id="btn-mark-all-clean"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleMarkAllClean()}
            >
              <CheckCheck size={15} />
              全部標為已清潔
            </button>
          )}
        </div>
      )}

      {/* Main Content Stage */}
      <div
        className="preno-page-scroll swiss-page-body swipe-stage"
        {...listSwipe.swipeHandlers}
      >
        <div
          key={`${activeTab}-${selectedDate}-${listSwipe.slideTick}`}
          className={listSwipe.slideClassName}
          style={listSwipe.dragStyle}
        >
          {activeTab === 'housekeeping' ? (
            filteredHkRooms.length === 0 ? (
              <div className="preno-empty swiss-surface-card">
                <Sparkles size={28} color="var(--brand-teal)" />
                <div className="preno-empty-title">
                  {hkFilter === 'dirty'
                    ? '所有房間皆已清潔完成'
                    : '目前無符合條件的房間'}
                </div>
              </div>
            ) : (
              <div className="preno-bookings-groups">
                {hkGroups.map((group) => {
                  const groupDirty = group.items.filter(
                    (r) => r.housekeepingStatus === 'dirty'
                  ).length;

                  return (
                    <section
                      key={group.building}
                      className="preno-bookings-month-group swiss-surface-card"
                      aria-label={group.title}
                    >
                      <div className="preno-list-section-header">
                        <span>{group.title}</span>
                        <span className="swiss-section-meta tabular-nums">
                          {groupDirty > 0
                            ? `待打掃 ${groupDirty} / ${group.items.length} 間`
                            : `${group.items.length} 間全淨`}
                        </span>
                      </div>

                      <div className="preno-flat-list">
                        {group.items.map((room) => {
                          const ctx = roomContextMap.get(room.id);
                          const isDirty = room.housekeepingStatus === 'dirty';
                          const isTurnover = Boolean(
                            ctx?.departing && ctx?.arriving
                          );

                          const emptyLabel = isToday ? '今日空房' : '當日空房';
                          let contextText = emptyLabel;
                          if (ctx?.block) {
                            contextText = `鎖房：${ctx.block.reason}`;
                          } else if (isTurnover) {
                            contextText = `退→入 ${ctx?.arriving?.guestName ?? ''}`;
                          } else if (ctx?.departing) {
                            contextText = `退 ${ctx.departing.guestName}`;
                          } else if (ctx?.arriving) {
                            contextText = `入 ${ctx.arriving.guestName}`;
                          } else if (ctx?.staying) {
                            contextText = `續住 ${ctx.staying.guestName}`;
                          }

                          const accentClass = isDirty
                            ? isTurnover
                              ? 'dot-red'
                              : 'dot-amber'
                            : 'dot-gray';
                          const stateClass = isDirty
                            ? isTurnover
                              ? 'state-overdue'
                              : 'state-awaiting'
                            : 'state-checked_in';
                          const stateLabel = isDirty
                            ? isTurnover
                              ? '交接優先'
                              : '待打掃'
                            : '已清潔';

                          const handleToggle = () => {
                            void onToggleHousekeeping(
                              room.id,
                              isDirty ? 'clean' : 'dirty'
                            );
                          };

                          return (
                            <div
                              key={room.id}
                              role="button"
                              tabIndex={0}
                              aria-pressed={isDirty}
                              className={`preno-flat-row preno-guest-row preno-hk-row swiss-accent-row ${accentClass}`}
                              title={`${room.name}｜${stateLabel}（點擊切換）｜${contextText}`}
                              onClick={handleToggle}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleToggle();
                                }
                              }}
                            >
                              <div className="preno-row-left">
                                <div className="preno-row-text">
                                  <div className="preno-row-title">
                                    <span className="swiss-inline-room-pill tabular-nums">
                                      {room.floorLabel}
                                    </span>
                                    <strong className="preno-hk-room-code">
                                      {room.code}
                                    </strong>
                                    <span
                                      className={`preno-mini-state ${stateClass}`}
                                    >
                                      {stateLabel}
                                    </span>
                                  </div>

                                  <div className="preno-row-sub">
                                    <span
                                      className={
                                        contextText === emptyLabel
                                          ? 'preno-hk-ctx-vacant'
                                          : 'preno-hk-ctx-active'
                                      }
                                    >
                                      {contextText}
                                    </span>
                                    <span className="desktop-only-inline preno-hk-room-type">
                                      ・{room.roomType}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="preno-row-right">
                                <button
                                  type="button"
                                  className={`preno-hk-toggle-btn ${
                                    isDirty ? 'is-action' : 'is-clean'
                                  }`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggle();
                                  }}
                                >
                                  {isDirty ? (
                                    <>
                                      <Check size={14} strokeWidth={2.5} />
                                      <span>標為已清潔</span>
                                    </>
                                  ) : (
                                    <span>設為待打掃</span>
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            )
          ) : currentList.length === 0 ? (
            <div className="preno-empty swiss-surface-card">
              <div className="preno-empty-title">此項目目前無訂房紀錄</div>
            </div>
          ) : (
            <div className="preno-flat-list swiss-surface-card">
              {currentList.map((booking) => {
                const roomCodes = booking.roomIds.map(
                  (rid) => roomMap.get(rid)?.code || rid
                );
                const nights = getNightsCount(
                  booking.checkInDate,
                  booking.checkOutDate
                );
                const balance = getBalanceDue(booking);
                const displayStatus = getBookingDisplayStatus(booking, todayISO);
                const isReturning = returningPhoneSet.has(
                  booking.guestPhone.replace(/\D/g, '')
                );
                const telHref = `tel:${sanitizePhoneForTel(booking.guestPhone)}`;

                const isCompleted =
                  (activeTab === 'arrivals' && booking.status === 'checked_in') ||
                  (activeTab === 'departures' && booking.status === 'checked_out');

                return (
                  <div
                    key={booking.id}
                    className={`preno-flat-row preno-guest-row swiss-accent-row ${displayStatus.dotClass} ${
                      isCompleted ? 'is-completed' : ''
                    }`}
                    role="button"
                    tabIndex={0}
                    onClick={() => onInspectBooking(booking)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onInspectBooking(booking);
                      }
                    }}
                  >
                    <div className="preno-row-left">
                      <div className="preno-row-text">
                        <div className="preno-row-title">
                          {isReturning && (
                            <Star
                              size={14}
                              fill="#F39C12"
                              color="#F39C12"
                              style={{ flexShrink: 0 }}
                            />
                          )}
                          <strong className="preno-guest-name">
                            {booking.guestName}
                          </strong>
                          <span
                            className={`preno-mini-state state-${displayStatus.key}`}
                          >
                            {displayStatus.label}
                          </span>
                        </div>

                        <div className="preno-row-sub tabular-nums">
                          <span className="swiss-inline-rooms">
                            {roomCodes.map((code) => (
                              <span key={code} className="swiss-inline-room-pill">
                                {code}
                              </span>
                            ))}
                          </span>
                          <span>
                            {nights}晚・{booking.adults}大
                            {booking.children > 0 ? `${booking.children}小` : ''}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="preno-row-right">
                      <div className="preno-money-col tabular-nums">
                        {displayStatus.key === 'overdue' ? (
                          <span className="preno-money is-overdue">
                            期限 {booking.depositDueDate.slice(5).replace('-', '/')}
                          </span>
                        ) : displayStatus.key === 'awaiting' ? (
                          <span className="preno-money is-amber">
                            期限 {booking.depositDueDate.slice(5).replace('-', '/')}
                          </span>
                        ) : balance > 0 ? (
                          <span className="preno-money is-amber">
                            尾款 ${balance.toLocaleString()}
                          </span>
                        ) : (
                          <span className="preno-money is-paid">已付清</span>
                        )}
                      </div>

                      <a
                        href={telHref}
                        className="preno-row-phone-btn"
                        title={`撥打 ${booking.guestPhone}`}
                        aria-label={`撥打電話給 ${booking.guestName}`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Phone size={17} />
                      </a>

                      <ChevronRight
                        size={18}
                        color="var(--ink-faint)"
                        style={{ flexShrink: 0 }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
