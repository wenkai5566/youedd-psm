import { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronRight,
  Phone,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import { WEEKDAY_ZH } from '../constants/labels';
import {
  bookingMatchesDateFilter,
  bookingMatchesSearchQuery,
  formatStayRangeZh,
  getBalanceDue,
  getBookingDisplayStatus,
  getDepositTrackingState,
  getNightsCount,
  getTodayISO,
  sanitizePhoneForTel,
} from '../domain/bookingLogic';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import type { Booking, Room } from '../types/domain';

interface BookingsListViewProps {
  rooms: Room[];
  bookings: Booking[];
  onCreateBooking: () => void;
  onInspectBooking: (booking: Booking) => void;
}

type ListTab = 'active' | 'unpaid' | 'balance_due' | 'cancelled';
type TimeScope = 'upcoming' | 'past' | 'all';

const LIST_TAB_ORDER: ListTab[] = [
  'active',
  'unpaid',
  'balance_due',
  'cancelled',
];

function formatMonthTitleZh(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  if (!y || !m) return monthKey;
  return `${y} 年 ${Number(m)} 月`;
}

function formatDueDateCompact(dueDateISO: string, todayISO: string): string {
  const [y, m, d] = dueDateISO.split('-');
  if (!y || !m || !d) return dueDateISO;
  if (y !== todayISO.slice(0, 4)) {
    return `${y}/${Number(m)}/${Number(d)}`;
  }
  return `${Number(m)}/${Number(d)}`;
}

export function BookingsListView({
  rooms,
  bookings,
  onCreateBooking,
  onInspectBooking,
}: BookingsListViewProps) {
  const todayISO = getTodayISO();
  const [searchText, setSearchText] = useState('');
  const [activeTab, setActiveTab] = useState<ListTab>('active');
  const [timeScope, setTimeScope] = useState<TimeScope>('upcoming');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>('');

  const listSwipe = useSwipeGesture({
    onSwipeLeft: () =>
      setActiveTab((prev) => {
        const idx = LIST_TAB_ORDER.indexOf(prev);
        return LIST_TAB_ORDER[Math.min(LIST_TAB_ORDER.length - 1, idx + 1)];
      }),
    onSwipeRight: () =>
      setActiveTab((prev) => {
        const idx = LIST_TAB_ORDER.indexOf(prev);
        return LIST_TAB_ORDER[Math.max(0, idx - 1)];
      }),
  });

  const handleSelectTab = (nextTab: ListTab) => {
    const curIdx = LIST_TAB_ORDER.indexOf(activeTab);
    const nextIdx = LIST_TAB_ORDER.indexOf(nextTab);
    if (nextIdx !== curIdx) {
      listSwipe.triggerSlide(nextIdx > curIdx ? 'next' : 'prev');
    }
    setActiveTab(nextTab);
  };

  const roomMap = useMemo(
    () => new Map(rooms.map((r) => [r.id, r])),
    [rooms]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const b of bookings) {
      const mk = b.checkInDate.slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(mk)) {
        set.add(mk);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [bookings]);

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

  const counts = useMemo(() => {
    let active = 0;
    let unpaid = 0;
    let overdue = 0;
    let balanceDue = 0;
    let cancelled = 0;

    for (const b of bookings) {
      if (b.status === 'cancelled') {
        cancelled += 1;
        continue;
      }
      active += 1;
      const dep = getDepositTrackingState(b, todayISO);
      if (dep === 'deposit_overdue') {
        unpaid += 1;
        overdue += 1;
      } else if (dep === 'awaiting_deposit') {
        unpaid += 1;
      } else if (dep === 'deposit_paid') {
        balanceDue += 1;
      }
    }

    return { active, unpaid, overdue, balanceDue, cancelled };
  }, [bookings, todayISO]);

  const hasExplicitDateOrSearch = Boolean(
    searchText.trim() || selectedMonth || selectedDate
  );
  const showTimeScopeChips =
    activeTab === 'active' || activeTab === 'cancelled';
  const applyTimeScope = showTimeScopeChips && !hasExplicitDateOrSearch;

  const filtered = useMemo(() => {
    return bookings
      .filter((b) => {
        if (activeTab === 'cancelled') {
          if (b.status !== 'cancelled') return false;
        } else {
          if (b.status === 'cancelled') return false;
          const dep = getDepositTrackingState(b, todayISO);
          if (
            activeTab === 'unpaid' &&
            dep !== 'deposit_overdue' &&
            dep !== 'awaiting_deposit'
          ) {
            return false;
          }
          if (activeTab === 'balance_due' && dep !== 'deposit_paid') {
            return false;
          }
        }

        if (selectedDate) {
          if (!bookingMatchesDateFilter(b, selectedDate)) return false;
        } else if (selectedMonth) {
          const checkInMonth = b.checkInDate.slice(0, 7);
          const checkOutMonth = b.checkOutDate.slice(0, 7);
          if (
            checkInMonth !== selectedMonth &&
            !(checkInMonth < selectedMonth && checkOutMonth >= selectedMonth)
          ) {
            return false;
          }
        } else if (applyTimeScope) {
          if (timeScope === 'upcoming' && b.checkOutDate < todayISO) {
            return false;
          }
          if (timeScope === 'past' && b.checkOutDate >= todayISO) {
            return false;
          }
        }

        if (searchText.trim()) {
          if (!bookingMatchesSearchQuery(b, searchText, roomMap)) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        if (activeTab === 'unpaid') {
          const aOver =
            getDepositTrackingState(a, todayISO) === 'deposit_overdue' ? 0 : 1;
          const bOver =
            getDepositTrackingState(b, todayISO) === 'deposit_overdue' ? 0 : 1;
          if (aOver !== bOver) return aOver - bOver;
          return a.depositDueDate.localeCompare(b.depositDueDate);
        }
        if (applyTimeScope && timeScope === 'past') {
          return b.checkInDate.localeCompare(a.checkInDate);
        }
        return a.checkInDate.localeCompare(b.checkInDate);
      });
  }, [
    bookings,
    activeTab,
    selectedDate,
    selectedMonth,
    applyTimeScope,
    timeScope,
    searchText,
    roomMap,
    todayISO,
  ]);

  const monthGroups = useMemo(() => {
    if (activeTab === 'unpaid') return null;
    const groups: Array<{ monthKey: string; title: string; items: Booking[] }> =
      [];
    const map = new Map<
      string,
      { monthKey: string; title: string; items: Booking[] }
    >();
    for (const b of filtered) {
      const mk = b.checkInDate.slice(0, 7);
      let entry = map.get(mk);
      if (!entry) {
        entry = { monthKey: mk, title: formatMonthTitleZh(mk), items: [] };
        map.set(mk, entry);
        groups.push(entry);
      }
      entry.items.push(b);
    }
    return groups;
  }, [activeTab, filtered]);

  const clearDateFilters = () => {
    setSelectedMonth('');
    setSelectedDate('');
  };

  const renderBookingRow = (booking: Booking) => {
    const roomCodes = booking.roomIds.map(
      (rid) => roomMap.get(rid)?.code || rid
    );
    const nights = getNightsCount(booking.checkInDate, booking.checkOutDate);
    const balance = getBalanceDue(booking);
    const displayStatus = getBookingDisplayStatus(booking, todayISO);
    const isReturning = returningPhoneSet.has(
      booking.guestPhone.replace(/\D/g, '')
    );
    const telHref = `tel:${sanitizePhoneForTel(booking.guestPhone)}`;

    return (
      <div
        key={booking.id}
        className={`preno-flat-row preno-guest-row swiss-accent-row ${displayStatus.dotClass}`}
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
              <strong className="preno-guest-name">{booking.guestName}</strong>
              <span className={`preno-mini-state state-${displayStatus.key}`}>
                {displayStatus.label}
              </span>
            </div>

            <div className="preno-row-sub tabular-nums">
              <span>
                {formatStayRangeZh(
                  booking.checkInDate,
                  booking.checkOutDate,
                  WEEKDAY_ZH
                )}
              </span>
            </div>
            <div className="preno-row-sub swiss-row-meta-line tabular-nums">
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
            <div
              style={{
                fontWeight: 700,
                fontSize: 15,
                color:
                  booking.status === 'cancelled'
                    ? 'var(--ink-muted)'
                    : undefined,
              }}
            >
              ${booking.totalAmount.toLocaleString()}
            </div>
            {booking.status === 'cancelled' ? null : displayStatus.key ===
                'overdue' || displayStatus.key === 'awaiting' ? (
              <span
                className={`preno-money ${
                  displayStatus.key === 'overdue' ? 'is-overdue' : 'is-amber'
                }`}
              >
                期限 {formatDueDateCompact(booking.depositDueDate, todayISO)}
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
  };

  return (
    <section className="preno-page" aria-label="訂單管理">
      <div className="preno-topbar">
        <div className="preno-search-field">
          <Search size={16} className="preno-search-icon" />
          <input
            id="input-bookings-search"
            name="bookingsSearch"
            type="search"
            autoComplete="off"
            aria-label="搜尋旅客姓名、電話、房號、後四碼或日期"
            className="input preno-search-input"
            placeholder="搜尋姓名、電話、房號、後四碼或日期…"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>

        <button
          id="btn-list-new-booking"
          type="button"
          className="btn btn-primary preno-topbar-cta desktop-only-flex"
          onClick={onCreateBooking}
        >
          <Plus size={15} />
          <span>新增訂房</span>
        </button>
      </div>

      <div className="preno-underline-tabs" role="tablist" aria-label="訂單分類">
        {(
          [
            { id: 'active', label: '全部', count: counts.active },
            {
              id: 'unpaid',
              label: '未付訂',
              count: counts.unpaid,
              alert: counts.overdue > 0,
            },
            { id: 'balance_due', label: '有尾款', count: counts.balanceDue },
            { id: 'cancelled', label: '已取消', count: counts.cancelled },
          ] as Array<{
            id: ListTab;
            label: string;
            count: number;
            alert?: boolean;
          }>
        ).map((tab) => (
          <button
            key={tab.id}
            id={`tab-bookings-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`preno-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => handleSelectTab(tab.id)}
          >
            <span>{tab.label}</span>
            <span
              className={`preno-tab-count tabular-nums ${
                tab.alert ? 'is-alert' : ''
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Compact Date / Month / Time-Scope Filter Bar */}
      <div className="preno-bookings-filterbar" data-no-swipe="true">
        {showTimeScopeChips ? (
          <div
            className="preno-cal-filters"
            role="tablist"
            aria-label="時間區間"
          >
            {(
              [
                { id: 'upcoming', label: '近期與未來' },
                { id: 'past', label: '歷史紀錄' },
                { id: 'all', label: '全部期間' },
              ] as Array<{ id: TimeScope; label: string }>
            ).map((opt) => {
              const isSelected = applyTimeScope && timeScope === opt.id;
              return (
                <button
                  key={opt.id}
                  id={`btn-scope-${opt.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`preno-cal-chip ${isSelected ? 'is-active' : ''}`}
                  onClick={() => {
                    clearDateFilters();
                    setTimeScope(opt.id);
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        ) : (
          <span className="preno-bookings-filter-hint tabular-nums">
            共 {filtered.length} 筆待處理（跨全年度）
          </span>
        )}

        <div className="preno-bookings-date-controls">
          <select
            id="select-bookings-month"
            aria-label="依月份篩選訂單"
            className={`select preno-month-select tabular-nums ${
              selectedMonth ? 'is-active' : ''
            }`}
            value={selectedMonth}
            onChange={(e) => {
              setSelectedDate('');
              setSelectedMonth(e.target.value);
            }}
          >
            <option value="">所有月份</option>
            {availableMonths.map((mk) => (
              <option key={mk} value={mk}>
                {formatMonthTitleZh(mk)}
              </option>
            ))}
          </select>

          <label
            className={`preno-date-filter-pill tabular-nums ${
              selectedDate ? 'is-active' : ''
            }`}
            aria-label="依指定日期篩選當晚在住訂單"
          >
            <Calendar size={13} style={{ flexShrink: 0 }} />
            <span>
              {selectedDate ? selectedDate.replace(/-/g, '/') : '查指定日'}
            </span>
            <input
              id="input-bookings-date"
              type="date"
              className="preno-mobile-month-input"
              value={selectedDate}
              onChange={(e) => {
                setSelectedMonth('');
                setSelectedDate(e.target.value);
              }}
            />
          </label>

          {(selectedMonth || selectedDate) && (
            <button
              id="btn-bookings-clear-date"
              type="button"
              className="preno-date-clear-btn"
              aria-label="清除日期篩選"
              onClick={clearDateFilters}
            >
              <X size={13} />
              <span>清除</span>
            </button>
          )}
        </div>
      </div>

      <div
        className="preno-page-scroll swiss-page-body swipe-stage"
        {...listSwipe.swipeHandlers}
      >
        <div
          key={`${activeTab}-${timeScope}-${selectedMonth}-${selectedDate}-${listSwipe.slideTick}`}
          className={listSwipe.slideClassName}
          style={listSwipe.dragStyle}
        >
          {filtered.length === 0 ? (
            <div className="preno-empty swiss-surface-card">
              <div className="preno-empty-title">找不到符合條件的訂單</div>
              {(selectedMonth || selectedDate || searchText.trim()) && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 10 }}
                  onClick={() => {
                    clearDateFilters();
                    setSearchText('');
                  }}
                >
                  重設所有篩選條件
                </button>
              )}
            </div>
          ) : monthGroups ? (
            <div className="preno-bookings-groups">
              {monthGroups.map((group) => (
                <section
                  key={group.monthKey}
                  className="preno-bookings-month-group swiss-surface-card"
                  aria-label={group.title}
                >
                  <div className="preno-list-section-header">
                    <span className="tabular-nums">{group.title}</span>
                    <span className="swiss-section-meta tabular-nums">
                      {group.items.length} 筆
                    </span>
                  </div>
                  <div className="preno-flat-list">
                    {group.items.map(renderBookingRow)}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div className="preno-flat-list swiss-surface-card">
              {filtered.map(renderBookingRow)}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
