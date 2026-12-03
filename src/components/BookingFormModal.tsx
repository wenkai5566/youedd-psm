import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  RotateCcw,
  UserCheck,
} from 'lucide-react';
import {
  BOOKING_SOURCE_LABELS,
  BOOKING_SOURCE_ORDER,
  BOOKING_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_ORDER,
  WEEKDAY_ZH,
} from '../constants/labels';
import {
  addDaysISO,
  calculateRoomAllocationStayPrice,
  findBookingConflict,
  findReturningGuestByPhone,
  findRoomBlockConflictForBooking,
  formatCurrencyTWD,
  formatRoomAllocationLabel,
  formatRoomCodesCompact,
  formatShortDateZh,
  formatTaiwanPhone,
  getNightsCount,
  getRoomExtraBedCount,
  getRoomRateOptions,
  getTodayISO,
  syncExtraBedNotes,
  syncRoomAllocations,
  validateBookingInput,
} from '../domain/bookingLogic';
import type {
  Booking,
  BookingInput,
  BookingSource,
  BookingStatus,
  PaymentMethod,
  PaymentStatus,
  Room,
  RoomAllocation,
  RoomBlock,
} from '../types/domain';
import { SmartDateInput } from './SmartDateInput';
import { SwissRoomPickerMatrix } from './SwissRoomPickerMatrix';

export interface BookingDraftPreset {
  roomIds?: string[];
  checkInDate?: string;
  checkOutDate?: string;
}

interface BookingFormModalProps {
  rooms: Room[];
  bookings: Booking[];
  roomBlocks: RoomBlock[];
  specialHolidayDates: string[];
  editingBooking: Booking | null;
  preset?: BookingDraftPreset | null;
  onClose: () => void;
  onSubmit: (input: BookingInput, existingBookingId?: string) => Promise<void>;
}

interface RoomConflictBadge {
  kind: 'booking' | 'block';
  detail: string;
  shortLabel?: string;
}

