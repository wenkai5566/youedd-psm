import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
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
  RotateCcw,
  Star,
  Unlock,
  X,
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
import { NativeModalDialog } from './NativeModalDialog';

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
  const [confirmMode, setConfirmMode] = useState<'cancel' | 'rollback' | null>(
    null
  );

  if (!booking) {
    return null;
  }

  const roomMap = new Map(rooms.map((r) => [r.id, r]));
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
      <NativeModalDialog
        labelledBy="drawer-guest-title"
        maxWidth={960}
        className="is-mobile-sheet"
        onClose={onClose}
      >
        <div className="modal-card preno-booking-view">
          <div className="mobile-sheet-grabber" aria-hidden="true" />
          {/* Preno Native Top Action Bar */}
          <div className="preno-bv-header">
            <div className="preno-bv-title-group">
              <div className="preno-bv-name-row">
                <h2 id="drawer-guest-title" className="preno-bv-guest-name">
                  {booking.guestName}
                </h2>
                <span className={`pill pill-display-${displayStatus.key}`}>
                  {displayStatus.label}
                </span>
                <span className="preno-source-chip">
                  {BOOKING_SOURCE_LABELS[booking.bookingSource || 'line']}
                </span>
                {visitCount >= 2 && (
                  <span className="preno-returning-badge tabular-nums">
                    <Star size={12} fill="#F39C12" color="#F39C12" />
                    老顧客（第 {visitCount} 次）
                  </span>
                )}
              </div>
              <div className="preno-bv-sub tabular-nums">
                訂單編號 {booking.id} · 入住{' '}
                {formatStayRangeZh(
                  booking.checkInDate,
                  booking.checkOutDate,
                  WEEKDAY_ZH
                )}
                （{nights} 晚）
              </div>
            </div>

            <button
              type="button"
              className="btn btn-ghost btn-icon preno-bv-close-btn"
              aria-label="關閉訂房詳情"
              onClick={onClose}
            >
              <X size={19} />
            </button>

            <div className="preno-bv-header-actions">
              {onToggleRoomLock && booking.status !== 'cancelled' && (
                <button
                  id="btn-bv-room-lock"
                  type="button"
                  className={`btn btn-sm ${
                    booking.roomLocked ? 'btn-primary-soft' : 'btn-secondary'
                  }`}
                  title={
                    booking.roomLocked
                      ? '房號已鎖定，甘特圖不可誤拖換房（點擊解鎖）'
                      : '鎖定房號以防在甘特圖被誤拖換房'
                  }
                  onClick={() =>
                    void onToggleRoomLock(booking.id, !booking.roomLocked)
                  }
                >
                  {booking.roomLocked ? (
                    <>
                      <Lock size={14} /> 已鎖定房號
                    </>
                  ) : (
                    <>
                      <Unlock size={14} /> 鎖定房號
                    </>
                  )}
                </button>
              )}

              {booking.status === 'confirmed' && (
                <button
                  id="btn-bv-checkin"
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void onStatusChange(booking.id, 'checked_in')}
                >
                  <LogIn size={14} /> 辦理入住
                </button>
              )}

              {booking.status === 'checked_in' && (
                <button
                  id="btn-bv-checkout"
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void onStatusChange(booking.id, 'checked_out')}
                >
                  <LogOut size={14} /> 辦理退房
                </button>
              )}

              {rollbackTargetStatus && (
                <button
                  id="btn-bv-rollback"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setConfirmMode('rollback')}
                >
                  <RotateCcw size={14} /> 復原狀態
                </button>
              )}
            </div>
          </div>

          {/* Wide 2-Column Preno Booking View Body */}
          <div className="preno-bv-grid">
            {/* LEFT COLUMN: Guest Contact, Stay Details, Notes, Returning Guest History */}
            <div className="preno-bv-col">
              {/* Quick Contact + Copy LINE Notice */}
              <div className="preno-bv-contact-row">
                <a
                  href={telHref}
                  className="btn btn-secondary tabular-nums"
                  style={{ flex: 1 }}
                >
                  <Phone size={15} />
                  {booking.guestPhone}
                </a>
                <button
                  id="btn-copy-line-confirmation"
                  type="button"
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  onClick={() => void handleCopyConfirmation()}
                >
                  {copiedNotice ? <Check size={15} /> : <Copy size={15} />}
                  {copiedNotice ? '已複製通知' : '複製 LINE 匯款通知'}
                </button>
              </div>

              {/* Stay & Room Allocations */}
              <div className="preno-bv-card">
                <h3 className="drawer-section-title">住宿與房型明細</h3>
                <div className="drawer-kv-list">
                  <div className="drawer-kv">
                    <span className="drawer-k">入退日期</span>
                    <span className="drawer-v tabular-nums">
                      {formatShortDateZh(booking.checkInDate, WEEKDAY_ZH)} →{' '}
                      {formatShortDateZh(booking.checkOutDate, WEEKDAY_ZH)}（{nights} 晚）
                    </span>
                  </div>
                  <div className="drawer-kv">
                    <span className="drawer-k">入住人數</span>
                    <span className="drawer-v tabular-nums">
                      大人 {booking.adults} 位
                      {booking.children > 0 ? `、孩童 ${booking.children} 位` : ''}
                    </span>
                  </div>
                  <div className="drawer-kv">
                    <span className="drawer-k">預訂房型</span>
                    <div
                      className="drawer-v"
                      style={{ display: 'flex', flexDirection: 'column', gap: 5 }}
                    >
                      {booking.roomAllocations.map((alloc) => {
                        const room = roomMap.get(alloc.roomId);
                        return (
                          <div
                            key={alloc.roomId}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              gap: 10,
                            }}
                          >
                            <span>
                              <strong>{room?.code || alloc.roomId}</strong>
                              <span
                                style={{
                                  color: 'var(--ink-secondary)',
                                  fontSize: 12.5,
                                }}
                              >
                                {' '}
                                （{alloc.rateOptionLabel}）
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
                  {booking.notes && (
                    <div className="drawer-kv">
                      <span className="drawer-k">備註需求</span>
                      <span className="drawer-v">{booking.notes}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Preno Signature Returning Guest History Accordion */}
              <div className="preno-bv-card">
                <button
                  id="btn-toggle-guest-history"
                  type="button"
                  className="preno-bv-accordion-trigger"
                  aria-expanded={historyExpanded}
                  onClick={() => setHistoryExpanded((v) => !v)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    <History size={15} color="var(--brand-teal)" />
                    <span>
                      旅客歷史入住紀錄（共 {visitCount} 次，歷史 {pastStays.length} 筆）
                    </span>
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
                        此旅客為首次入住，尚無其他歷史訂房紀錄。
                      </div>
                    ) : (
                      pastStays.map((past) => {
                        const pastRooms = past.roomIds
                          .map((rid) => roomMap.get(rid)?.code || rid)
                          .join(', ');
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

            {/* RIGHT COLUMN: Financial Summary, Payment Records Ledger, Collect Deposit / Balance */}
            <div className="preno-bv-col">
              <div className="preno-bv-card preno-bv-finance-card">
                <h3 className="drawer-section-title">帳務與收款明細</h3>

                <div className="drawer-finance-row">
                  <span>房費總計</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {totalDiscount > 0 && (
                      <span className="pill pill-awaiting tabular-nums">
                        已折 ${totalDiscount.toLocaleString()}
                      </span>
                    )}
                    <strong className="tabular-nums" style={{ fontSize: 16 }}>
                      {formatCurrencyTWD(booking.totalAmount)}
                    </strong>
                  </div>
                </div>

                <div className="drawer-finance-row">
                  <span>已收訂金／款項</span>
                  <strong
                    className="tabular-nums"
                    style={{ color: 'var(--status-checkedin-fg)' }}
                  >
                    {formatCurrencyTWD(
                      booking.paymentStatus === 'paid_in_full'
                        ? booking.totalAmount
                        : booking.depositPaid
                    )}
                    {booking.transferLastFour && (
                      <span style={{ fontWeight: 500, fontSize: 12.5 }}>
                        {' '}
                        （後四碼 {booking.transferLastFour}）
                      </span>
                    )}
                  </strong>
                </div>

                <div className="drawer-finance-row drawer-finance-balance">
                  <span>待收尾款</span>
                  <strong
                    className="tabular-nums"
                    style={{
                      fontSize: 19,
                      color:
                        balanceDue > 0
                          ? 'var(--status-overdue-fg)'
                          : 'var(--status-checkedin-fg)',
                    }}
                  >
                    {formatCurrencyTWD(balanceDue)}
                  </strong>
                </div>

                {/* Deposit Due Banner when unpaid */}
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
                        <Clock size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                      )}
                      <div>
                        <strong>
                          {depositState === 'deposit_overdue'
                            ? '訂金匯款已逾期'
                            : '尚未收到訂金'}
                        </strong>
                        <div style={{ fontSize: 12.5, marginTop: 2 }}>
                          匯款期限：
                          {formatShortDateZh(booking.depositDueDate, WEEKDAY_ZH)}
                          （建議 50% 訂金 {formatCurrencyTWD(suggestedHalfDeposit)}）
                        </div>
                      </div>
                    </div>
                  )}

                {/* Record Deposit Form (with Payment Method) */}
                {booking.status !== 'cancelled' &&
                  booking.paymentStatus === 'unpaid' && (
                    <form
                      onSubmit={(e) => void handleRecordDepositSubmit(e)}
                      className="drawer-deposit-form"
                    >
                      <div className="preno-bv-pay-row">
                        <div className="field-group" style={{ flex: 1 }}>
                          <label className="field-label" htmlFor="drawer-dep-amount">
                            登記訂金金額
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
                        <div className="field-group" style={{ width: 120 }}>
                          <label className="field-label" htmlFor="drawer-dep-method">
                            收款方式
                          </label>
                          <select
                            id="drawer-dep-method"
                            className="select"
                            value={depositMethod}
                            onChange={(e) =>
                              setDepositMethod(e.target.value as PaymentMethod)
                            }
                          >
                            {PAYMENT_METHOD_ORDER.map((m) => (
                              <option key={m} value={m}>
                                {PAYMENT_METHOD_LABELS[m]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="field-group" style={{ width: 92 }}>
                          <label className="field-label" htmlFor="drawer-dep-last4">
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
                        className="btn btn-primary"
                        disabled={recording}
                      >
                        <CheckCircle2 size={15} />
                        {recording ? '儲存中…' : '確認已收到訂金'}
                      </button>
                    </form>
                  )}

                {/* Collect Balance Form (with Payment Method) */}
                {booking.status !== 'cancelled' &&
                  booking.paymentStatus !== 'paid_in_full' &&
                  balanceDue > 0 && (
                    <div className="preno-bv-balance-box">
                      <div className="preno-bv-method-pills" role="group" aria-label="尾款收款方式">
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
                        className="btn btn-secondary"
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

                {/* Payment Ledger Table */}
                <div className="preno-bv-ledger">
                  <div className="preno-bv-ledger-title">收款紀錄明細</div>
                  {paymentRecords.length === 0 ? (
                    <div className="preno-bv-ledger-empty">尚未登錄任何收款紀錄</div>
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
                            <span className="preno-source-chip" style={{ marginLeft: 6 }}>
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
          </div>

          {/* Bottom Secondary Actions Footer */}
          <div className="preno-bv-footer">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onEdit(booking)}
              >
                <Edit3 size={15} />
                編輯訂房
              </button>

              {booking.status !== 'cancelled' && (
                <button
                  id="btn-bv-cancel-booking"
                  type="button"
                  className="btn btn-danger-outline"
                  onClick={() => setConfirmMode('cancel')}
                >
                  <Ban size={15} />
                  取消訂房
                </button>
              )}

              {booking.status === 'cancelled' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void onStatusChange(booking.id, 'confirmed')}
                >
                  <RotateCcw size={15} />
                  恢復訂房
                </button>
              )}
            </div>

            <div className="preno-bv-meta tabular-nums">
              最後更新：{booking.updatedAt.slice(0, 16).replace('T', ' ')}（
              {booking.updatedByEmail}）
            </div>
          </div>
        </div>
      </NativeModalDialog>

      {/* Commercial Confirmation Dialogs (zero window.confirm!) */}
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
