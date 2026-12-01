import { Lock } from 'lucide-react';
import {
  BOOKING_STATUS_LABELS,
  HOUSEKEEPING_LABELS,
} from '../constants/labels';
import { getDepositTrackingState } from '../domain/bookingLogic';
import { groupRoomsByBuilding } from '../domain/roomLayout';
import type { Booking, Room, RoomBlock } from '../types/domain';

interface RoomStatusMatrixProps {
  rooms: Room[];
  stayMap: Map<string, Booking>;
  departMap?: Map<string, Booking>;
  blockMap: Map<string, RoomBlock>;
  vacantPriceMap?: Map<string, number>;
  nights?: number;
  todayISO: string;
  compact?: boolean;
  onSelectVacant: (room: Room) => void;
  onInspectBooking: (booking: Booking) => void;
  onInspectRoomBlock: (block: RoomBlock) => void;
}

type RowTone =
  | 'vacant'
  | 'confirmed'
  | 'checked_in'
  | 'awaiting'
  | 'overdue'
  | 'checked_out'
  | 'blocked';

function resolveRoomTone(
  staying: Booking | undefined,
  block: RoomBlock | undefined,
  todayISO: string
): { tone: RowTone; statusLabel: string } {
  if (!staying && block) {
    return { tone: 'blocked', statusLabel: '鎖房' };
  }
  if (!staying) {
    return { tone: 'vacant', statusLabel: '空房' };
  }
  const depState = getDepositTrackingState(staying, todayISO);
  if (staying.status === 'checked_out') {
    return { tone: 'checked_out', statusLabel: BOOKING_STATUS_LABELS.checked_out };
  }
  if (depState === 'deposit_overdue') {
    return { tone: 'overdue', statusLabel: '逾期未匯' };
  }
  if (staying.status === 'checked_in') {
    return { tone: 'checked_in', statusLabel: BOOKING_STATUS_LABELS.checked_in };
  }
  if (depState === 'awaiting_deposit') {
    return { tone: 'awaiting', statusLabel: '待付訂金' };
  }
  return { tone: 'confirmed', statusLabel: BOOKING_STATUS_LABELS.confirmed };
}

/**
 * Option 2 — Linear / Preno Compact Dense Single-Row Room Status List:
 * Dynamically grouped by building (2-column side-by-side on wide containers, single column on mobile).
 * Scales cleanly to any room count with zero truncation of long room names or guest names.
 */
export function RoomStatusMatrix({
  rooms,
  stayMap,
  departMap,
  blockMap,
  vacantPriceMap,
  nights = 1,
  todayISO,
  compact = false,
  onSelectVacant,
  onInspectBooking,
  onInspectRoomBlock,
}: RoomStatusMatrixProps) {
  const groups = groupRoomsByBuilding(rooms);

  return (
    <div className={`dense-rooms-wrap ${compact ? 'is-compact' : ''}`}>
      <div className="dense-rooms-grid">
        {groups.map((group) => {
          const vacantInGroup = group.items.filter(
            (r) => !stayMap.has(r.id) && !blockMap.has(r.id)
          ).length;

          return (
            <section
              key={group.building}
              className="dense-room-card"
              aria-label={group.title}
            >
              <div className="dense-room-card-head">
                <span className="dense-room-card-title">{group.title}</span>
                <span className="dense-room-card-meta tabular-nums">
                  空 {vacantInGroup} / {group.items.length} 間
                </span>
              </div>

              <div className="dense-room-list">
                {group.items.map((room) => {
                  const staying = stayMap.get(room.id);
                  const departing = departMap?.get(room.id);
                  const activeBlock = blockMap.get(room.id);
                  const isDirty = room.housekeepingStatus === 'dirty';
                  const { tone, statusLabel } = resolveRoomTone(
                    staying,
                    activeBlock,
                    todayISO
                  );
                  const stayPrice = vacantPriceMap?.get(room.id);

                  const handleClick = () => {
                    if (!staying && activeBlock) {
                      onInspectRoomBlock(activeBlock);
                      return;
                    }
                    if (staying) {
                      onInspectBooking(staying);
                      return;
                    }
                    onSelectVacant(room);
                  };

                  const capText = room.rateTiers
                    ? `${room.standardCapacity}~${room.maxCapacity}人`
                    : `${room.standardCapacity}人`;

                  const tooltip = staying
                    ? `${room.name}｜${statusLabel}：${staying.guestName}`
                    : activeBlock
                      ? `${room.name}｜鎖房：${activeBlock.reason}`
                      : `${room.name}｜空房（${HOUSEKEEPING_LABELS[room.housekeepingStatus]}）${
                          stayPrice !== undefined
                            ? `｜${nights}晚 $${stayPrice.toLocaleString()}`
                            : ''
                        }`;

                  return (
                    <button
                      key={room.id}
                      type="button"
                      className={`dense-room-row tone-${tone}`}
                      title={tooltip}
                      onClick={handleClick}
                    >
                      <div className="dense-row-left">
                        <span className="dense-floor-pill tabular-nums">
                          {room.floorLabel}
                        </span>
                        <strong className="dense-room-name">{room.code}</strong>
                        {isDirty && (
                          <span
                            className="swiss-dirty-dot"
                            title="待清掃"
                            aria-label="待清掃"
                          />
                        )}
                        {!staying && !activeBlock && departing && (
                          <span className="dense-turnover-tag">上午退</span>
                        )}
                      </div>

                      <div className="dense-row-right">
                        {staying ? (
                          <span className="dense-row-detail">
                            {staying.guestName}
                          </span>
                        ) : activeBlock ? (
                          <span className="dense-row-detail is-muted">
                            {activeBlock.reason}
                          </span>
                        ) : stayPrice !== undefined ? (
                          <span className="dense-rate-text tabular-nums">
                            {capText} · ${stayPrice.toLocaleString()}
                          </span>
                        ) : (
                          <span className="dense-row-detail is-vacant tabular-nums">
                            {capText}
                          </span>
                        )}

                        <span className={`dense-status-pill tone-${tone}`}>
                          {!staying && activeBlock && (
                            <Lock size={10} aria-hidden="true" />
                          )}
                          {!staying && !activeBlock && nights > 1
                            ? '可連住'
                            : statusLabel}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
