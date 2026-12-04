import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Coffee,
  LogIn,
  LogOut,
  Phone,
  Printer,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  BOOKING_SOURCE_SHORT_LABELS,
  WEEKDAY_ZH,
} from '../constants/labels';
import {
  addDaysISO,
  calculateBreakfastSummary,
  formatRoomCodesCompact,
  formatShortDateZh,
  getBalanceDue,
  getBookingDisplayStatus,
  isIncompleteBooking,
  getNightsCount,
  getTodayISO,
  sanitizePhoneForTel,
} from '../domain/bookingLogic';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import type { Booking, BookingStatus, Room } from '../types/domain';
import { SmartDateInput } from './SmartDateInput';

interface TodayOperationsViewProps {
  rooms: Room[];
  bookings: Booking[];
  selectedDate: string;
  onChangeDate: (dateISO: string) => void;
  onInspectBooking: (booking: Booking) => void;
  onQuickStatusChange: (bookingId: string, status: BookingStatus) => Promise<void>;
  onNavigateHousekeeping: () => void;
}

type TodayTab = 'arrivals' | 'departures' | 'in_house';
const TODAY_TAB_ORDER: TodayTab[] = ['arrivals', 'departures', 'in_house'];

export function TodayOperationsView({
  rooms,
  bookings,
  selectedDate,
  onChangeDate,
  onInspectBooking,
  onQuickStatusChange,
  onNavigateHousekeeping,
}: TodayOperationsViewProps) {
  const todayISO = getTodayISO();
  const [activeTab, setActiveTab] = useState<TodayTab>('arrivals');
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);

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

  const { arrivals, departures, inHouse, occupiedTonightCount } = useMemo(() => {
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

    const occupiedRoomSet = new Set<string>();
    for (const b of active) {
      if (b.checkInDate <= selectedDate && b.checkOutDate > selectedDate) {
        b.roomIds.forEach((rid) => occupiedRoomSet.add(rid));
      }
    }

    return {
      arrivals: arrivalList,
      departures: departureList,
      inHouse: inHouseList,
      occupiedTonightCount: occupiedRoomSet.size,
    };
  }, [bookings, selectedDate]);

  const pendingHkCount = useMemo(
    () => activeRooms.filter((r) => r.housekeepingStatus !== 'clean').length,
    [activeRooms]
  );

  const occupancyPct =
    activeRooms.length > 0
      ? Math.round((occupiedTonightCount / activeRooms.length) * 100)
      : 0;

  const isToday = selectedDate === todayISO;
  const activeGuestList =
    activeTab === 'arrivals'
      ? arrivals
      : activeTab === 'departures'
        ? departures
        : inHouse;

  const incompleteList = useMemo(
    () => bookings.filter((b) => isIncompleteBooking(b, todayISO)),
    [bookings, todayISO]
  );

  const handleQuickAction = async (bookingId: string, nextStatus: BookingStatus) => {
    try {
      setBusyBookingId(bookingId);
      await onQuickStatusChange(bookingId, nextStatus);
    } finally {
      setBusyBookingId(null);
    }
  };

  const tabHeading =
    activeTab === 'arrivals'
      ? '預定入住'
      : activeTab === 'departures'
        ? '預定退房'
        : '續住在館';

  return (
    <section
      className="preno-page preno-native-canvas-page"
      aria-label="今日接待與早餐總覽"
    >
      {/* Mobile Compact Date Bar */}
      <div
        className="preno-topbar preno-today-topbar mobile-only-stack no-print"
        {...dateSwipe.swipeHandlers}
      >
        <div className="preno-topbar-left">
          <div className="preno-date-nav">
            <button
              id="btn-today-prev-m"
              type="button"
              className="preno-icon-btn"
              aria-label="前一天"
              onClick={() => onChangeDate(addDaysISO(selectedDate, -1))}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              id="btn-today-reset-m"
              type="button"
              className="preno-date-heading"
              title="回到今天"
              onClick={() => onChangeDate(todayISO)}
            >
              <span>{formatShortDateZh(selectedDate, WEEKDAY_ZH)}</span>
              {isToday && <span className="preno-today-tag">今天</span>}
            </button>
            <button
              id="btn-today-next-m"
              type="button"
              className="preno-icon-btn"
              aria-label="後一天"
              onClick={() => onChangeDate(addDaysISO(selectedDate, 1))}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>

        <div className="preno-topbar-right">
          {pendingHkCount > 0 && (
            <button
              type="button"
              className="preno-today-hk-chip tabular-nums"
              onClick={onNavigateHousekeeping}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>房務 {pendingHkCount}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Mobile Underline Tabs */}
      <div
        className="preno-underline-tabs mobile-only-stack no-print"
        role="tablist"
        aria-label="今日分類"
      >
        {(
          [
            { id: 'arrivals', label: '入住', count: arrivals.length },
            { id: 'departures', label: '退房', count: departures.length },
            { id: 'in_house', label: '在館', count: inHouse.length },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`tab-today-m-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`preno-tab-btn ${isActive ? 'active' : ''}`}
              onClick={() => handleSelectTab(tab.id)}
            >
              <span>{tab.label}</span>
              <span className="preno-tab-count tabular-nums">{tab.count}</span>
            </button>
          );
        })}
      </div>

      {/* Print-Only Header */}
      <div className="print-only-header">
        <h1>侑德心悅・侑德園｜每日接待與早餐清單</h1>
        <p>
          日期：{selectedDate}（{formatShortDateZh(selectedDate, WEEKDAY_ZH)}）｜
          入住 {arrivals.length} 筆・退房 {departures.length} 筆・在館 {inHouse.length} 筆｜
          早餐 {breakfastSummary.totalPortions} 份
        </p>
      </div>

      {/* Scrollable Main Canvas */}
      <div
        className={`preno-page-scroll preno-native-scroll ${listSwipe.slideClassName}`}
        style={listSwipe.dragStyle}
        {...listSwipe.swipeHandlers}
      >
        <div className="preno-native-container">
          {/* Desktop Authentic Native Preno Header Row */}
          <div className="preno-native-page-head desktop-only-flex no-print">
            <div className="preno-native-head-left">
              <h1 className="preno-native-h1">今日接待</h1>
              <span className="preno-native-head-meta tabular-nums">
                今晚入住 <strong>{occupiedTonightCount}</strong> / {activeRooms.length} 間（{occupancyPct}%）
              </span>
            </div>

            <div className="preno-native-head-actions">
              <div className="preno-date-nav">
                <button
                  id="btn-today-prev"
                  type="button"
                  className="preno-icon-btn"
                  aria-label="前一天"
                  onClick={() => onChangeDate(addDaysISO(selectedDate, -1))}
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  id="btn-today-reset"
                  type="button"
                  className="preno-date-heading"
                  title="回到今天"
                  onClick={() => onChangeDate(todayISO)}
                >
                  <span>{formatShortDateZh(selectedDate, WEEKDAY_ZH)}</span>
                  {isToday && <span className="preno-today-tag">今天</span>}
                </button>
                <button
                  id="btn-today-next"
                  type="button"
                  className="preno-icon-btn"
                  aria-label="後一天"
                  onClick={() => onChangeDate(addDaysISO(selectedDate, 1))}
                >
                  <ChevronRight size={18} />
                </button>
              </div>

              <div style={{ width: 158 }}>
                <SmartDateInput
                  value={selectedDate}
                  ariaLabel="跳轉日期"
                  onChange={(val) => onChangeDate(val)}
                />
              </div>

              {pendingHkCount > 0 && (
                <button
                  id="btn-today-goto-hk"
                  type="button"
                  className="btn btn-secondary tabular-nums"
                  onClick={onNavigateHousekeeping}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  <span>房務待整理 {pendingHkCount} 間</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              )}

              <button
                id="btn-today-print"
                type="button"
                className="preno-native-icon-link"
                onClick={() => window.print()}
              >
                <Printer size={16} aria-hidden="true" />
                <span>列印</span>
              </button>
            </div>
          </div>

          {/* Desktop Clean Flat Tabs + Breakfast Summary Row */}
          <div className="preno-native-tabs-row desktop-only-flex no-print">
            <div className="preno-native-inline-tabs" role="tablist" aria-label="今日分類">
              {(
                [
                  { id: 'arrivals', label: '預定入住', count: arrivals.length },
                  { id: 'departures', label: '預定退房', count: departures.length },
                  { id: 'in_house', label: '續住在館', count: inHouse.length },
                ] as const
              ).map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={`tab-today-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`preno-tab-btn ${isActive ? 'active' : ''}`}
                    onClick={() => handleSelectTab(tab.id)}
                  >
                    <span>{tab.label}</span>
                    <span className="preno-tab-count tabular-nums">{tab.count}</span>
                  </button>
                );
              })}
            </div>

            {breakfastSummary.roomCount > 0 && (
              <div
                className="preno-native-breakfast-inline tabular-nums"
                aria-label="今日早餐份數"
              >
                <Coffee size={15} color="var(--brand-teal)" aria-hidden="true" />
                <span>
                  {isToday
                    ? '今日早餐'
                    : `${formatShortDateZh(selectedDate, WEEKDAY_ZH)} 早餐`}
                  ：<strong>{breakfastSummary.totalPortions} 份</strong>（
                  {breakfastSummary.roomCount} 間・{breakfastSummary.totalAdults}大
                  {breakfastSummary.totalChildren > 0
                    ? `${breakfastSummary.totalChildren}小`
                    : ''}
                  ）
                </span>
                {breakfastSummary.dietaryNotes.map((d) => (
                  <span key={d.bookingId} className="preno-diet-tag">
                    {d.roomCodes} {d.note}
                  </span>
                ))}
              </div>
            )}
          </div>

          {incompleteList.length > 0 && (
            <div className="preno-incomplete-banner" role="alert">
              <strong>有 {incompleteList.length} 筆已過退房日、尚未結案</strong>
              <ul>
                {incompleteList.map((b) => (
                  <li key={b.id}>
                    <button
                      type="button"
                      className="preno-incomplete-link"
                      onClick={() => onInspectBooking(b)}
                    >
                      {b.guestName}・退房日 {b.checkOutDate}
                      {b.status === 'confirmed' ? '（未入住）' : ''}
                    </button>
                    {b.status === 'checked_in' && (
                      <button
                        type="button"
                        className="preno-incomplete-action"
                        disabled={busyBookingId === b.id}
                        onClick={() => handleQuickAction(b.id, 'checked_out')}
                      >
                        補辦退房
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Mobile Scrollable Compact Breakfast Strip */}
          {breakfastSummary.roomCount > 0 && (
            <div
              className="preno-mobile-breakfast-card tabular-nums mobile-only-stack"
              aria-label="今日早餐份數"
            >
              <div className="preno-breakfast-left">
                <Coffee size={15} color="var(--brand-teal)" />
                <span>
                  {isToday
                    ? '今日早餐'
                    : `${formatShortDateZh(selectedDate, WEEKDAY_ZH)} 早餐`}
                  ：<strong>{breakfastSummary.totalPortions} 份</strong>（
                  {breakfastSummary.roomCount} 間・{breakfastSummary.totalAdults}大
                  {breakfastSummary.totalChildren > 0
                    ? `${breakfastSummary.totalChildren}小`
                    : ''}
                  ）
                </span>
              </div>
              {breakfastSummary.dietaryNotes.length > 0 && (
                <div className="preno-breakfast-notes">
                  {breakfastSummary.dietaryNotes.map((d) => (
                    <span key={d.bookingId} className="preno-diet-tag">
                      {d.roomCodes} {d.note}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeGuestList.length === 0 ? (
            <div className="preno-native-surface">
              <div className="preno-empty-list">
                <span>
                  {activeTab === 'arrivals' && '此日期沒有預定入住的旅客'}
                  {activeTab === 'departures' && '此日期沒有預定退房的旅客'}
                  {activeTab === 'in_house' && '此日期沒有續住在館的旅客'}
                </span>
              </div>
            </div>
          ) : (
            <>
              {/* Desktop: Authentic Native Preno Data Table */}
              <div className="preno-native-section-heading desktop-only-flex">
                <span>{tabHeading}</span>
                <span className="preno-native-section-meta tabular-nums">
                  共 {activeGuestList.length} 筆
                </span>
              </div>

              <section className="preno-native-surface desktop-only-block">
                <div
                  className="preno-table-scroll"
                  role="region"
                  aria-label={tabHeading}
                  tabIndex={0}
                >
                  <table className="preno-data-table preno-native-table">
                    <thead>
                      <tr>
                        <th scope="col" style={{ width: 112 }}>狀態</th>
                        <th scope="col" style={{ width: 140 }}>房號</th>
                        <th scope="col">主要旅客與備註</th>
                        <th scope="col" style={{ width: 90 }}>來源</th>
                        <th scope="col" style={{ width: 120 }}>晚數／人數</th>
                        <th scope="col" className="is-num" style={{ width: 130 }}>
                          待收尾款
                        </th>
                        <th scope="col" className="no-print" style={{ width: 168 }}>
                          操作
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeGuestList.map((booking) => {
                        const roomCodes = formatRoomCodesCompact(
                          booking.roomIds,
                          rooms
                        );
                        const nights = getNightsCount(
                          booking.checkInDate,
                          booking.checkOutDate
                        );
                        const balance = getBalanceDue(booking);
                        const displayStatus = getBookingDisplayStatus(
                          booking,
                          todayISO
                        );
                        const isReturning = returningPhoneSet.has(
                          booking.guestPhone.replace(/\D/g, '')
                        );
                        const telHref = `tel:${sanitizePhoneForTel(booking.guestPhone)}`;
                        const isBusy = busyBookingId === booking.id;
                        const srcKey = booking.bookingSource || 'phone';
                        const showQuickCheckIn =
                          activeTab === 'arrivals' &&
                          booking.status === 'confirmed';
                        const showQuickCheckOut =
                          activeTab === 'departures' &&
                          booking.status === 'checked_in';

                        return (
                          <tr
                            key={booking.id}
                            className={`is-clickable preno-tr-tone-${displayStatus.rowTone}`}
                            onClick={() => onInspectBooking(booking)}
                          >
                            <td>
                              <span
                                className={`preno-native-status-text is-display-${displayStatus.key}`}
                              >
                                {displayStatus.label}
                              </span>
                            </td>
                            <td className="preno-td-room">{roomCodes}</td>
                            <th scope="row">
                              <div className="preno-td-guest">
                                <span className="preno-td-guest-name preno-link-text">
                                  {isReturning && (
                                    <Star
                                      size={13}
                                      fill="#F39C12"
                                      color="#F39C12"
                                      aria-hidden="true"
                                    />
                                  )}
                                  {booking.guestName}
                                </span>
                              </div>
                              <div className="preno-td-sub tabular-nums">
                                {booking.guestPhone}
                                {booking.notes ? ` · ${booking.notes}` : ''}
                              </div>
                            </th>
                            <td className="preno-td-muted">
                              {BOOKING_SOURCE_SHORT_LABELS[srcKey]}
                            </td>
                            <td className="tabular-nums preno-td-muted">
                              {nights}晚 · {booking.adults}大
                              {booking.children > 0
                                ? `${booking.children}小`
                                : ''}
                            </td>
                            <td className="is-num tabular-nums">
                              {displayStatus.key === 'overdue' ? (
                                <span className="money-danger">
                                  逾期 ${booking.totalAmount.toLocaleString()}
                                </span>
                              ) : balance > 0 ? (
                                <span className="preno-td-strong">
                                  ${balance.toLocaleString()}
                                </span>
                              ) : (
                                <span className="preno-td-muted">$0</span>
                              )}
                            </td>
                            <td
                              className="no-print"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="preno-td-actions">
                                {showQuickCheckIn && (
                                  <button
                                    type="button"
                                    className="btn btn-success btn-sm"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleQuickAction(
                                        booking.id,
                                        'checked_in'
                                      )
                                    }
                                  >
                                    <LogIn size={14} aria-hidden="true" />
                                    辦理入住
                                  </button>
                                )}
                                {showQuickCheckOut && (
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleQuickAction(
                                        booking.id,
                                        'checked_out'
                                      )
                                    }
                                  >
                                    <LogOut size={14} aria-hidden="true" />
                                    辦理退房
                                  </button>
                                )}
                                <a
                                  href={telHref}
                                  className="preno-call-icon-btn"
                                  aria-label={`致電 ${booking.guestName}`}
                                >
                                  <Phone size={15} />
                                </a>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Mobile: Clean Native Flat List */}
              <div className="preno-native-surface mobile-only-stack">
                <div className="preno-list-section-header">
                  <span>{tabHeading}</span>
                  <span className="preno-list-section-count tabular-nums">
                    {activeGuestList.length} 筆
                  </span>
                </div>

                <div className="preno-flat-list">
                  {activeGuestList.map((booking) => {
                    const roomCodes = formatRoomCodesCompact(
                      booking.roomIds,
                      rooms
                    );
                    const nights = getNightsCount(
                      booking.checkInDate,
                      booking.checkOutDate
                    );
                    const balance = getBalanceDue(booking);
                    const displayStatus = getBookingDisplayStatus(
                      booking,
                      todayISO
                    );
                    const isReturning = returningPhoneSet.has(
                      booking.guestPhone.replace(/\D/g, '')
                    );
                    const telHref = `tel:${sanitizePhoneForTel(booking.guestPhone)}`;
                    const isBusy = busyBookingId === booking.id;
                    const showQuickCheckIn =
                      activeTab === 'arrivals' &&
                      booking.status === 'confirmed';
                    const showQuickCheckOut =
                      activeTab === 'departures' &&
                      booking.status === 'checked_in';

                    return (
                      <div
                        key={booking.id}
                        className="preno-flat-row preno-guest-row preno-today-guest-row"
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
                        <div className="preno-today-row-top">
                          <div className="preno-row-main">
                            <div>
                              <div className="preno-row-line1">
                                {isReturning && (
                                  <Star
                                    size={13}
                                    fill="#F39C12"
                                    color="#F39C12"
                                    style={{ flexShrink: 0 }}
                                  />
                                )}
                                <span className="preno-guest-name preno-link-text">
                                  {booking.guestName}
                                </span>
                                <span
                                  className={`preno-native-status-text is-display-${displayStatus.key}`}
                                >
                                  {displayStatus.label}
                                </span>
                              </div>
                              <div className="preno-row-line2 tabular-nums">
                                <span>{roomCodes}</span>
                                <span>
                                  · {nights}晚 · {booking.adults}大
                                  {booking.children > 0
                                    ? `${booking.children}小`
                                    : ''}
                                </span>
                                {booking.notes && (
                                  <span className="preno-row-note-snippet">
                                    · {booking.notes}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="preno-row-money preno-today-row-money tabular-nums">
                            {displayStatus.key === 'overdue' ? (
                              <span className="money-danger">
                                逾期 ${booking.totalAmount.toLocaleString()}
                              </span>
                            ) : balance > 0 ? (
                              <span className="money-warn">
                                尾款 ${balance.toLocaleString()}
                              </span>
                            ) : (
                              <span className="money-paid">已付清</span>
                            )}
                          </div>
                        </div>

                        <div className="preno-row-right preno-today-row-actions">
                          {showQuickCheckIn && (
                            <button
                              type="button"
                              className="btn btn-success btn-sm no-print"
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleQuickAction(booking.id, 'checked_in');
                              }}
                            >
                              <LogIn size={14} aria-hidden="true" />
                              辦理入住
                            </button>
                          )}

                          {showQuickCheckOut && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm no-print"
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleQuickAction(
                                  booking.id,
                                  'checked_out'
                                );
                              }}
                            >
                              <LogOut size={14} aria-hidden="true" />
                              辦理退房
                            </button>
                          )}

                          <a
                            href={telHref}
                            className="preno-call-icon-btn no-print"
                            aria-label={`致電 ${booking.guestName}`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Phone size={15} />
                            <span className="mobile-only-inline">致電</span>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
