import { useMemo, useState, type FormEvent } from 'react';
import { ChevronRight, Edit3, Lock, Plus, Trash2, X } from 'lucide-react';
import { BUILDING_LABELS, WEEKDAY_ZH } from '../constants/labels';
import {
  formatCurrencyTWD,
  formatShortDateZh,
  getNightsCount,
  getTodayISO,
} from '../domain/bookingLogic';
import type {
  BuildingZone,
  RateTier,
  Room,
  RoomBlock,
  RoomInput,
} from '../types/domain';
import { ConfirmDialog } from './ConfirmDialog';
import { NativeModalDialog } from './NativeModalDialog';
import type { RoomBlockDraftPreset } from './RoomBlockModal';

interface RoomsManagerViewProps {
  rooms: Room[];
  roomBlocks: RoomBlock[];
  onSaveRoom: (input: RoomInput, existingRoomId?: string) => Promise<void>;
  onDeleteRoom: (roomId: string) => Promise<void>;
  onCreateRoomBlock: (preset?: RoomBlockDraftPreset) => void;
  onInspectRoomBlock: (block: RoomBlock) => void;
}

const EMPTY_ROOM_INPUT: RoomInput = {
  code: '',
  name: '',
  building: 'xinyue',
  floorLabel: '1F',
  roomType: '',
  standardCapacity: 2,
  maxCapacity: 3,
  standardRate: 2500,
  weekendRate: 3000,
  rateTiers: [],
  connectingRoomId: undefined,
  housekeepingStatus: 'clean',
  sortOrder: 15,
  notes: '',
  isActive: true,
};

