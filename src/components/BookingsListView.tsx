import { useMemo, useState } from 'react';
import { ChevronRight, Phone, Plus, Search, Star } from 'lucide-react';
import { WEEKDAY_ZH } from '../constants/labels';
import {
  formatShortDateZh,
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

const LIST_TAB_ORDER: ListTab[] = [
  'active',
  'unpaid',
  'balance_due',
  'cancelled',
];

export function BookingsListView({
  rooms,
  bookings,
  onCreateBooking,
  onInspectBooking,
}: BookingsListViewProps) {
  const todayISO = getTodayISO();
  const [searchText, setSearchText] = useState('');
  const [activeTab, setActiveTab] = useState<ListTab>('active');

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

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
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

        if (q) {
          const roomCodes = b.roomIds
            .map((rid) => roomMap.get(rid)?.name.toLowerCase() || '')
            .join(' ');
          const hit =
            b.guestName.toLowerCase().includes(q) ||
            b.guestPhone.toLowerCase().includes(q) ||
            b.notes.toLowerCase().includes(q) ||
            (b.transferLastFour || '').toLowerCase().includes(q) ||
            roomCodes.includes(q);
          if (!hit) return false;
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
        return a.checkInDate.localeCompare(b.checkInDate);
      });
  }, [bookings, activeTab, searchText, roomMap, todayISO]);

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
            aria-label="搜尋旅客姓名、電話、房號或後四碼"
            className="input preno-search-input"
            placeholder="搜尋旅客姓名、電話、房號或後四碼…"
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

      <div
        className="preno-page-scroll swiss-page-body swipe-stage"
        {...listSwipe.swipeHandlers}
      >
        <div
          key={`${activeTab}-${listSwipe.slideTick}`}
          className={listSwipe.slideClassName}
          style={listSwipe.dragStyle}
        >
          {filtered.length === 0 ? (
            <div className="preno-empty swiss-surface-card">
              <div className="preno-empty-title">找不到符合條件的訂單</div>
            </div>
          ) : (
            <div className="preno-flat-list swiss-surface-card">
              {filtered.map((booking) => {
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
                          <span>
                            {formatShortDateZh(booking.checkInDate, WEEKDAY_ZH)} →{' '}
                            {formatShortDateZh(booking.checkOutDate, WEEKDAY_ZH)}・
                            {nights}晚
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
                            {booking.adults}大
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
                              displayStatus.key === 'overdue'
                                ? 'is-overdue'
                                : 'is-amber'
                            }`}
                          >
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
