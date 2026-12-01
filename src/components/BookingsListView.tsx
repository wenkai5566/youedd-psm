import { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Calendar,
  ChevronRight,
  Download,
  Lock,
  Phone,
  Printer,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import {
  BOOKING_SOURCE_LABELS,
  BOOKING_SOURCE_ORDER,
  WEEKDAY_ZH,
} from '../constants/labels';
import {
  bookingMatchesDateFilter,
  bookingMatchesSearchQuery,
  buildBookingsCsv,
  downloadCsvFile,
  formatCurrencyTWD,
  formatStayRangeZh,
  getBalanceDue,
  getBookingDisplayStatus,
  getDepositTrackingState,
  getNightsCount,
  getTodayISO,
  sanitizePhoneForTel,
} from '../domain/bookingLogic';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import type { Booking, BookingSource, Room } from '../types/domain';

interface BookingsListViewProps {
  rooms: Room[];
  bookings: Booking[];
  onInspectBooking: (booking: Booking) => void;
  onNotify?: (message: string) => void;
}

type ListTab = 'active' | 'unpaid' | 'balance_due' | 'cancelled';
type TimeScope = 'upcoming' | 'past' | 'all';
type SortKey = 'guestName' | 'checkInDate' | 'status' | 'totalAmount' | 'balance';
type SortDir = 'ascending' | 'descending';

const LIST_TAB_ORDER: ListTab[] = [
  'active',
  'unpaid',
  'balance_due',
  'cancelled',
];

const zhCollator = new Intl.Collator('zh-Hant-TW', {
  numeric: true,
  sensitivity: 'base',
});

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
  onInspectBooking,
  onNotify,
}: BookingsListViewProps) {
  const todayISO = getTodayISO();
  const [searchText, setSearchText] = useState('');
  const [activeTab, setActiveTab] = useState<ListTab>('active');
  const [timeScope, setTimeScope] = useState<TimeScope>('upcoming');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [sourceFilter, setSourceFilter] = useState<'all' | BookingSource>('all');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  /* Preno Sortable Table state */
  const [sortKey, setSortKey] = useState<SortKey>('checkInDate');
  const [sortDir, setSortDir] = useState<SortDir>('ascending');
  const [sortStatusText, setSortStatusText] = useState('');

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
          if (activeTab === 'unpaid') {
            const dep = getDepositTrackingState(b, todayISO);
            if (dep !== 'deposit_overdue' && dep !== 'awaiting_deposit') {
              return false;
            }
          } else if (activeTab === 'balance_due') {
            if (getDepositTrackingState(b, todayISO) !== 'deposit_paid') {
              return false;
            }
          }
        }

        if (sourceFilter !== 'all' && (b.bookingSource || 'line') !== sourceFilter) {
          return false;
        }

        if (applyTimeScope) {
          if (timeScope === 'upcoming' && b.checkOutDate < todayISO) {
            return false;
          }
          if (timeScope === 'past' && b.checkOutDate >= todayISO) {
            return false;
          }
        }

        if (selectedDate && !bookingMatchesDateFilter(b, selectedDate)) {
          return false;
        }
        if (selectedMonth && !b.checkInDate.startsWith(selectedMonth)) {
          return false;
        }

        return bookingMatchesSearchQuery(b, searchText, roomMap);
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
    sourceFilter,
    applyTimeScope,
    timeScope,
    selectedMonth,
    selectedDate,
    searchText,
    roomMap,
    todayISO,
  ]);

  const sortedForTable = useMemo(() => {
    const factor = sortDir === 'ascending' ? 1 : -1;
    return filtered.slice().sort((a, b) => {
      if (sortKey === 'guestName') {
        return factor * zhCollator.compare(a.guestName, b.guestName);
      }
      if (sortKey === 'checkInDate') {
        return factor * a.checkInDate.localeCompare(b.checkInDate);
      }
      if (sortKey === 'status') {
        const aLabel = getBookingDisplayStatus(a, todayISO).label;
        const bLabel = getBookingDisplayStatus(b, todayISO).label;
        return factor * zhCollator.compare(aLabel, bLabel);
      }
      if (sortKey === 'totalAmount') {
        return factor * (a.totalAmount - b.totalAmount);
      }
      return factor * (getBalanceDue(a) - getBalanceDue(b));
    });
  }, [filtered, sortKey, sortDir, todayISO]);

  const handleSort = (key: SortKey, label: string) => {
    const nextDir: SortDir =
      sortKey === key && sortDir === 'ascending' ? 'descending' : 'ascending';
    setSortKey(key);
    setSortDir(nextDir);
    setSortStatusText(
      `已依${label}${nextDir === 'ascending' ? '升冪' : '降冪'}排序，共 ${filtered.length} 筆`
    );
  };

  /* Group bookings by check-in year-month for mobile cards */
  const groupedByMonth = useMemo(() => {
    const groups: Array<{ monthKey: string; items: Booking[] }> = [];
    const byKey = new Map<string, Booking[]>();
    for (const b of filtered) {
      const key = b.checkInDate.slice(0, 7);
      let list = byKey.get(key);
      if (!list) {
        list = [];
        byKey.set(key, list);
        groups.push({ monthKey: key, items: list });
      }
      list.push(b);
    }
    return groups;
  }, [filtered]);

  const clearDateFilters = () => {
    setSelectedMonth('');
    setSelectedDate('');
    setSourceFilter('all');
  };

  const handleExportCsv = () => {
    const csv = buildBookingsCsv(sortedForTable, rooms);
    downloadCsvFile(`侑德訂單清單_${todayISO}.csv`, csv);
    onNotify?.(`已匯出 ${sortedForTable.length} 筆訂單 CSV（Excel 相容格式）`);
  };

  const filteredRevenueSum = useMemo(
    () =>
      filtered
        .filter((b) => b.status !== 'cancelled')
        .reduce((sum, b) => sum + b.totalAmount, 0),
    [filtered]
  );

  const activeFilterCount =
    (selectedMonth ? 1 : 0) +
    (selectedDate ? 1 : 0) +
    (sourceFilter !== 'all' ? 1 : 0) +
    (showTimeScopeChips && timeScope !== 'upcoming' ? 1 : 0);

  return (
    <section className="preno-page" aria-label="訂單列表">
      <div className="sr-only" role="status" aria-live="polite">
        {sortStatusText}
      </div>

      {/* Top Search & Export Toolbar */}
      <div className="preno-topbar preno-bookings-topbar no-print">
        <div className="preno-topbar-left" style={{ flex: 1 }}>
          <div className="preno-search-box" style={{ flex: 1, maxWidth: 420 }}>
            <Search size={15} className="preno-search-icon" />
            <input
              id="input-bookings-search"
              name="bookingSearch"
              type="search"
              autoComplete="off"
              className="preno-search-input"
              placeholder="搜尋姓名、電話、房號、後四碼或日期…"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
            {searchText && (
              <button
                type="button"
                className="preno-search-clear"
                aria-label="清除搜尋"
                onClick={() => setSearchText('')}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <span className="preno-bookings-sum-pill tabular-nums desktop-only-inline">
            符合 {filtered.length} 筆｜房費合計 {formatCurrencyTWD(filteredRevenueSum)}
          </span>
        </div>

        <div className="preno-topbar-right">
          <button
            id="btn-bookings-mobile-filters"
            type="button"
            aria-expanded={mobileFiltersOpen}
            className={`mobile-filter-toggle-btn ${
              mobileFiltersOpen || activeFilterCount > 0 ? 'active' : ''
            }`}
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>篩選</span>
            {activeFilterCount > 0 && (
              <span className="mobile-filter-badge tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>

          <button
            id="btn-bookings-export-csv"
            type="button"
            className="btn btn-secondary btn-sm desktop-only-flex"
            onClick={handleExportCsv}
          >
            <Download size={14} />
            匯出 CSV
          </button>
          <button
            id="btn-bookings-print"
            type="button"
            className="btn btn-secondary btn-sm desktop-only-flex"
            onClick={() => window.print()}
          >
            <Printer size={14} />
            列印名單
          </button>
        </div>
      </div>

      {/* 4 Non-overlapping Status Tabs */}
      <div className="preno-underline-tabs no-print" role="tablist" aria-label="訂單篩選">
        {(
          [
            { id: 'active', label: '全部', count: counts.active, danger: false },
            {
              id: 'unpaid',
              label: '未付訂',
              count: counts.unpaid,
              danger: counts.overdue > 0,
            },
            {
              id: 'balance_due',
              label: '有尾款',
              count: counts.balanceDue,
              danger: false,
            },
            {
              id: 'cancelled',
              label: '已取消',
              count: counts.cancelled,
              danger: false,
            },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`tab-bookings-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`preno-tab-btn ${isActive ? 'active' : ''}`}
              onClick={() => handleSelectTab(tab.id)}
            >
              <span>{tab.label}</span>
              <span
                className={`preno-tab-count tabular-nums ${
                  tab.danger && tab.count > 0 ? 'is-danger' : ''
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Secondary Time Scope + Month + Date + Source Filter Bar (Desktop always open; Mobile collapsible) */}
      <div
        className={`preno-bookings-filterbar no-print ${
          mobileFiltersOpen ? 'is-mobile-open' : ''
        }`}
        aria-label="日期與來源快速篩選"
      >
        {showTimeScopeChips && (
          <div className="preno-scope-chips" role="group" aria-label="時間範圍">
            {(
              [
                { id: 'upcoming', label: '近期與未來' },
                { id: 'past', label: '歷史紀錄' },
                { id: 'all', label: '全部期間' },
              ] as const
            ).map((opt) => {
              const active = applyTimeScope && timeScope === opt.id;
              return (
                <button
                  key={opt.id}
                  id={`btn-bookings-scope-${opt.id}`}
                  type="button"
                  className={`preno-filter-pill ${active ? 'active' : ''}`}
                  onClick={() => {
                    setTimeScope(opt.id);
                    setSelectedMonth('');
                    setSelectedDate('');
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="preno-date-filter-controls">
          <select
            id="select-bookings-month"
            aria-label="依月份篩選"
            className="preno-month-select tabular-nums"
            value={selectedMonth}
            onChange={(e) => {
              setSelectedMonth(e.target.value);
              if (e.target.value) setSelectedDate('');
            }}
          >
            <option value="">所有月份</option>
            {availableMonths.map((mk) => (
              <option key={mk} value={mk}>
                {formatMonthTitleZh(mk)}
              </option>
            ))}
          </select>

          <select
            id="select-bookings-source"
            aria-label="依訂房來源篩選"
            className="preno-month-select"
            value={sourceFilter}
            onChange={(e) =>
              setSourceFilter(e.target.value as 'all' | BookingSource)
            }
          >
            <option value="all">所有來源</option>
            {BOOKING_SOURCE_ORDER.map((src) => (
              <option key={src} value={src}>
                {BOOKING_SOURCE_LABELS[src]}
              </option>
            ))}
          </select>

          <label
            className={`preno-date-filter-btn ${selectedDate ? 'active' : ''}`}
            title="查詢該日期入住或當晚在館的訂單"
          >
            <Calendar size={13} aria-hidden="true" />
            <span className="tabular-nums">
              {selectedDate ? selectedDate.replace(/-/g, '/') : '查指定日'}
            </span>
            <input
              id="input-bookings-date"
              type="date"
              aria-label="依指定日期篩選"
              className="preno-date-filter-native"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                if (e.target.value) setSelectedMonth('');
              }}
            />
          </label>

          {(selectedMonth || selectedDate || sourceFilter !== 'all') && (
            <button
              id="btn-bookings-clear-date"
              type="button"
              className="preno-date-clear-btn"
              aria-label="清除篩選"
              onClick={clearDateFilters}
            >
              <X size={13} />
              <span>清除</span>
            </button>
          )}
        </div>

        <div className="mobile-filter-footer-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleExportCsv}
          >
            <Download size={14} />
            匯出 CSV
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setMobileFiltersOpen(false)}
          >
            完成
          </button>
        </div>
      </div>

      {/* Print Header */}
      <div className="print-only-header">
        <h1>侑德心悅・侑德園｜訂房名單</h1>
        <p>
          列印日期：{todayISO}｜共 {sortedForTable.length} 筆｜房費合計{' '}
          {formatCurrencyTWD(filteredRevenueSum)}
        </p>
      </div>

      {/* Content Area */}
      <div
        className={`preno-page-scroll swiss-page-body ${listSwipe.slideClassName}`}
        style={listSwipe.dragStyle}
        {...listSwipe.swipeHandlers}
      >
        {filtered.length === 0 ? (
          <div className="swiss-surface-card">
            <div className="preno-empty-list">
              <span>沒有符合條件的訂房紀錄</span>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop: Authentic Preno Sortable Business Data Table */}
            <section className="swiss-surface-card preno-bookings-table-card desktop-only-block">
              <div
                className="preno-table-scroll"
                role="region"
                aria-labelledby="bookings-table-caption"
                tabIndex={0}
              >
                <table className="preno-data-table preno-bookings-table">
                  <caption id="bookings-table-caption" className="sr-only">
                    訂房紀錄商務表格
                  </caption>
                  <thead>
                    <tr>
                      <th
                        scope="col"
                        aria-sort={sortKey === 'guestName' ? sortDir : undefined}
                      >
                        <button
                          type="button"
                          className="preno-th-sort-btn"
                          onClick={() => handleSort('guestName', '旅客姓名')}
                        >
                          <span>旅客與來源</span>
                          <ArrowDownUp size={12} aria-hidden="true" className="preno-sort-icon" />
                        </button>
                      </th>
                      <th scope="col">入住房號</th>
                      <th
                        scope="col"
                        aria-sort={sortKey === 'checkInDate' ? sortDir : undefined}
                      >
                        <button
                          type="button"
                          className="preno-th-sort-btn"
                          onClick={() => handleSort('checkInDate', '入住日期')}
                        >
                          <span>入退日期</span>
                          <ArrowDownUp size={12} aria-hidden="true" className="preno-sort-icon" />
                        </button>
                      </th>
                      <th scope="col">晚數／人數</th>
                      <th
                        scope="col"
                        aria-sort={sortKey === 'status' ? sortDir : undefined}
                      >
                        <button
                          type="button"
                          className="preno-th-sort-btn"
                          onClick={() => handleSort('status', '狀態')}
                        >
                          <span>狀態</span>
                          <ArrowDownUp size={12} aria-hidden="true" className="preno-sort-icon" />
                        </button>
                      </th>
                      <th
                        scope="col"
                        className="is-num"
                        aria-sort={sortKey === 'totalAmount' ? sortDir : undefined}
                      >
                        <button
                          type="button"
                          className="preno-th-sort-btn is-num"
                          onClick={() => handleSort('totalAmount', '房費總額')}
                        >
                          <span>房費總額</span>
                          <ArrowDownUp size={12} aria-hidden="true" className="preno-sort-icon" />
                        </button>
                      </th>
                      <th
                        scope="col"
                        className="is-num"
                        aria-sort={sortKey === 'balance' ? sortDir : undefined}
                      >
                        <button
                          type="button"
                          className="preno-th-sort-btn is-num"
                          onClick={() => handleSort('balance', '收款狀態')}
                        >
                          <span>收款／尾款</span>
                          <ArrowDownUp size={12} aria-hidden="true" className="preno-sort-icon" />
                        </button>
                      </th>
                      <th scope="col" className="no-print" style={{ width: 64 }}>
                        聯絡
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedForTable.map((booking) => {
                      const roomCodes = booking.roomIds
                        .map((id) => roomMap.get(id)?.code || id)
                        .join(', ');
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

                      return (
                        <tr
                          key={booking.id}
                          className={`is-clickable preno-tr-tone-${displayStatus.rowTone}`}
                          onClick={() => onInspectBooking(booking)}
                        >
                          <th scope="row">
                            <div className="preno-td-guest">
                              <span className="preno-td-guest-name">
                                {isReturning && (
                                  <Star
                                    size={12}
                                    fill="#F39C12"
                                    color="#F39C12"
                                    aria-hidden="true"
                                  />
                                )}
                                {booking.guestName}
                                {booking.roomLocked && (
                                  <Lock
                                    size={11}
                                    color="var(--ink-muted)"
                                    aria-label="已鎖定房號"
                                  />
                                )}
                              </span>
                              <span className="preno-source-chip">
                                {BOOKING_SOURCE_LABELS[booking.bookingSource || 'line']}
                              </span>
                            </div>
                            <div className="preno-td-sub tabular-nums">
                              {booking.guestPhone}
                              {booking.notes ? ` · ${booking.notes}` : ''}
                            </div>
                          </th>
                          <td>
                            <span className="preno-room-chip">{roomCodes}</span>
                          </td>
                          <td className="tabular-nums">
                            {formatStayRangeZh(
                              booking.checkInDate,
                              booking.checkOutDate,
                              WEEKDAY_ZH
                            )}
                          </td>
                          <td className="tabular-nums preno-td-muted">
                            {nights}晚 · {booking.adults}大
                            {booking.children > 0 ? `${booking.children}小` : ''}
                          </td>
                          <td>
                            <span
                              className={`preno-mini-state is-display-${displayStatus.key}`}
                            >
                              {displayStatus.label}
                            </span>
                          </td>
                          <td className="is-num tabular-nums preno-td-strong">
                            ${booking.totalAmount.toLocaleString()}
                          </td>
                          <td className="is-num tabular-nums">
                            {displayStatus.key === 'overdue' ? (
                              <span className="money-danger">
                                期限 {formatDueDateCompact(booking.depositDueDate, todayISO)}
                              </span>
                            ) : displayStatus.key === 'awaiting' ? (
                              <span className="money-warn">
                                待訂 {formatDueDateCompact(booking.depositDueDate, todayISO)}
                              </span>
                            ) : balance > 0 ? (
                              <span className="money-warn">
                                尾款 ${balance.toLocaleString()}
                              </span>
                            ) : (
                              <span className="money-paid">已付清</span>
                            )}
                          </td>
                          <td
                            className="no-print"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <a
                              href={telHref}
                              className="preno-call-icon-btn"
                              aria-label={`致電 ${booking.guestName}`}
                            >
                              <Phone size={14} />
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Mobile: Clean Month-Grouped Card List */}
            <div className="preno-bookings-groups mobile-only-stack">
              {groupedByMonth.map((group) => (
                <section
                  key={group.monthKey}
                  className="swiss-surface-card preno-bookings-month-group"
                  aria-label={formatMonthTitleZh(group.monthKey)}
                >
                  <div className="preno-list-section-header">
                    <span className="tabular-nums">
                      {formatMonthTitleZh(group.monthKey)}
                    </span>
                    <span className="preno-list-section-count tabular-nums">
                      {group.items.length} 筆
                    </span>
                  </div>

                  <div className="preno-flat-list">
                    {group.items.map((booking) => {
                      const roomCodes = booking.roomIds
                        .map((id) => roomMap.get(id)?.code || id)
                        .join(', ');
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

                      return (
                        <div
                          key={booking.id}
                          className={`preno-flat-row preno-guest-row preno-booking-row swiss-accent-row ${displayStatus.dotClass}`}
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
                          <div className="preno-row-main">
                            <div className="preno-booking-row-body">
                              <div className="preno-row-line1">
                                {isReturning && (
                                  <Star
                                    size={13}
                                    fill="#F39C12"
                                    color="#F39C12"
                                    style={{ flexShrink: 0 }}
                                  />
                                )}
                                <span className="preno-guest-name">
                                  {booking.guestName}
                                </span>
                                <span
                                  className={`preno-mini-state is-display-${displayStatus.key}`}
                                >
                                  {displayStatus.label}
                                </span>
                              </div>
                              <div className="preno-booking-dates-line tabular-nums">
                                {formatStayRangeZh(
                                  booking.checkInDate,
                                  booking.checkOutDate,
                                  WEEKDAY_ZH
                                )}
                              </div>
                              <div className="preno-row-line2 tabular-nums">
                                <span className="preno-room-chip">
                                  {roomCodes}
                                </span>
                                <span>
                                  {nights}晚・{booking.adults}大
                                  {booking.children > 0
                                    ? `${booking.children}小`
                                    : ''}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="preno-row-right">
                            <div className="preno-row-money tabular-nums">
                              <div className="money-total">
                                ${booking.totalAmount.toLocaleString()}
                              </div>
                              {displayStatus.key === 'overdue' ? (
                                <div className="money-sub money-danger">
                                  期限{' '}
                                  {formatDueDateCompact(
                                    booking.depositDueDate,
                                    todayISO
                                  )}
                                </div>
                              ) : displayStatus.key === 'awaiting' ? (
                                <div className="money-sub money-warn">
                                  待訂{' '}
                                  {formatDueDateCompact(
                                    booking.depositDueDate,
                                    todayISO
                                  )}
                                </div>
                              ) : balance > 0 ? (
                                <div className="money-sub money-warn">
                                  尾款 ${balance.toLocaleString()}
                                </div>
                              ) : (
                                <div className="money-sub money-paid">已付清</div>
                              )}
                            </div>

                            <a
                              href={telHref}
                              className="preno-call-icon-btn"
                              aria-label={`致電 ${booking.guestName}`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Phone size={15} />
                            </a>

                            <ChevronRight
                              size={16}
                              className="preno-row-chevron"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