export function BookingFormModal({
  rooms,
  bookings,
  roomBlocks,
  specialHolidayDates,
  editingBooking,
  preset,
  onClose,
  onSubmit,
}: BookingFormModalProps) {
  const todayISO = getTodayISO();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const activeRooms = useMemo(
    () =>
      rooms.filter(
        (r) =>
          r.isActive ||
          (editingBooking && editingBooking.roomIds.includes(r.id))
      ),
    [rooms, editingBooking]
  );

  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);

  const [form, setForm] = useState<BookingInput>(() => {
    if (editingBooking) {
      const syncedAllocations = syncRoomAllocations(
        editingBooking.roomIds,
        rooms,
        editingBooking.checkInDate,
        editingBooking.checkOutDate,
        editingBooking.roomAllocations,
        specialHolidayDates
      );
      return {
        roomIds: [...editingBooking.roomIds],
        roomAllocations: syncedAllocations,
        guestName: editingBooking.guestName,
        guestPhone: editingBooking.guestPhone,
        checkInDate: editingBooking.checkInDate,
        checkOutDate: editingBooking.checkOutDate,
        adults: editingBooking.adults,
        children: editingBooking.children,
        totalAmount: editingBooking.totalAmount,
        depositPaid: editingBooking.depositPaid,
        depositDueDate: editingBooking.depositDueDate || addDaysISO(todayISO, 2),
        transferLastFour: editingBooking.transferLastFour || '',
        paymentStatus: editingBooking.paymentStatus,
        status: editingBooking.status,
        bookingSource: editingBooking.bookingSource || 'phone',
        balancePaymentMethod: editingBooking.balancePaymentMethod,
        roomLocked: editingBooking.roomLocked,
        notes: editingBooking.notes,
      };
    }

    const defaultCheckIn = preset?.checkInDate || todayISO;
    const defaultCheckOut = preset?.checkOutDate || addDaysISO(defaultCheckIn, 1);
    const initialRoomIds =
      preset?.roomIds && preset.roomIds.length > 0 ? preset.roomIds : [];
    const allocations = syncRoomAllocations(
      initialRoomIds,
      rooms,
      defaultCheckIn,
      defaultCheckOut,
      [],
      specialHolidayDates
    );
    const totalAmount = allocations.reduce((sum, a) => sum + a.adjustedPrice, 0);
    const initialGuests = allocations.reduce((sum, a) => sum + a.guests, 0) || 2;

    return {
      roomIds: initialRoomIds,
      roomAllocations: allocations,
      guestName: '',
      guestPhone: '',
      checkInDate: defaultCheckIn,
      checkOutDate: defaultCheckOut,
      adults: initialGuests,
      children: 0,
      totalAmount,
      depositPaid: 0,
      depositDueDate: addDaysISO(todayISO, 2),
      transferLastFour: '',
      paymentStatus: 'unpaid',
      status: 'confirmed',
      bookingSource: 'phone',
      balancePaymentMethod: undefined,
      roomLocked: false,
      notes: '',
    };
  });

  const [hasCustomGuestCount, setHasCustomGuestCount] = useState<boolean>(
    Boolean(editingBooking)
  );
  const [manualTotalOverride, setManualTotalOverride] = useState<boolean>(() => {
    if (!editingBooking) return false;
    const sumAdjusted = editingBooking.roomAllocations.reduce(
      (sum, a) => sum + a.adjustedPrice,
      0
    );
    return sumAdjusted > 0 && editingBooking.totalAmount !== sumAdjusted;
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const nights = getNightsCount(form.checkInDate, form.checkOutDate);

  const roomConflictMap = useMemo(() => {
    const map = new Map<string, RoomConflictBadge>();
    if (nights <= 0) {
      return map;
    }
    for (const room of activeRooms) {
      const candidate = {
        roomIds: [room.id],
        checkInDate: form.checkInDate,
        checkOutDate: form.checkOutDate,
        status: form.status,
      };
      const conflict = findBookingConflict(
        candidate,
        bookings,
        editingBooking?.id
      );
      if (conflict) {
        map.set(room.id, {
          kind: 'booking',
          detail: `${conflict.overlappingDates[0]} ${conflict.conflictingBooking.guestName}`,
          shortLabel: conflict.conflictingBooking.guestName,
        });
        continue;
      }
      const blockConflict = findRoomBlockConflictForBooking(
        candidate,
        roomBlocks
      );
      if (blockConflict) {
        map.set(room.id, {
          kind: 'block',
          detail: `${blockConflict.overlappingDates[0]} 鎖房（${blockConflict.conflictingBlock.reason}）`,
          shortLabel: blockConflict.conflictingBlock.reason || '鎖房',
        });
      }
    }
    return map;
  }, [
    activeRooms,
    bookings,
    roomBlocks,
    editingBooking?.id,
    form.checkInDate,
    form.checkOutDate,
    form.status,
    nights,
  ]);

  const selectedConflicts = useMemo(() => {
    const list: Array<{ roomCode: string; kind: 'booking' | 'block'; detail: string }> = [];
    for (const roomId of form.roomIds) {
      const conflict = roomConflictMap.get(roomId);
      if (conflict) {
        const room = roomMap.get(roomId);
        list.push({
          roomCode: room ? room.code : roomId,
          kind: conflict.kind,
          detail: conflict.detail,
        });
      }
    }
    return list;
  }, [form.roomIds, roomConflictMap, roomMap]);

  const originalSubtotal = useMemo(
    () => form.roomAllocations.reduce((sum, a) => sum + a.originalPrice, 0),
    [form.roomAllocations]
  );

  const roomsAdjustedSubtotal = useMemo(
    () => form.roomAllocations.reduce((sum, a) => sum + a.adjustedPrice, 0),
    [form.roomAllocations]
  );

  const totalDiscount = Math.max(0, originalSubtotal - form.totalAmount);

  const balanceDue =
    form.paymentStatus === 'paid_in_full'
      ? 0
      : Math.max(0, form.totalAmount - form.depositPaid);

  const applyAllocationsUpdate = (
    nextRoomIds: string[],
    nextAllocations: RoomAllocation[],
    nextCheckIn = form.checkInDate,
    nextCheckOut = form.checkOutDate,
    forceResetTotal = false,
    shouldSyncExtraBedNote = false
  ) => {
    const sumAdjusted = nextAllocations.reduce((s, a) => s + a.adjustedPrice, 0);
    const defaultGuests = nextAllocations.reduce((s, a) => s + a.guests, 0);

    setForm((prev) => {
      const nextTotal =
        forceResetTotal || !manualTotalOverride ? sumAdjusted : prev.totalAmount;
      const nextDeposit =
        prev.paymentStatus === 'paid_in_full' ? nextTotal : prev.depositPaid;
      const nextNotes = shouldSyncExtraBedNote
        ? syncExtraBedNotes(prev.notes, nextAllocations, roomMap)
        : prev.notes;
      return {
        ...prev,
        roomIds: nextRoomIds,
        roomAllocations: nextAllocations,
        checkInDate: nextCheckIn,
        checkOutDate: nextCheckOut,
        adults: hasCustomGuestCount
          ? prev.adults
          : Math.max(1, defaultGuests - prev.children),
        totalAmount: nextTotal,
        depositPaid: nextDeposit,
        notes: nextNotes,
      };
    });
  };

  const returningGuest = useMemo(
    () =>
      findReturningGuestByPhone(
        form.guestPhone,
        bookings,
        editingBooking?.id
      ),
    [form.guestPhone, bookings, editingBooking?.id]
  );

  const setSelectedRoomsBulk = (nextRoomIds: string[]) => {
    const nextAllocations = syncRoomAllocations(
      nextRoomIds,
      rooms,
      form.checkInDate,
      form.checkOutDate,
      form.roomAllocations,
      specialHolidayDates
    );
    const hadExtraBeds = form.roomAllocations.some(
      (a) => getRoomExtraBedCount(a) > 0
    );
    applyAllocationsUpdate(
      nextRoomIds,
      nextAllocations,
      form.checkInDate,
      form.checkOutDate,
      false,
      hadExtraBeds
    );
  };

  const toggleRoomSelection = (roomId: string) => {
    const exists = form.roomIds.includes(roomId);
    const nextRoomIds = exists
      ? form.roomIds.filter((id) => id !== roomId)
      : [...form.roomIds, roomId];
    setSelectedRoomsBulk(nextRoomIds);
  };

  const selectCharterScope = (scope: 'all' | 'xinyue' | 'youde' | 'clear') => {
    if (scope === 'clear') {
      setSelectedRoomsBulk([]);
      return;
    }
    const candidates = activeRooms.filter((r) => {
      if (scope !== 'all' && r.building !== scope) return false;
      return !roomConflictMap.has(r.id);
    });
    setSelectedRoomsBulk(candidates.map((r) => r.id));
  };

  const updateDates = (nextIn: string, nextOut: string) => {
    const safeOut =
      getNightsCount(nextIn, nextOut) <= 0 ? addDaysISO(nextIn, 1) : nextOut;
    const nextAllocations = syncRoomAllocations(
      form.roomIds,
      rooms,
      nextIn,
      safeOut,
      form.roomAllocations,
      specialHolidayDates
    );
    applyAllocationsUpdate(form.roomIds, nextAllocations, nextIn, safeOut);
  };

  const selectRoomRateOption = (roomId: string, optionKey: string) => {
    const room = roomMap.get(roomId);
    if (!room) return;
    const option = getRoomRateOptions(room).find((o) => o.key === optionKey);
    if (!option) return;

    const nextAllocations = form.roomAllocations.map((alloc) => {
      if (alloc.roomId !== roomId) return alloc;
      const extraBedCount = getRoomExtraBedCount(alloc);
      const recalculated = calculateRoomAllocationStayPrice(
        option,
        extraBedCount,
        form.checkInDate,
        form.checkOutDate,
        specialHolidayDates
      );
      return {
        ...alloc,
        rateOptionKey: option.key,
        rateOptionLabel: formatRoomAllocationLabel(option.label, extraBedCount),
        guests: option.guests + extraBedCount,
        extraBed: extraBedCount > 0,
        extraBedCount,
        originalPrice: recalculated,
        adjustedPrice: recalculated,
      };
    });
    applyAllocationsUpdate(form.roomIds, nextAllocations);
  };

  const updateRoomExtraBedCount = (roomId: string, extraBedCount: number) => {
    const room = roomMap.get(roomId);
    if (!room) return;
    const safeCount = Math.max(0, Math.round(extraBedCount));
    const options = getRoomRateOptions(room);

    const nextAllocations = form.roomAllocations.map((alloc) => {
      if (alloc.roomId !== roomId) return alloc;
      const option =
        options.find((o) => o.key === alloc.rateOptionKey) || options[0];
      const recalculated = calculateRoomAllocationStayPrice(
        option,
        safeCount,
        form.checkInDate,
        form.checkOutDate,
        specialHolidayDates
      );
      return {
        ...alloc,
        rateOptionKey: option.key,
        rateOptionLabel: formatRoomAllocationLabel(option.label, safeCount),
        guests: option.guests + safeCount,
        extraBed: safeCount > 0,
        extraBedCount: safeCount,
        originalPrice: recalculated,
        adjustedPrice: recalculated,
      };
    });

    applyAllocationsUpdate(
      form.roomIds,
      nextAllocations,
      form.checkInDate,
      form.checkOutDate,
      false,
      true
    );
  };

  const QUICK_NOTE_CHIPS: Array<{ label: string; text: string; group: 'diet' | 'stay' }> = [
    { label: '全素', text: '全素', group: 'diet' },
    { label: '蛋奶素', text: '蛋奶素', group: 'diet' },
    { label: '不需早餐', text: '不需早餐', group: 'diet' },
    { label: '早出外帶早餐', text: '早出外帶早餐', group: 'diet' },
    { label: '忌口/過敏', text: '忌口/過敏：', group: 'diet' },
    { label: '加被(+$200)', text: '加被(+$200)', group: 'stay' },
    { label: '嬰兒澡盆', text: '嬰兒澡盆', group: 'stay' },
    { label: '晚到(18:00後)', text: '晚到(18:00後)', group: 'stay' },
    { label: '提早寄放行李', text: '提早寄放行李', group: 'stay' },
    { label: '烹煮區/烤肉', text: '烹煮區/烤肉', group: 'stay' },
    { label: '國旅卡', text: '國旅卡', group: 'stay' },
  ];

  const hasQuickNote = (text: string): boolean => form.notes.includes(text);

  const toggleQuickNote = (text: string) => {
    setForm((prev) => {
      const current = prev.notes.trim();
      if (current.includes(text)) {
        const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const cleaned = current
          .replace(new RegExp(`[；;、\\s]*${escaped}[；;、\\s]*`, 'g'), '；')
          .replace(/^[；;、\s]+|[；;、\s]+$/g, '')
          .replace(/[；;]{2,}/g, '；')
          .trim();
        return { ...prev, notes: cleaned };
      }
      return {
        ...prev,
        notes: current ? `${current}；${text}` : text,
      };
    });
  };

  const updateRoomAdjustedPrice = (roomId: string, price: number) => {
    const safePrice = Math.max(0, Number.isNaN(price) ? 0 : Math.round(price));
    const nextAllocations = form.roomAllocations.map((alloc) =>
      alloc.roomId === roomId ? { ...alloc, adjustedPrice: safePrice } : alloc
    );
    setManualTotalOverride(false);
    applyAllocationsUpdate(
      form.roomIds,
      nextAllocations,
      form.checkInDate,
      form.checkOutDate,
      true
    );
  };

  const handlePaymentModeChange = (mode: PaymentStatus) => {
    setForm((prev) => {
      if (mode === 'unpaid') {
        return {
          ...prev,
          paymentStatus: 'unpaid',
          depositPaid: 0,
          depositDueDate: prev.depositDueDate || addDaysISO(todayISO, 2),
        };
      }
      if (mode === 'paid_in_full') {
        return {
          ...prev,
          paymentStatus: 'paid_in_full',
          depositPaid: prev.totalAmount,
        };
      }
      const suggestedHalf =
        prev.depositPaid > 0
          ? prev.depositPaid
          : Math.round(prev.totalAmount * 0.5);
      return {
        ...prev,
        paymentStatus: 'deposit_paid',
        depositPaid: suggestedHalf,
      };
    });
  };

  const handleResetPricesToOriginal = () => {
    const resetAllocations = form.roomAllocations.map((a) => ({
      ...a,
      adjustedPrice: a.originalPrice,
    }));
    setManualTotalOverride(false);
    applyAllocationsUpdate(
      form.roomIds,
      resetAllocations,
      form.checkInDate,
      form.checkOutDate,
      true
    );
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);

    const formattedForm: BookingInput = {
      ...form,
      guestPhone: formatTaiwanPhone(form.guestPhone),
    };

    const validationError = validateBookingInput(formattedForm);
    if (validationError) {
      setSubmitError(validationError);
      return;
    }
    if (selectedConflicts.length > 0 && formattedForm.status !== 'cancelled') {
      const first = selectedConflicts[0];
      setSubmitError(
        first.kind === 'block'
          ? `鎖房衝突：「${first.roomCode}」於 ${first.detail}`
          : `重複訂房衝突：「${first.roomCode}」於 ${first.detail} 已有訂房`
      );
      return;
    }

    try {
      setSubmitting(true);
      await onSubmit(formattedForm, editingBooking?.id);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '儲存訂房失敗');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedRoomSummary =
    form.roomIds.length > 0
      ? formatRoomCodesCompact(form.roomIds, rooms)
      : '尚未選房';

  return (
    <div
      className="preno-fullpage-overlay"
      role="region"
      aria-labelledby="booking-modal-title"
    >
      <div className="preno-fullpage-scroll">
        <form
          className="preno-native-container preno-nb-container"
          onSubmit={(e) => void handleSubmit(e)}
        >
          {/* Back link on mobile + Top Native Preno Header Row */}
          <div className="preno-nb-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <button
                type="button"
                className="preno-back-link mobile-only-inline"
                onClick={onClose}
              >
                <ArrowLeft size={16} aria-hidden="true" />
              </button>
              <h1 id="booking-modal-title" className="preno-native-h1">
                {editingBooking ? '編輯訂房' : '新增訂房'}
              </h1>
            </div>

            <button
              type="button"
              className="btn btn-danger-outline"
              onClick={onClose}
              disabled={submitting}
            >
              取消
            </button>
          </div>

          {(submitError || selectedConflicts.length > 0) && (
            <div
              className="alert-box alert-danger"
              role="alert"
              style={{ marginBottom: 16 }}
            >
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                {submitError ||
                  selectedConflicts
                    .map((c) =>
                      c.kind === 'block'
                        ? `「${c.roomCode}」於 ${c.detail}`
                        : `「${c.roomCode}」於 ${c.detail} 已有訂房`
                    )
                    .join('；')}
              </div>
            </div>
          )}

          {/* Authentic Native Preno Two-Column Grid: Left Form Cards + Right Sticky Summary */}
          <div className="preno-nb-grid">
            {/* LEFT MAIN COLUMN */}
            <div className="preno-nb-main">
              {/* Card 1: Source & Primary Guest */}
              <div className="preno-native-surface preno-nb-card">
                <div className="preno-nb-card-body">
                  {/* Source: 4 visible radio options (default: phone) */}
                  <fieldset className="preno-nb-source-fieldset">
                    <legend className="field-label">訂房來源（預設電話）</legend>
                    <div className="preno-nb-radio-row">
                      {BOOKING_SOURCE_ORDER.map((src) => {
                        const checked = (form.bookingSource || 'phone') === src;
                        return (
                          <label
                            key={src}
                            className={`preno-nb-radio-option ${checked ? 'is-checked' : ''}`}
                          >
                            <input
                              type="radio"
                              name="bookingSource"
                              value={src}
                              checked={checked}
                              onChange={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  bookingSource: src as BookingSource,
                                }))
                              }
                            />
                            <span>{BOOKING_SOURCE_LABELS[src]}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>

                  <div className="form-grid-2">
                    <label className="field-group">
                      <span className="field-label">
                        <span>
                          旅客姓名<span className="field-required">*</span>
                        </span>
                      </span>
                      <input
                        id="input-guest-name"
                        name="guestName"
                        type="text"
                        autoComplete="off"
                        className="input"
                        placeholder="請輸入旅客姓名或團體名稱"
                        value={form.guestName}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            guestName: e.target.value,
                          }))
                        }
                        required
                      />
                    </label>

                    <label className="field-group">
                      <span className="field-label">
                        <span>
                          聯絡電話<span className="field-required">*</span>
                        </span>
                      </span>
                      <input
                        id="input-guest-phone"
                        name="guestPhone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="off"
                        spellCheck={false}
                        className="input tabular-nums"
                        placeholder="直接輸入數字（自動排版）"
                        value={form.guestPhone}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            guestPhone: e.target.value,
                          }))
                        }
                        onBlur={() =>
                          setForm((prev) => ({
                            ...prev,
                            guestPhone: formatTaiwanPhone(prev.guestPhone),
                          }))
                        }
                        required
                      />
                    </label>
                  </div>

                  {/* Returning Guest Auto-Recognition */}
                  {returningGuest && (
                    <div className="returning-guest-bar">
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          minWidth: 0,
                        }}
                      >
                        <UserCheck size={16} style={{ flexShrink: 0 }} />
                        <div style={{ fontSize: '0.875rem' }}>
                          <strong>老顧客：{returningGuest.guestName}</strong>
                          <span
                            style={{ marginLeft: 6, opacity: 0.85 }}
                            className="tabular-nums"
                          >
                            曾入住 {returningGuest.visitCount} 次（最近{' '}
                            {formatShortDateZh(
                              returningGuest.lastCheckIn,
                              WEEKDAY_ZH
                            )}
                            ）
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            guestName: returningGuest.guestName,
                            notes: prev.notes || returningGuest.lastNotes,
                          }))
                        }
                      >
                        帶入資料
                      </button>
                    </div>
                  )}

                  {/* Notes & Quick Chips */}
                  <div className="field-group">
                    <label
                      htmlFor="textarea-booking-notes"
                      className="field-label"
                    >
                      <span>訂房備註（素食／不需早餐將自動連動今日早餐）</span>
                    </label>
                    <div
                      className="quick-note-chips"
                      role="group"
                      aria-label="常用備註快捷標籤"
                    >
                      {QUICK_NOTE_CHIPS.map((chip) => {
                        const active = hasQuickNote(chip.text);
                        return (
                          <button
                            key={chip.label}
                            type="button"
                            className={`quick-note-chip ${
                              chip.group === 'diet' ? 'is-diet' : 'is-stay'
                            } ${active ? 'is-active' : ''}`}
                            onClick={() => toggleQuickNote(chip.text)}
                          >
                            {active ? '✓ ' : '+ '}
                            {chip.label}
                          </button>
                        );
                      })}
                    </div>
                    <textarea
                      id="textarea-booking-notes"
                      name="notes"
                      className="textarea"
                      placeholder="點選上方常用標籤快速填入，或自行輸入抵達時間、特殊需求…"
                      value={form.notes}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, notes: e.target.value }))
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Card 2: Authentic Native Preno ROOM DETAILS Gray Header Bar */}
              <div className="preno-native-surface preno-nb-card">
                <div className="preno-nb-dark-strip">客房明細（ROOM DETAILS）</div>
                <div className="preno-nb-card-body">
                  {/* Native Preno 3-Column Date + Nights Row */}
                  <div className="preno-nb-dates-grid">
                    <div className="field-group">
                      <label htmlFor="input-checkin-date" className="field-label">
                        <span>
                          入住日期<span className="field-required">*</span>
                        </span>
                      </label>
                      <SmartDateInput
                        id="input-checkin-date"
                        ariaLabel="入住日期"
                        value={form.checkInDate}
                        required
                        onChange={(nextIn) =>
                          updateDates(nextIn, form.checkOutDate)
                        }
                      />
                    </div>

                    <div className="field-group">
                      <label
                        htmlFor="input-checkout-date"
                        className="field-label"
                      >
                        <span>
                          退房日期<span className="field-required">*</span>
                        </span>
                      </label>
                      <SmartDateInput
                        id="input-checkout-date"
                        ariaLabel="退房日期"
                        value={form.checkOutDate}
                        min={addDaysISO(form.checkInDate, 1)}
                        required
                        onChange={(nextOut) =>
                          updateDates(form.checkInDate, nextOut)
                        }
                      />
                    </div>

                    <div className="field-group">
                      <span className="field-label">晚數</span>
                      <div className="preno-nb-nights-box tabular-nums">
                        {nights > 0 ? `${nights} 晚` : '—'}
                      </div>
                    </div>
                  </div>

                  {/* Multi-Room Picker + 1-Click 全包 Charter Shortcuts */}
                  <div className="field-group">
                    <div className="preno-nb-room-picker-head">
                      <span className="field-label">
                        <span>
                          選擇客房（可複選）<span className="field-required">*</span>
                        </span>
                        <span
                          className="tabular-nums"
                          style={{
                            color: 'var(--brand-teal)',
                            fontWeight: 600,
                            marginLeft: 8,
                          }}
                        >
                          已選 {form.roomIds.length} 間
                        </span>
                      </span>

                      <div className="preno-nb-charter-btns">
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          onClick={() => selectCharterScope('all')}
                        >
                          全館全包
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          onClick={() => selectCharterScope('xinyue')}
                        >
                          心悅全包
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          onClick={() => selectCharterScope('youde')}
                        >
                          木屋全包
                        </button>
                        {form.roomIds.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            onClick={() => selectCharterScope('clear')}
                          >
                            清空
                          </button>
                        )}
                      </div>
                    </div>

                    <SwissRoomPickerMatrix
                      rooms={activeRooms}
                      selectedRoomIds={form.roomIds}
                      conflictMap={roomConflictMap}
                      allowSelectConflicted={form.status === 'cancelled'}
                      onToggleRoom={toggleRoomSelection}
                    />
                  </div>

                  {/* Per-Room Pricing, Extra Bed & Actual Guest Count */}
                  {form.roomAllocations.length > 0 && (
                    <div className="allocations-box">
                      <div className="allocations-header">
                        <strong>
                          客房方案、加床與金額（{form.roomAllocations.length} 間）
                        </strong>
                        {(totalDiscount > 0 || manualTotalOverride) && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={handleResetPricesToOriginal}
                          >
                            <RotateCcw size={14} />
                            恢復原價
                          </button>
                        )}
                      </div>

                      <div className="allocations-list">
                        {form.roomAllocations.map((alloc) => {
                          const room = roomMap.get(alloc.roomId);
                          if (!room) return null;
                          const options = getRoomRateOptions(room);
                          const extraBedCount = getRoomExtraBedCount(alloc);
                          const maxExtraSelectable =
                            room.standardCapacity >= 8 ? 6 : 4;
                          const roomDiff =
                            alloc.originalPrice - alloc.adjustedPrice;

                          return (
                            <div key={alloc.roomId} className="allocation-row">
                              <div className="allocation-room-info">
                                <span className="room-code-chip">
                                  {room.code}
                                </span>
                                <div className="alloc-controls-col">
                                  <div className="alloc-controls-inline">
                                    {options.length > 1 ? (
                                      <select
                                        className="select alloc-compact-select"
                                        aria-label={`${room.code} 人數方案`}
                                        value={alloc.rateOptionKey}
                                        onChange={(e) =>
                                          selectRoomRateOption(
                                            room.id,
                                            e.target.value
                                          )
                                        }
                                      >
                                        {options.map((opt) => (
                                          <option key={opt.key} value={opt.key}>
                                            {opt.label}
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <span className="alloc-cap-badge tabular-nums">
                                        {options[0]?.label ||
                                          `${room.standardCapacity}人`}
                                        房
                                      </span>
                                    )}

                                    <select
                                      className={`select alloc-compact-select alloc-extrabed-select ${
                                        extraBedCount > 0 ? 'is-active' : ''
                                      }`}
                                      aria-label={`${room.code} 加床人數`}
                                      value={extraBedCount}
                                      onChange={(e) =>
                                        updateRoomExtraBedCount(
                                          room.id,
                                          Number(e.target.value)
                                        )
                                      }
                                    >
                                      <option value={0}>不加床</option>
                                      {Array.from(
                                        { length: maxExtraSelectable },
                                        (_, idx) => idx + 1
                                      ).map((n) => (
                                        <option key={n} value={n}>
                                          加床 +{n}人 (+$
                                          {(n * 500).toLocaleString()}/晚)
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  {roomDiff > 0 && (
                                    <div
                                      className="tabular-nums"
                                      style={{
                                        fontSize: '0.8125rem',
                                        color: 'var(--tone-awaiting-ink)',
                                        fontWeight: 600,
                                        marginTop: 3,
                                      }}
                                    >
                                      原價 {formatCurrencyTWD(alloc.originalPrice)}
                                      （折 {formatCurrencyTWD(roomDiff)}）
                                    </div>
                                  )}
                                </div>
                              </div>

                              <label className="alloc-mini-field">
                                <span>金額</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={1}
                                  inputMode="numeric"
                                  className="input alloc-price-input tabular-nums"
                                  value={alloc.adjustedPrice}
                                  onChange={(e) =>
                                    updateRoomAdjustedPrice(
                                      room.id,
                                      Number(e.target.value)
                                    )
                                  }
                                />
                              </label>
                            </div>
                          );
                        })}
                      </div>

                      <div className="allocations-total-bar">
                        <div
                          style={{
                            display: 'flex',
                            gap: 12,
                            alignItems: 'center',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span className="field-label">實際入住人數</span>
                          <label className="alloc-mini-field">
                            <span>大人</span>
                            <input
                              id="input-adults"
                              type="number"
                              min={1}
                              max={80}
                              step={1}
                              inputMode="numeric"
                              className="input alloc-num-input tabular-nums"
                              value={form.adults}
                              onChange={(e) => {
                                setHasCustomGuestCount(true);
                                setForm((prev) => ({
                                  ...prev,
                                  adults: Math.max(
                                    1,
                                    Number(e.target.value) || 1
                                  ),
                                }));
                              }}
                            />
                          </label>
                          <label className="alloc-mini-field">
                            <span>孩童</span>
                            <input
                              id="input-children"
                              type="number"
                              min={0}
                              max={40}
                              step={1}
                              inputMode="numeric"
                              className="input alloc-num-input tabular-nums"
                              value={form.children}
                              onChange={(e) => {
                                setHasCustomGuestCount(true);
                                setForm((prev) => ({
                                  ...prev,
                                  children: Math.max(
                                    0,
                                    Number(e.target.value) || 0
                                  ),
                                }));
                              }}
                            />
                          </label>
                        </div>

                        <div className="total-price-editor">
                          <label
                            htmlFor="input-total-amount"
                            className="field-label"
                          >
                            實收總額（可改價）
                          </label>
                          <input
                            id="input-total-amount"
                            name="totalAmount"
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            aria-label="實收總額"
                            className="input total-amount-input tabular-nums"
                            value={form.totalAmount}
                            onChange={(e) => {
                              const nextTotal = Math.max(
                                0,
                                Number(e.target.value) || 0
                              );
                              setManualTotalOverride(
                                nextTotal !== roomsAdjustedSubtotal
                              );
                              setForm((prev) => ({
                                ...prev,
                                totalAmount: nextTotal,
                                depositPaid:
                                  prev.paymentStatus === 'paid_in_full'
                                    ? nextTotal
                                    : prev.depositPaid,
                              }));
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Card 3: Deposit & Status */}
              <div className="preno-native-surface preno-nb-card">
                <div className="preno-nb-card-body">
                  <div className="deposit-workflow-box">
                    <span className="field-label">訂金與收款狀態</span>

                    <div
                      className="payment-mode-tabs"
                      role="radiogroup"
                      aria-label="訂金狀態"
                    >
                      <button
                        type="button"
                        className={`payment-mode-tab ${
                          form.paymentStatus === 'unpaid'
                            ? 'active is-awaiting'
                            : ''
                        }`}
                        onClick={() => handlePaymentModeChange('unpaid')}
                      >
                        <strong>待付訂金</strong>
                      </button>

                      <button
                        type="button"
                        className={`payment-mode-tab ${
                          form.paymentStatus === 'deposit_paid'
                            ? 'active is-paid'
                            : ''
                        }`}
                        onClick={() => handlePaymentModeChange('deposit_paid')}
                      >
                        <strong>已付訂金</strong>
                      </button>

                      <button
                        type="button"
                        className={`payment-mode-tab ${
                          form.paymentStatus === 'paid_in_full'
                            ? 'active is-full'
                            : ''
                        }`}
                        onClick={() => handlePaymentModeChange('paid_in_full')}
                      >
                        <strong>已結清</strong>
                      </button>
                    </div>

                    {form.paymentStatus === 'unpaid' && (
                      <div className="deposit-subpanel">
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div className="alloc-mini-field">
                            <span>匯款期限</span>
                            <SmartDateInput
                              id="input-deposit-due-date"
                              ariaLabel="匯款期限"
                              value={form.depositDueDate}
                              className="smart-date-compact"
                              onChange={(nextDue) =>
                                setForm((prev) => ({
                                  ...prev,
                                  depositDueDate: nextDue,
                                }))
                              }
                            />
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {[
                              { label: '明天', days: 1 },
                              { label: '後天', days: 2 },
                              { label: '3天後', days: 3 },
                            ].map((opt) => {
                              const targetDate = addDaysISO(todayISO, opt.days);
                              return (
                                <button
                                  key={opt.days}
                                  type="button"
                                  className={`btn btn-sm ${
                                    form.depositDueDate === targetDate
                                      ? 'btn-primary'
                                      : 'btn-secondary'
                                  }`}
                                  onClick={() =>
                                    setForm((prev) => ({
                                      ...prev,
                                      depositDueDate: targetDate,
                                    }))
                                  }
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {form.paymentStatus === 'deposit_paid' && (
                      <div className="deposit-subpanel">
                        <div className="form-grid-2">
                          <label className="field-group">
                            <span className="field-label">實收訂金（NT$）</span>
                            <input
                              id="input-deposit-paid"
                              type="number"
                              min={0}
                              step={1}
                              inputMode="numeric"
                              className="input tabular-nums"
                              value={form.depositPaid}
                              onChange={(e) => {
                                const val = Math.max(
                                  0,
                                  Number(e.target.value) || 0
                                );
                                setForm((prev) => ({
                                  ...prev,
                                  depositPaid: val,
                                  paymentStatus:
                                    prev.totalAmount > 0 &&
                                    val >= prev.totalAmount
                                      ? 'paid_in_full'
                                      : 'deposit_paid',
                                }));
                              }}
                            />
                          </label>

                          <label className="field-group">
                            <span className="field-label">帳號後四碼</span>
                            <input
                              id="input-transfer-last4"
                              name="transferLastFour"
                              type="text"
                              maxLength={8}
                              autoComplete="off"
                              spellCheck={false}
                              className="input tabular-nums"
                              placeholder="選填"
                              value={form.transferLastFour || ''}
                              onChange={(e) =>
                                setForm((prev) => ({
                                  ...prev,
                                  transferLastFour: e.target.value,
                                }))
                              }
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {form.paymentStatus === 'paid_in_full' && (
                      <div className="deposit-subpanel">
                        <div
                          className="form-grid-2"
                          style={{ alignItems: 'center' }}
                        >
                          <div
                            className="tabular-nums"
                            style={{
                              fontSize: '0.9375rem',
                              color: 'var(--success-fg)',
                              fontWeight: 600,
                            }}
                          >
                            全額已結清 {formatCurrencyTWD(form.totalAmount)}
                          </div>
                          <select
                            aria-label="全額收款方式"
                            className="select"
                            value={form.balancePaymentMethod || 'bank_transfer'}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                balancePaymentMethod: e.target
                                  .value as PaymentMethod,
                              }))
                            }
                          >
                            {PAYMENT_METHOD_ORDER.map((m) => (
                              <option key={m} value={m}>
                                收款方式：{PAYMENT_METHOD_LABELS[m]}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>

                  {editingBooking && (
                    <label className="field-group">
                      <span className="field-label">住房狀態</span>
                      <select
                        id="select-booking-status"
                        className="select"
                        value={form.status}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            status: e.target.value as BookingStatus,
                          }))
                        }
                      >
                        {(
                          Object.keys(BOOKING_STATUS_LABELS) as BookingStatus[]
                        ).map((st) => (
                          <option key={st} value={st}>
                            {BOOKING_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT STICKY SUMMARY COLUMN (1:1 Native Preno Summary Card) */}
            <aside className="preno-nb-summary-col" aria-label="訂房摘要">
              <div className="preno-native-surface preno-nb-summary-card">
                <h2 className="preno-nb-summary-title">摘要</h2>

                <dl className="preno-nb-summary-list tabular-nums">
                  <div className="preno-nb-summary-row">
                    <dt>住宿晚數</dt>
                    <dd>{nights > 0 ? `${nights} 晚` : '—'}</dd>
                  </div>
                  <div className="preno-nb-summary-row">
                    <dt>預訂客房</dt>
                    <dd>{selectedRoomSummary}</dd>
                  </div>
                  <div className="preno-nb-summary-row">
                    <dt>入住人數</dt>
                    <dd>
                      {form.adults} 大
                      {form.children > 0 ? ` ${form.children} 小` : ''}
                    </dd>
                  </div>
                  <div className="preno-nb-summary-row">
                    <dt>訂房來源</dt>
                    <dd>
                      {BOOKING_SOURCE_LABELS[form.bookingSource || 'phone']}
                    </dd>
                  </div>
                  {totalDiscount > 0 && (
                    <div className="preno-nb-summary-row is-discount">
                      <dt>房價折抵</dt>
                      <dd>- {formatCurrencyTWD(totalDiscount)}</dd>
                    </div>
                  )}
                </dl>

                <div className="preno-nb-summary-total tabular-nums">
                  <span>總計</span>
                  <strong>{formatCurrencyTWD(form.totalAmount)}</strong>
                </div>

                <div className="preno-nb-summary-balance tabular-nums">
                  <span>待收尾款</span>
                  <span>{formatCurrencyTWD(balanceDue)}</span>
                </div>

                <div className="preno-nb-summary-actions">
                  <button
                    id="btn-submit-booking"
                    type="submit"
                    className="btn btn-success btn-lg"
                    style={{ width: '100%' }}
                    disabled={
                      submitting ||
                      form.roomIds.length === 0 ||
                      (selectedConflicts.length > 0 &&
                        form.status !== 'cancelled')
                    }
                  >
                    {submitting
                      ? '儲存中…'
                      : editingBooking
                        ? '儲存訂房變更'
                        : `確認訂房（${form.roomIds.length} 間）`}
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ width: '100%' }}
                    onClick={onClose}
                    disabled={submitting}
                  >
                    取消返回
                  </button>
                </div>
              </div>
            </aside>
          </div>
        </form>
      </div>
    </div>
  );
}
