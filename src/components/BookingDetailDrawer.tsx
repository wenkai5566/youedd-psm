import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  Edit3,
  History,
  Lock,
  LogIn,
  LogOut,
  Phone,
  Printer,
  RotateCcw,
  Star,
  Unlock,
} from 'lucide-react';
import {
  BOOKING_SOURCE_LABELS,
  DEFAULT_REMITTANCE_CONFIG,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_ORDER,
  WEEKDAY_ZH,
} from '../constants/labels';
import {
  buildConfirmationMessageZh,
  formatCurrencyTWD,
  formatRoomCodesCompact,
  formatShortDateZh,
  formatStayRangeZh,
  getBalanceDue,
  getBookingDisplayStatus,
  getBookingPaymentRecords,
  getDepositTrackingState,
  getGuestStayHistory,
  getNightsCount,
  sanitizePhoneForTel,
} from '../domain/bookingLogic';
import type {
  Booking,
  BookingStatus,
  PaymentMethod,
  RemittanceConfig,
  Room,
} from '../types/domain';
import { ConfirmDialog } from './ConfirmDialog';

interface BookingDetailDrawerProps {
  booking: Booking | null;
  allBookings: Booking[];
  rooms: Room[];
  remittanceConfig?: RemittanceConfig;
  onClose: () => void;
  onInspectOtherBooking?: (booking: Booking) => void;
  onEdit: (booking: Booking) => void;
  onStatusChange: (bookingId: string, status: BookingStatus) => Promise<void>;
  onToggleRoomLock?: (bookingId: string, roomLocked: boolean) => Promise<void>;
  onRecordDeposit: (
    bookingId: string,
    depositAmount: number,
    transferLastFour: string,
    method: PaymentMethod
  ) => Promise<void>;
  onMarkPaidInFull: (bookingId: string, method: PaymentMethod) => Promise<void>;
  onNotify?: (message: string) => void;
}