export function RoomsManagerView({
  rooms,
  roomBlocks,
  onSaveRoom,
  onDeleteRoom,
  onCreateRoomBlock,
  onInspectRoomBlock,
}: RoomsManagerViewProps) {
  const todayISO = getTodayISO();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [form, setForm] = useState<RoomInput>(EMPTY_ROOM_INPUT);
  const [saving, setSaving] = useState(false);
  const [pendingDeleteRoom, setPendingDeleteRoom] = useState<Room | null>(null);

  const roomMap = useMemo(
    () => new Map(rooms.map((room) => [room.id, room])),
    [rooms]
  );

  const upcomingBlocks = useMemo(
    () =>
      roomBlocks
        .filter((blk) => blk.endDate > todayISO)
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [roomBlocks, todayISO]
  );

  const openCreate = () => {
    setEditingRoom(null);
    setForm({
      ...EMPTY_ROOM_INPUT,
      sortOrder: rooms.length + 1,
    });
    setModalOpen(true);
  };

  const openEdit = (room: Room) => {
    setEditingRoom(room);
    setForm({
      code: room.code,
      name: room.name,
      building: room.building,
      floorLabel: room.floorLabel,
      roomType: room.roomType,
      standardCapacity: room.standardCapacity,
      maxCapacity: room.maxCapacity,
      standardRate: room.standardRate,
      weekendRate: room.weekendRate,
      rateTiers: room.rateTiers ? room.rateTiers.map((t) => ({ ...t })) : [],
      connectingRoomId: room.connectingRoomId,
      housekeepingStatus: room.housekeepingStatus,
      sortOrder: room.sortOrder,
      notes: room.notes,
      isActive: room.isActive,
    });
    setModalOpen(true);
  };

  const updateTier = (index: number, patch: Partial<RateTier>) => {
    setForm((prev) => {
      const next = [...(prev.rateTiers || [])];
      next[index] = { ...next[index], ...patch };
      return { ...prev, rateTiers: next };
    });
  };

  const addTier = () => {
    setForm((prev) => ({
      ...prev,
      rateTiers: [
        ...(prev.rateTiers || []),
        {
          label: '4人入住',
          maxGuests: Math.max(4, prev.maxCapacity),
          standardRate: prev.standardRate + 500,
          weekendRate: prev.weekendRate + 500,
        },
      ],
    }));
  };

  const removeTier = (index: number) => {
    setForm((prev) => ({
      ...prev,
      rateTiers: (prev.rateTiers || []).filter((_, idx) => idx !== index),
    }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.code.trim() || !form.name.trim() || !form.roomType.trim()) {
      return;
    }
    try {
      setSaving(true);
      const cleanedTiers = (form.rateTiers || []).filter(
        (t) => t.label.trim() && t.maxGuests > 0
      );
      await onSaveRoom(
        {
          ...form,
          code: form.code.trim(),
          name: form.name.trim(),
          roomType: form.roomType.trim(),
          floorLabel: form.floorLabel.trim() || '1F',
          notes: form.notes.trim(),
          rateTiers: cleanedTiers.length > 0 ? cleanedTiers : undefined,
          connectingRoomId: form.connectingRoomId || undefined,
        },
        editingRoom?.id
      );
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (room: Room) => {
    setPendingDeleteRoom(room);
  };

  const xinyueRooms = rooms.filter((r) => r.building === 'xinyue');
  const youdeRooms = rooms.filter((r) => r.building === 'youde');

  return (
    <section aria-label="房型與房價管理">
      <div className="preno-settings-bar preno-rooms-toolbar">
        <div className="preno-rooms-toolbar-count">
          管理中房型：
          <strong className="tabular-nums" style={{ color: 'var(--ink-primary)' }}>
            共 {rooms.length} 間
          </strong>
        </div>

        <div className="preno-rooms-toolbar-actions">
          <button
            id="btn-open-room-block"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onCreateRoomBlock({ startDate: todayISO })}
          >
            <Lock size={14} />
            新增鎖房
          </button>

          <button
            id="btn-add-room"
            type="button"
            className="btn btn-primary btn-sm"
            onClick={openCreate}
          >
            <Plus size={15} />
            新增房型
          </button>
        </div>
      </div>

      {/* Room Blocks / Maintenance Schedule Card */}
      <div className="preno-room-group swiss-surface-card" aria-label="鎖房與維修排程">
        <div className="preno-list-section-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Lock size={14} color="var(--ink-secondary)" />
            鎖房／維修排程
          </span>
          <span className="swiss-section-meta tabular-nums">
            {upcomingBlocks.length} 筆進行中／預約
          </span>
        </div>

        {upcomingBlocks.length === 0 ? (
          <div
            style={{
              padding: '14px 16px',
              fontSize: 13.5,
              color: 'var(--ink-muted)',
            }}
          >
            目前沒有鎖房或維修排程。若需暫停特定日期排房，請點擊右上「新增鎖房」。
          </div>
        ) : (
          <div className="preno-flat-list">
            {upcomingBlocks.map((block) => {
              const room = roomMap.get(block.roomId);
              const nights = getNightsCount(block.startDate, block.endDate);
              const isActiveNow =
                block.startDate <= todayISO && block.endDate > todayISO;

              return (
                <div
                  key={block.id}
                  className="preno-flat-row preno-room-mgr-row"
                  role="button"
                  tabIndex={0}
                  onClick={() => onInspectRoomBlock(block)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onInspectRoomBlock(block);
                    }
                  }}
                >
                  <div className="preno-room-mgr-main">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span className="swiss-inline-room-pill">
                        {room?.code || block.roomId}
                      </span>
                      <strong style={{ fontSize: 15 }}>{block.reason}</strong>
                      <span
                        className={`preno-mini-state ${
                          isActiveNow ? 'state-awaiting' : 'state-checked_out'
                        }`}
                      >
                        {isActiveNow ? '鎖房中' : '預約鎖房'}
                      </span>
                    </div>
                    <div
                      className="tabular-nums"
                      style={{
                        fontSize: 13,
                        color: 'var(--ink-muted)',
                        marginTop: 2,
                      }}
                    >
                      {formatShortDateZh(block.startDate, WEEKDAY_ZH)} →{' '}
                      {formatShortDateZh(block.endDate, WEEKDAY_ZH)}（共 {nights} 晚）
                      {room ? `・${room.name}` : ''}
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      flexShrink: 0,
                      color: 'var(--ink-muted)',
                      fontSize: 13,
                    }}
                  >
                    <span>編輯／解除</span>
                    <ChevronRight size={16} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Native Preno Unified "Room types & rooms" Flat Card */}
      <div className="preno-native-surface preno-settings-rooms-card">
        <div className="preno-settings-card-head">
          <h2>房型與客房清單</h2>
        </div>

        {[
          { title: BUILDING_LABELS.xinyue, list: xinyueRooms },
          { title: BUILDING_LABELS.youde, list: youdeRooms },
        ].map((section) => (
          <div key={section.title} className="preno-settings-room-group">
            <div className="preno-settings-room-group-head">
              <strong className="preno-link-text">{section.title}</strong>
              <span className="preno-td-muted tabular-nums">
                （{section.list.length} 間）
              </span>
            </div>

            <div className="preno-flat-list">
              {section.list.map((room) => (
                <div
                  key={room.id}
                  className={`preno-flat-row preno-room-mgr-row ${
                    room.isActive ? '' : 'is-inactive'
                  }`}
                >
                  <div className="preno-room-mgr-main">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <button
                        type="button"
                        className="preno-inline-link-btn preno-settings-room-link"
                        onClick={() => openEdit(room)}
                      >
                        {room.name.startsWith(room.code)
                          ? room.name
                          : `${room.code}・${room.name}`}
                      </button>
                      <span className="preno-td-muted tabular-nums">
                        （{room.floorLabel} · 標準 {room.standardCapacity} 人 / 上限{' '}
                        {room.maxCapacity} 人）
                      </span>
                      {!room.isActive && (
                        <span className="pill pill-cancelled">已停用</span>
                      )}
                    </div>
                  </div>

                  <div className="preno-room-mgr-rates tabular-nums">
                    {room.rateTiers && room.rateTiers.length > 0 ? (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 2,
                          alignItems: 'flex-end',
                        }}
                      >
                        {room.rateTiers.map((tier) => (
                          <span key={tier.label} style={{ fontSize: '0.875rem' }}>
                            <strong>{tier.label}</strong> 平{' '}
                            {formatCurrencyTWD(tier.standardRate)} ／ 假{' '}
                            {formatCurrencyTWD(tier.weekendRate)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.9375rem' }}>
                        平日 <strong>{formatCurrencyTWD(room.standardRate)}</strong>
                        <span
                          style={{ margin: '0 8px', color: 'var(--border-strong)' }}
                        >
                          |
                        </span>
                        假日 <strong>{formatCurrencyTWD(room.weekendRate)}</strong>
                      </div>
                    )}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      flexShrink: 0,
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openEdit(room)}
                    >
                      <Edit3 size={14} />
                      編輯
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      style={{ color: 'var(--status-overdue)' }}
                      title="刪除房型"
                      aria-label={`刪除 ${room.code}`}
                      onClick={() => handleDelete(room)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}

        <div className="preno-settings-card-foot">
          <span className="preno-td-muted tabular-nums">
            目前共管理 <strong>{rooms.length}</strong> 間實體客房
          </span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={openCreate}
          >
            <Plus size={15} />
            新增房型
          </button>
        </div>
      </div>

      {modalOpen && (
        <NativeModalDialog
          labelledBy="room-modal-title"
          maxWidth={580}
          onClose={() => setModalOpen(false)}
        >
          <form className="modal-card" onSubmit={(e) => void handleSubmit(e)}>
            <div className="modal-header">
              <h2 id="room-modal-title" style={{ fontSize: 17, fontWeight: 700 }}>
                {editingRoom ? '編輯房型' : '新增房型'}
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="關閉"
                onClick={() => setModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <div className="form-grid-3">
                <label className="field-group">
                  <span className="field-label">
                    房號<span className="field-required">*</span>
                  </span>
                  <input
                    type="text"
                    className="input"
                    value={form.code}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, code: e.target.value }))
                    }
                    required
                  />
                </label>

                <label className="field-group">
                  <span className="field-label">館別</span>
                  <select
                    className="select"
                    value={form.building}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        building: e.target.value as BuildingZone,
                      }))
                    }
                  >
                    <option value="xinyue">{BUILDING_LABELS.xinyue}</option>
                    <option value="youde">{BUILDING_LABELS.youde}</option>
                  </select>
                </label>

                <label className="field-group">
                  <span className="field-label">樓層</span>
                  <input
                    type="text"
                    className="input"
                    value={form.floorLabel}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, floorLabel: e.target.value }))
                    }
                  />
                </label>
              </div>

              <div className="form-grid-2">
                <label className="field-group">
                  <span className="field-label">
                    房型名稱<span className="field-required">*</span>
                  </span>
                  <input
                    type="text"
                    className="input"
                    value={form.name}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    required
                  />
                </label>

                <label className="field-group">
                  <span className="field-label">
                    分類<span className="field-required">*</span>
                  </span>
                  <input
                    type="text"
                    className="input"
                    value={form.roomType}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, roomType: e.target.value }))
                    }
                    required
                  />
                </label>
              </div>

              <div className="form-grid-2">
                <label className="field-group">
                  <span className="field-label">平日價（NT$）</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    className="input tabular-nums"
                    value={form.standardRate}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        standardRate: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                  />
                </label>

                <label className="field-group">
                  <span className="field-label">假日價（NT$）</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    className="input tabular-nums"
                    value={form.weekendRate}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        weekendRate: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                  />
                </label>
              </div>

              <div
                style={{
                  padding: 12,
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 700 }}>
                    人數階梯價（選填）
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={addTier}
                  >
                    <Plus size={13} />
                    新增級距
                  </button>
                </div>

                {(form.rateTiers || []).map((tier, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1.2fr 0.7fr 1fr 1fr auto',
                      gap: 8,
                      alignItems: 'center',
                    }}
                  >
                    <input
                      type="text"
                      className="input"
                      placeholder="名稱"
                      value={tier.label}
                      onChange={(e) => updateTier(idx, { label: e.target.value })}
                    />
                    <input
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      className="input tabular-nums"
                      placeholder="人數"
                      value={tier.maxGuests}
                      onChange={(e) =>
                        updateTier(idx, {
                          maxGuests: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                    />
                    <input
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      className="input tabular-nums"
                      placeholder="平日"
                      value={tier.standardRate}
                      onChange={(e) =>
                        updateTier(idx, {
                          standardRate: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                    <input
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      className="input tabular-nums"
                      placeholder="假日"
                      value={tier.weekendRate}
                      onChange={(e) =>
                        updateTier(idx, {
                          weekendRate: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label="移除級距"
                      onClick={() => removeTier(idx)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="form-grid-2">
                <label className="field-group">
                  <span className="field-label">標準人數</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    step={1}
                    className="input tabular-nums"
                    value={form.standardCapacity}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        standardCapacity: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                  />
                </label>

                <label className="field-group">
                  <span className="field-label">人數上限</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    step={1}
                    className="input tabular-nums"
                    value={form.maxCapacity}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        maxCapacity: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                  />
                </label>
              </div>

              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, isActive: e.target.checked }))
                  }
                />
                開放排房
              </label>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setModalOpen(false)}
              >
                取消
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? '儲存中…' : '儲存'}
              </button>
            </div>
          </form>
        </NativeModalDialog>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteRoom)}
        tone="danger"
        title="確定刪除房型？"
        description={`確定要刪除房型「${pendingDeleteRoom?.name || ''}」嗎？若此房型仍有有效訂單將自動阻擋刪除。`}
        confirmLabel="確認刪除"
        onCancel={() => setPendingDeleteRoom(null)}
        onConfirm={async () => {
          const id = pendingDeleteRoom?.id;
          setPendingDeleteRoom(null);
          if (id) {
            await onDeleteRoom(id);
          }
        }}
      />
    </section>
  );
}
