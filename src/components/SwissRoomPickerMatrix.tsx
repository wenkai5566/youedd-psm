import { Check, Lock, User } from 'lucide-react';
import { groupRoomsByBuilding } from '../domain/roomLayout';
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
 * Option 2 — Linear / Preno Compact Dense Single-Row Room Picker:
 * Dynamically grouped by building with zero hardcoded room codes.
 * Keeps long room names, capacities, nightly rates, and conflict guest names 100% readable.
 */
export function SwissRoomPickerMatrix({
  rooms,
  selectedRoomIds,
  conflictMap,
  allowSelectConflicted = false,
  showRate = true,
  onToggleRoom,
}: SwissRoomPickerMatrixProps) {
  const groups = groupRoomsByBuilding(rooms);
  const selectedSet = new Set(selectedRoomIds);

  return (
    <div className="dense-rooms-wrap is-picker">
      <div className="dense-rooms-grid">
        {groups.map((group) => (
          <section
            key={group.building}
            className="dense-room-card"
            aria-label={group.title}
          >
            <div className="dense-room-card-head">
              <span className="dense-room-card-title">{group.title}</span>
              <span className="dense-room-card-meta tabular-nums">
                {group.items.length} 間
              </span>
            </div>

            <div className="dense-room-list">
              {group.items.map((room) => {
                const isSelected = selectedSet.has(room.id);
                const conflict = conflictMap?.get(room.id);
                const isBlocked = conflict?.kind === 'block';
                const isDisabled =
                  Boolean(conflict) && !isSelected && !allowSelectConflicted;

                const toneClass = isSelected
                  ? 'tone-selected'
                  : conflict
                    ? isBlocked
                      ? 'tone-blocked'
                      : 'tone-conflicted'
                    : 'tone-vacant';

                const capText = room.rateTiers
                  ? `${room.standardCapacity}~${room.maxCapacity}人`
                  : `${room.standardCapacity}人`;

                const rateText = room.rateTiers
                  ? `$${room.standardRate.toLocaleString()}起`
                  : `$${room.standardRate.toLocaleString()}`;

                const tooltip = conflict
                  ? isBlocked
                    ? `${room.name}｜${conflict.detail}`
                    : `${room.name}｜已預訂：${conflict.detail}`
                  : `${room.name}（${capText}）`;

                return (
                  <button
                    key={room.id}
                    type="button"
                    disabled={isDisabled}
                    aria-pressed={isSelected}
                    className={`dense-room-row is-picker-row ${toneClass}`}
                    title={tooltip}
                    onClick={() => onToggleRoom(room.id)}
                  >
                    <div className="dense-row-left">
                      <span
                        className={`dense-pick-box ${isSelected ? 'is-checked' : ''} ${
                          conflict && !isSelected ? 'is-disabled' : ''
                        }`}
                        aria-hidden="true"
                      >
                        {isSelected ? (
                          <Check size={11} strokeWidth={3} />
                        ) : conflict ? (
                          isBlocked ? (
                            <Lock size={10} />
                          ) : (
                            <User size={11} />
                          )
                        ) : null}
                      </span>

                      <span className="dense-floor-pill tabular-nums">
                        {room.floorLabel}
                      </span>
                      <strong className="dense-room-name">{room.code}</strong>
                      <span className="dense-cap-inline tabular-nums">
                        {capText}
                      </span>
                    </div>

                    <div className="dense-row-right">
                      {conflict ? (
                        <>
                          <span className="dense-row-detail is-muted">
                            {conflict.shortLabel || (isBlocked ? '鎖房' : conflict.detail)}
                          </span>
                          <span
                            className={`dense-status-pill ${
                              isBlocked ? 'tone-blocked' : 'tone-conflicted'
                            }`}
                          >
                            {isBlocked ? '鎖房' : '已訂'}
                          </span>
                        </>
                      ) : showRate ? (
                        <span className="dense-rate-text tabular-nums">
                          {rateText}
                        </span>
                      ) : (
                        <span className="dense-status-pill tone-vacant">
                          {isSelected ? '已選' : '可鎖'}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