export function BookingDetailDrawer({
  booking,
  allBookings,
  rooms,
  remittanceConfig = DEFAULT_REMITTANCE_CONFIG,
  onClose,
  onInspectOtherBooking,
  onEdit,
  onStatusChange,
  onToggleRoomLock,
  onRecordDeposit,
  onMarkPaidInFull,
  onNotify,
}: BookingDetailDrawerProps) {
  const [depositInput, setDepositInput] = useState<string>('');
  const [lastFourInput, setLastFourInput] = useState<string>('');
  const [depositMethod, setDepositMethod] =
    useState<PaymentMethod>('bank_transfer');
  const [balanceMethod, setBalanceMethod] = useState<PaymentMethod>('cash');
  const [recording, setRecording] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [confirmMode, setConfirmMode] = useState<'cancel' | 'rollback' | null>(
    null
  );
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!booking) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || confirmMode) return;
      e.preventDefault();
      if (moreMenuOpen) {
        setMoreMenuOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [booking, confirmMode, moreMenuOpen, onClose]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        moreMenuRef.current &&
        !moreMenuRef.current.contains(e.target as Node)
      ) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [moreMenuOpen]);

  if (!booking) {
    return null;
  }

  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const roomSummaryLabel = formatRoomCodesCompact(booking.roomIds, rooms);
  const nights = getNightsCount(booking.checkInDate, booking.checkOutDate);
  const balanceDue = getBalanceDue(booking);
  const depositState = getDepositTrackingState(booking);
  const displayStatus = getBookingDisplayStatus(booking);
  const telHref = `tel:${sanitizePhoneForTel(booking.guestPhone)}`;
  const paymentRecords = getBookingPaymentRecords(booking);

  const allGuestStays = getGuestStayHistory(booking.guestPhone, allBookings);
  const visitCount = Math.max(1, allGuestStays.length);
  const pastStays = allGuestStays.filter((b) => b.id !== booking.id);

  const originalSubtotal = booking.roomAllocations.reduce(
    (sum, a) => sum + a.originalPrice,
    0
  );
  const totalDiscount = Math.max(0, originalSubtotal - booking.totalAmount);
  const suggestedHalfDeposit = Math.round(booking.totalAmount * 0.5);

  const handleCopyConfirmation = async () => {
    const text = buildConfirmationMessageZh(booking, rooms, remittanceConfig);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedNotice(true);
      onNotify?.('已複製訂房確認與匯款通知，可直接貼至 LINE 或簡訊');
      window.setTimeout(() => setCopiedNotice(false), 2400);
    } catch {
      onNotify?.('瀏覽器未開放剪貼簿權限，請手動選取複製');
    }
  };

  const handleRecordDepositSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const amount = Number(depositInput || suggestedHalfDeposit);
    if (Number.isNaN(amount) || amount <= 0) {
      return;
    }
    try {
      setRecording(true);
      await onRecordDeposit(booking.id, amount, lastFourInput, depositMethod);
      setDepositInput('');
      setLastFourInput('');
    } finally {
      setRecording(false);
    }
  };

  const rollbackTargetStatus: BookingStatus | null =
    booking.status === 'checked_out'
      ? 'checked_in'
      : booking.status === 'checked_in'
        ? 'confirmed'
        : null;

  return (
    <>
      <div
        className="preno-fullpage-overlay"
        role="region"
        aria-labelledby="drawer-guest-title"
      >
        <div className="preno-fullpage-scroll">
          <div className="preno-native-container preno-bv-fullpage-inner">
            {/* Back Breadcrumb */}
            <div className="preno-fullpage-backrow no-print">
              <button
                id="btn-bv-back"
                type="button"
                className="preno-back-link"
                onClick={onClose}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>返回</span>
              </button>
            </div>

            {/* Authentic Native Preno Booking View Top Header Row */}
            <div className="preno-bv-native-head">
              <div className="preno-bv-native-title-wrap">
                <h1 id="drawer-guest-title" className="preno-native-h1">
                  {booking.guestName}
                </h1>
                <span className="preno-bv-native-room-sub">
                  {roomSummaryLabel}
                </span>
                <span
                  className={`preno-native-status-text is-display-${displayStatus.key}`}
                >
                  {displayStatus.label}
                </span>
                {booking.roomLocked && (
                  <span
                    className="preno-bv-lock-indicator"
                    title="房號已鎖定，甘特圖不可誤拖換房"
                  >
                    <Lock size={13} aria-hidden="true" /> 已鎖房號
                  </span>
                )}
              </div>

              <div className="preno-bv-native-actions no-print">
                <button
                  type="button"
                  className="preno-native-icon-link"
                  onClick={() => window.print()}
                >
                  <Printer size={16} aria-hidden="true" />
                  <span>列印收據</span>
                </button>

                {/* Native Preno "More ▾" Dropdown */}
                <div className="preno-more-menu-wrap" ref={moreMenuRef}>
                  <button
                    id="btn-bv-more"
                    type="button"
                    className="btn btn-secondary"
                    aria-haspopup="menu"
                    aria-expanded={moreMenuOpen}
                    onClick={() => setMoreMenuOpen((v) => !v)}
                  >
                    <span>更多</span>
                    <ChevronDown size={15} aria-hidden="true" />
                  </button>

                  {moreMenuOpen && (
                    <div className="preno-more-dropdown" role="menu">
                      {onToggleRoomLock && booking.status !== 'cancelled' && (
                        <button
                          id="btn-bv-room-lock"
                          type="button"
                          role="menuitem"
                          className="preno-more-item"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            void onToggleRoomLock(
                              booking.id,
                              !booking.roomLocked
                            );
                          }}
                        >
                          {booking.roomLocked ? (
                            <>
                              <Unlock size={15} /> 解除房號鎖定
                            </>
                          ) : (
                            <>
                              <Lock size={15} /> 鎖定房號防誤拖
                            </>
                          )}
                        </button>
                      )}

                      {rollbackTargetStatus && (
                        <button
                          id="btn-bv-rollback"
                          type="button"
                          role="menuitem"
                          className="preno-more-item"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setConfirmMode('rollback');
                          }}
                        >
                          <RotateCcw size={15} /> 復原訂房狀態
                        </button>
                      )}

                      {booking.status !== 'cancelled' && (
                        <button
                          id="btn-bv-cancel-booking"
                          type="button"
                          role="menuitem"
                          className="preno-more-item is-danger"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setConfirmMode('cancel');
                          }}
                        >
                          <Ban size={15} /> 取消訂房
                        </button>
                      )}

                      {booking.status === 'cancelled' && (
                        <button
                          type="button"
                          role="menuitem"
                          className="preno-more-item"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            void onStatusChange(booking.id, 'confirmed');
                          }}
                        >
                          <RotateCcw size={15} /> 恢復訂房
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <button
                  id="btn-bv-edit"
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onEdit(booking)}
                >
                  <Edit3 size={15} aria-hidden="true" />
                  編輯訂房
                </button>

                {booking.status === 'confirmed' && (
                  <button
                    id="btn-bv-checkin"
                    type="button"
                    className="btn btn-success"
                    onClick={() => void onStatusChange(booking.id, 'checked_in')}
                  >
                    <LogIn size={15} aria-hidden="true" />
                    辦理入住
                  </button>
                )}

                {booking.status === 'checked_in' && (
                  <button
                    id="btn-bv-checkout"
                    type="button"
                    className="btn btn-success"
                    onClick={() =>
                      void onStatusChange(booking.id, 'checked_out')
                    }
                  >
                    <LogOut size={15} aria-hidden="true" />
                    辦理退房
                  </button>
                )}
              </div>
            </div>

            {/* Subheader Line ("Booking information · Created on...") */}
            <div className="preno-bv-native-subhead">
              <div className="preno-bv-native-subhead-left">
                <h2>訂房資訊</h2>
                <span className="preno-td-muted tabular-nums">
                  最後更新 {booking.updatedAt.slice(0, 16).replace('T', ' ')}（
                  {booking.updatedByEmail}）
                </span>
              </div>
              <button
                id="btn-copy-line-confirmation-top"
                type="button"
                className="preno-native-icon-link no-print"
                onClick={() => void handleCopyConfirmation()}
              >
                {copiedNotice ? (
                  <Check size={15} aria-hidden="true" />
                ) : (
                  <Copy size={15} aria-hidden="true" />
                )}
                <span>
                  {copiedNotice ? '已複製 LINE 通知' : '複製 LINE 匯款通知'}
                </span>
              </button>
            </div>

            {/* Main Unified Flat White Card (Native Preno 3-Column Layout) */}
            <div className="preno-native-surface preno-bv-native-card">
              <div className="preno-bv-3col">
                {/* Column 1: Booking Metadata, Room Breakdown & Amount Outstanding */}
                <div className="preno-bv-col-section">
                  <dl className="preno-bv-dl">
                    <div className="preno-bv-dl-row">
                      <dt>訂單編號</dt>
                      <dd className="tabular-nums">{booking.id}</dd>
                    </div>
                    <div className="preno-bv-dl-row">
                      <dt>訂房來源</dt>
                      <dd>
                        {BOOKING_SOURCE_LABELS[booking.bookingSource || 'phone']}
                      </dd>
                    </div>
                    <div className="preno-bv-dl-row">
                      <dt>訂房狀態</dt>
                      <dd>
                        <span
                          className={`preno-native-status-text is-display-${displayStatus.key}`}
                        >
                          {displayStatus.label}
                        </span>
                      </dd>
                    </div>
                    <div className="preno-bv-dl-row">
                      <dt>房費總計</dt>
                      <dd className="tabular-nums">
                        <strong>{formatCurrencyTWD(booking.totalAmount)}</strong>
                        {totalDiscount > 0 && (
                          <span className="preno-bv-discount-note">
                            （原價 {formatCurrencyTWD(originalSubtotal)}，已折{' '}
                            {formatCurrencyTWD(totalDiscount)}）
                          </span>
                        )}
                      </dd>
                    </div>
                    <div className="preno-bv-dl-row">
                      <dt>已收訂金／款項</dt>
                      <dd className="tabular-nums">
                        {formatCurrencyTWD(
                          booking.paymentStatus === 'paid_in_full'
                            ? booking.totalAmount
                            : booking.depositPaid
                        )}
                        {booking.transferLastFour
                          ? `（後四碼 ${booking.transferLastFour}）`
                          : ''}
                      </dd>
                    </div>
                  </dl>

                  <div className="preno-bv-outstanding-row">
                    <span className="preno-bv-outstanding-label">待收尾款</span>
                    <strong
                      className={`preno-bv-outstanding-val tabular-nums ${
                        balanceDue > 0 ? 'is-owing' : 'is-settled'
                      }`}
                    >
                      {formatCurrencyTWD(balanceDue)}
                    </strong>
                  </div>

                  {/* Room Allocations List */}
                  <div className="preno-bv-rooms-list">
                    <div className="preno-bv-sublabel">
                      預訂房型明細（共 {booking.roomAllocations.length} 間）
                    </div>
                    {booking.roomAllocations.map((alloc) => {
                      const room = roomMap.get(alloc.roomId);
                      return (
                        <div key={alloc.roomId} className="preno-bv-room-line">
                          <span>
                            <strong>{room?.code || alloc.roomId}</strong>
                            <span className="preno-td-muted">
                              {' '}
                              · {alloc.rateOptionLabel}
                            </span>
                          </span>
                          <span className="tabular-nums">
                            {formatCurrencyTWD(alloc.adjustedPrice)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Column 2: Contact Information & Guest History */}
                <div className="preno-bv-col-section">
                  <dl className="preno-bv-dl">
                    <div className="preno-bv-dl-row">
                      <dt>聯絡人</dt>
                      <dd>
                        <strong>{booking.guestName}</strong>
                      </dd>
                    </div>
                    <div className="preno-bv-dl-row">
                      <dt>聯絡電話</dt>
                      <dd className="tabular-nums">
                        <a href={telHref} className="preno-link-text">
                          {booking.guestPhone}
                        </a>
                      </dd>
                    </div>
                    <div className="preno-bv-dl-row">
                      <dt>旅客紀錄</dt>
                      <dd className="tabular-nums">
                        {visitCount >= 2 ? (
                          <span className="preno-bv-returning-inline">
                            <Star
                              size={14}
                              fill="#F39C12"
                              color="#F39C12"
                              aria-hidden="true"
                            />
                            老顧客（共入住 {visitCount} 次）
                          </span>
                        ) : (
                          '首次入住'
                        )}
                      </dd>
                    </div>
                  </dl>

                  <div className="preno-bv-contact-actions no-print">
                    <button
                      id="btn-copy-line-confirmation"
                      type="button"
                      className="preno-bv-blue-action-link"
                      onClick={() => void handleCopyConfirmation()}
                    >
                      {copiedNotice ? <Check size={16} /> : <Copy size={16} />}
                      <span>
                        {copiedNotice
                          ? '已複製 LINE 匯款通知'
                          : '複製 LINE 匯款通知'}
                      </span>
                    </button>

                    <a href={telHref} className="preno-bv-blue-action-link">
                      <Phone size={16} />
                      <span>撥打旅客電話</span>
                    </a>
                  </div>

                  {/* Collapsible Guest Stay History */}
                  <div className="preno-bv-history-wrap">
                    <button
                      id="btn-toggle-guest-history"
                      type="button"
                      className="preno-bv-accordion-trigger"
                      aria-expanded={historyExpanded}
                      onClick={() => setHistoryExpanded((v) => !v)}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <History size={15} color="var(--brand-teal)" />
                        <span>歷史入住紀錄（{pastStays.length} 筆）</span>
                      </span>
                      {historyExpanded ? (
                        <ChevronUp size={16} />
                      ) : (
                        <ChevronDown size={16} />
                      )}
                    </button>

                    {historyExpanded && (
                      <div className="preno-bv-history-list">
                        {pastStays.length === 0 ? (
                          <div className="preno-bv-history-empty">
                            尚無其他歷史訂房紀錄。
                          </div>
                        ) : (
                          pastStays.map((past) => {
                            const pastRooms = formatRoomCodesCompact(
                              past.roomIds,
                              rooms
                            );
                            return (
                              <button
                                key={past.id}
                                type="button"
                                className="preno-bv-history-item"
                                onClick={() => onInspectOtherBooking?.(past)}
                              >
                                <div>
                                  <div className="preno-bv-history-dates tabular-nums">
                                    {past.checkInDate} → {past.checkOutDate} ·{' '}
                                    <strong>{pastRooms}</strong>
                                  </div>
                                  {past.notes && (
                                    <div className="preno-bv-history-note">
                                      備註：{past.notes}
                                    </div>
                                  )}
                                </div>
                                <span className="tabular-nums preno-td-strong">
                                  {formatCurrencyTWD(past.totalAmount)}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Column 3: Payment Recording & Ledger */}
                <div className="preno-bv-col-section">
                  <div className="preno-bv-sublabel">收款與帳務操作</div>

                  {booking.status !== 'cancelled' &&
                    (depositState === 'awaiting_deposit' ||
                      depositState === 'deposit_overdue') && (
                      <div
                        className={`alert-box ${
                          depositState === 'deposit_overdue'
                            ? 'alert-danger'
                            : 'alert-warn'
                        }`}
                      >
                        {depositState === 'deposit_overdue' ? (
                          <AlertCircle
                            size={16}
                            style={{ flexShrink: 0, marginTop: 2 }}
                          />
                        ) : (
                          <Clock
                            size={16}
                            style={{ flexShrink: 0, marginTop: 2 }}
                          />
                        )}
                        <div>
                          <strong>
                            {depositState === 'deposit_overdue'
                              ? '訂金匯款已逾期'
                              : '尚未收到訂金'}
                          </strong>
                          <div style={{ fontSize: '0.8125rem', marginTop: 2 }}>
                            期限：{formatShortDateZh(booking.depositDueDate, WEEKDAY_ZH)}
                            （建議 50% {formatCurrencyTWD(suggestedHalfDeposit)}）
                          </div>
                        </div>
                      </div>
                    )}

                  {booking.status !== 'cancelled' &&
                    booking.paymentStatus === 'unpaid' && (
                      <form
                        onSubmit={(e) => void handleRecordDepositSubmit(e)}
                        className="drawer-deposit-form no-print"
                      >
                        <div className="preno-bv-pay-row">
                          <div className="field-group" style={{ flex: 1 }}>
                            <label
                              className="field-label"
                              htmlFor="drawer-dep-amount"
                            >
                              登記訂金
                            </label>
                            <input
                              id="drawer-dep-amount"
                              type="number"
                              min={0}
                              step={100}
                              className="input tabular-nums"
                              placeholder={String(suggestedHalfDeposit)}
                              value={depositInput}
                              onChange={(e) => setDepositInput(e.target.value)}
                            />
                          </div>
                          <div className="field-group" style={{ width: 110 }}>
                            <label
                              className="field-label"
                              htmlFor="drawer-dep-method"
                            >
                              方式
                            </label>
                            <select
                              id="drawer-dep-method"
                              className="select"
                              value={depositMethod}
                              onChange={(e) =>
                                setDepositMethod(
                                  e.target.value as PaymentMethod
                                )
                              }
                            >
                              {PAYMENT_METHOD_ORDER.map((m) => (
                                <option key={m} value={m}>
                                  {PAYMENT_METHOD_LABELS[m]}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="field-group" style={{ width: 84 }}>
                            <label
                              className="field-label"
                              htmlFor="drawer-dep-last4"
                            >
                              後四碼
                            </label>
                            <input
                              id="drawer-dep-last4"
                              type="text"
                              maxLength={5}
                              className="input tabular-nums"
                              placeholder="選填"
                              value={lastFourInput}
                              onChange={(e) => setLastFourInput(e.target.value)}
                            />
                          </div>
                        </div>
                        <button
                          type="submit"
                          className="btn btn-primary btn-sm"
                          disabled={recording}
                        >
                          <CheckCircle2 size={15} />
                          {recording ? '儲存中…' : '確認已收到訂金'}
                        </button>
                      </form>
                    )}

                  {booking.status !== 'cancelled' &&
                    booking.paymentStatus !== 'paid_in_full' &&
                    balanceDue > 0 && (
                      <div className="preno-bv-balance-box no-print">
                        <div
                          className="preno-bv-method-pills"
                          role="group"
                          aria-label="尾款收款方式"
                        >
                          {PAYMENT_METHOD_ORDER.map((m) => (
                            <button
                              key={m}
                              type="button"
                              className={`preno-filter-pill ${
                                balanceMethod === m ? 'active' : ''
                              }`}
                              onClick={() => setBalanceMethod(m)}
                            >
                              {PAYMENT_METHOD_LABELS[m]}
                            </button>
                          ))}
                        </div>
                        <button
                          id="btn-drawer-mark-paid"
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ width: '100%' }}
                          onClick={() =>
                            void onMarkPaidInFull(booking.id, balanceMethod)
                          }
                        >
                          <CreditCard size={15} />
                          以「{PAYMENT_METHOD_LABELS[balanceMethod]}」結清尾款（
                          {formatCurrencyTWD(balanceDue)}）
                        </button>
                      </div>
                    )}

                  {/* Payment Ledger */}
                  <div className="preno-bv-ledger">
                    <div className="preno-bv-ledger-title">收款紀錄明細</div>
                    {paymentRecords.length === 0 ? (
                      <div className="preno-bv-ledger-empty">
                        尚未登錄任何收款紀錄
                      </div>
                    ) : (
                      <div className="preno-bv-ledger-rows">
                        {paymentRecords.map((rec) => (
                          <div key={rec.id} className="preno-bv-ledger-row">
                            <div>
                              <strong>
                                {rec.type === 'deposit'
                                  ? '訂金'
                                  : rec.type === 'refund'
                                    ? '退款'
                                    : '尾款／全額'}
                              </strong>
                              <span
                                className="preno-td-muted"
                                style={{ marginLeft: 6 }}
                              >
                                {PAYMENT_METHOD_LABELS[rec.method]}
                              </span>
                              {rec.transferLastFour && (
                                <span className="preno-td-muted tabular-nums">
                                  {' '}
                                  · 後四碼 {rec.transferLastFour}
                                </span>
                              )}
                              <div className="preno-td-sub tabular-nums">
                                {rec.recordedAt.slice(0, 10)}
                              </div>
                            </div>
                            <span className="tabular-nums preno-td-strong">
                              {formatCurrencyTWD(rec.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Native Preno Full-Width Arrival / Departure Strip */}
              <div className="preno-bv-stay-strip tabular-nums">
                <div>
                  <span className="preno-bv-strip-label">入住</span>
                  <strong>
                    {formatStayRangeZh(
                      booking.checkInDate,
                      booking.checkOutDate,
                      WEEKDAY_ZH
                    ).split(' → ')[0]}
                  </strong>
                </div>
                <div>
                  <span className="preno-bv-strip-label">退房</span>
                  <strong>
                    {booking.checkOutDate.replace(/-/g, '/')}（
                    {formatShortDateZh(booking.checkOutDate, WEEKDAY_ZH)}）
                  </strong>
                </div>
                <div>
                  <span className="preno-bv-strip-label">晚數與人數</span>
                  <strong>
                    {nights} 晚 · 大人 {booking.adults} 位
                    {booking.children > 0 ? `、孩童 ${booking.children} 位` : ''}
                  </strong>
                </div>
              </div>

              {/* Native Preno Bottom Note Row */}
              <div className="preno-bv-note-footer">
                <div className="preno-bv-note-content">
                  <div>
                    <span className="preno-td-muted">訂房備註：</span>
                    <span>{booking.notes || '無特別備註'}</span>
                  </div>
                </div>
                <div className="preno-bv-note-action no-print">
                  <button
                    type="button"
                    className="preno-bv-blue-action-link"
                    onClick={() => onEdit(booking)}
                  >
                    <Edit3 size={15} />
                    <span>編輯訂房備註與明細</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Commercial Confirmation Dialogs */}
      <ConfirmDialog
        open={confirmMode === 'cancel'}
        tone="danger"
        title="確認取消訂房？"
        description={`確定要取消「${booking.guestName}」（${booking.checkInDate} → ${booking.checkOutDate}）的訂房嗎？取消後對應房態將立即釋出供其他旅客預訂。`}
        confirmLabel="確認取消訂房"
        onCancel={() => setConfirmMode(null)}
        onConfirm={async () => {
          setConfirmMode(null);
          await onStatusChange(booking.id, 'cancelled');
        }}
      />

      <ConfirmDialog
        open={confirmMode === 'rollback' && Boolean(rollbackTargetStatus)}
        tone="primary"
        title="復原訂房狀態（Rollback）"
        description={
          rollbackTargetStatus === 'checked_in'
            ? `將「${booking.guestName}」由「已退房」復原為「入住中」，方便補登帳務或延長住宿。`
            : `將「${booking.guestName}」由「入住中」復原為「已預訂」。`
        }
        confirmLabel="確認復原狀態"
        onCancel={() => setConfirmMode(null)}
        onConfirm={async () => {
          const next = rollbackTargetStatus;
          setConfirmMode(null);
          if (next) {
            await onStatusChange(booking.id, next);
          }
        }}
      />
    </>
  );
}
