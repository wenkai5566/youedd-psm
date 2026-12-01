import { Check, Lock } from 'lucide-react';
import { BUILDING_LABELS } from '../constants/labels';
import {
  getShortRoomLabel,
  groupRoomsBySwissLayout,
} from '../domain/roomLayout';
import type { Room } from '../types/domain';

export interface RoomPickerConflict {
  kind: 'booking' | 'block';
  detail: string;
  shortLabel?: string;
}

interface SwissRoomPickerMatrixProps {
  rooms: Room[];
  selectedRoomIds: string[];
  conflictMap?: Map<string, RoomPickerConflict>;
  allowSelectConflicted?: boolean;
  showRate?: boolean;
  onToggleRoom: (roomId: string) => void;
}

/**
 * Dense Swiss Floor-Banded 15-Room Picker Matrix (Preno × Apple HIG):
 * Mirrors RoomStatusMatrix floor layout (3F/2F/1F + Youde 2×2) so hosts use
 * one consistent spatial map across Floorplan, Calendar, Booking Form, and Room Block.
 */
export function SwissRoomPickerMatrix({
  rooms,
  selectedRoomIds,
  conflictMap,
  allowSelectConflicted = false,
  showRate = true,
  onToggleRoom,
}: SwissRoomPickerMatrixProps) {
  const { xinyueRows, extraXinyue, allYoude } = groupRoomsBySwissLayout(rooms);
  const selectedSet = new Set(selectedRoomIds);

  const renderTile = (room: Room, isYoude = false) => {
    const isSelected = selectedSet.has(room.id);
    const conflict = conflictMap?.get(room.id);
    const isBlocked = conflict?.kind === 'block';
    const isDisabled = Boolean(conflict) && !isSelected && !allowSelectConflicted;

    const toneClass = isSelected
      ? 'tone-selected'
      : conflict
        ? isBlocked
          ? 'tone-blocked'
          : 'tone-conflicted'
        : 'tone-vacant';

    const displayCode = isYoude ? getShortRoomLabel(room) : room.code;
    const tooltip = conflict
      ? isBlocked
        ? `${room.name}｜${conflict.detail}`
        : `${room.name}｜已預訂：${conflict.detail}`
      : `${room.name}（${room.rateTiers ? `${room.standardCapacity}~${room.maxCapacity}人` : `${room.standardCapacity}人`}）`;

    const subText = conflict
      ? conflict.shortLabel || (isBlocked ? '鎖房' : conflict.detail)
      : showRate
        ? room.rateTiers
          ? `$${room.standardRate.toLocaleString()}起`
          : `$${room.standardRate.toLocaleString()}`
        : room.rateTiers
          ? `${room.standardCapacity}~${room.maxCapacity}人`
          : `${room.standardCapacity}人`;

    return (
      <button
        key={room.id}
        type="button"
        disabled={isDisabled}
        aria-pressed={isSelected}
        className={`swiss-pick-tile ${toneClass} ${isYoude ? 'is-wide' : ''}`}
        title={tooltip}
        onClick={() => onToggleRoom(room.id)}
      >
        <div className="swiss-room-top">
          <strong className="swiss-room-code">{displayCode}</strong>
          {isSelected ? (
            <span className="swiss-pick-check" aria-hidden="true">
              <Check size={11} strokeWidth={3} />
            </span>
          ) : conflict ? (
            <span className="swiss-pick-state">
              {isBlocked ? <Lock size={10} aria-hidden="true" /> : '已訂'}
            </span>
          ) : null}
        </div>
        <span className="swiss-pick-sub tabular-nums">{subText}</span>
      </button>
    );
  };

  return (
    <div className="swiss-matrix-wrap is-picker">
      {(xinyueRows.length > 0 || extraXinyue.length > 0) && (
        <div className="swiss-section">
          <div className="swiss-section-title">
            <span>{BUILDING_LABELS.xinyue}</span>
            <span className="swiss-section-meta tabular-nums">
              {xinyueRows.reduce((s, r) => s + r.items.length, 0) +
                extraXinyue.length}{' '}
              間
            </span>
          </div>

          <div className="swiss-floor-stack">
            {xinyueRows.map((row) => (
              <div key={row.floor} className="swiss-floor-row">
                <span className="swiss-floor-badge tabular-nums">
                  {row.floor}
                </span>
                <div
                  className={`swiss-floor-tiles cols-${Math.min(4, Math.max(3, row.items.length))}`}
                >
                  {row.items.map((room) => renderTile(room, false))}
                </div>
              </div>
            ))}

            {extraXinyue.length > 0 && (
              <div className="swiss-floor-row">
                <span className="swiss-floor-badge">增</span>
                <div className="swiss-floor-tiles cols-4">
                  {extraXinyue.map((room) => renderTile(room, false))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {allYoude.length > 0 && (
        <div className="swiss-section">
          <div className="swiss-section-title">
            <span>{BUILDING_LABELS.youde}</span>
            <span className="swiss-section-meta tabular-nums">
              {allYoude.length} 間
            </span>
          </div>
          <div className="swiss-youde-grid">
            {allYoude.map((room) => renderTile(room, true))}
          </div>
        </div>
      )}
    </div>
  );
}
