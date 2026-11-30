import { Lock } from 'lucide-react';
import {
  BOOKING_STATUS_LABELS,
  BUILDING_LABELS,
  HOUSEKEEPING_LABELS,
} from '../constants/labels';
import { getDepositTrackingState } from '../domain/bookingLogic';
import type { Booking, Room, RoomBlock } from '../types/domain';

interface RoomStatusMatrixProps {
  rooms: Room[];
  stayMap: Map<string, Booking>;
  departMap?: Map<string, Booking>;
  blockMap: Map<string, RoomBlock>;
  todayISO: string;
  compact?: boolean;
  onSelectVacant: (room: Room) => void;
  onInspectBooking: (booking: Booking) => void;
  onInspectRoomBlock: (block: RoomBlock) => void;
}

const XINYUE_FLOOR_ROWS: ReadonlyArray<{
  floor: string;
  codes: readonly string[];
}> = [
  { floor: '3F', codes: ['E', 'E1', 'F'] },
  { floor: '2F', codes: ['C', 'C1', 'D', 'D1'] },
  { floor: '1F', codes: ['A', 'A1', 'B', 'B1'] },
];

const YOUDE_ORDER = [
  '獨棟別墅',
  '獨棟木屋',
  '景觀四人兩房木屋',
  '景觀4人木屋',
] as const;

type MatrixTone =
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
): { tone: MatrixTone; statusLabel: string } {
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

function getShortYoudeLabel(code: string): string {
  if (code === '景觀四人兩房木屋') return '景觀四人兩房';
  return code;
}

/**
 * Option A — Swiss Crisp Room Status Matrix (Preno × Apple HIG):
 * Displays all rooms in a clean, zero-scroll floor-banded matrix with subtle soft fills
 * and solid left accent bars. Shared across Mobile Floorplan and Calendar Day Details.
 */
export function RoomStatusMatrix({
  rooms,
  stayMap,
  departMap,
  blockMap,
  todayISO,
  compact = false,
  onSelectVacant,
  onInspectBooking,
  onInspectRoomBlock,
}: RoomStatusMatrixProps) {
  const byCode = new Map(rooms.map((r) => [r.code, r]));
  const placedIds = new Set<string>();

  const takeRoom = (code: string): Room | undefined => {
    const found = byCode.get(code);
    if (found) placedIds.add(found.id);
    return found;
  };

  const xinyueRows = XINYUE_FLOOR_ROWS.map((row) => ({
    floor: row.floor,
    items: row.codes.map(takeRoom).filter((r): r is Room => Boolean(r)),
  })).filter((row) => row.items.length > 0);

  const youdePrimary = YOUDE_ORDER.map(takeRoom).filter((r): r is Room =>
    Boolean(r)
  );

  const extraXinyue = rooms.filter(
    (r) => r.building === 'xinyue' && !placedIds.has(r.id)
  );
  const extraYoude = rooms.filter(
    (r) => r.building === 'youde' && !placedIds.has(r.id)
  );
  const allYoude = [...youdePrimary, ...extraYoude];

  const renderTile = (room: Room, isYoude = false) => {
    const staying = stayMap.get(room.id);
    const departing = departMap?.get(room.id);
    const activeBlock = blockMap.get(room.id);
    const isDirty = room.housekeepingStatus === 'dirty';
    const { tone, statusLabel } = resolveRoomTone(staying, activeBlock, todayISO);
    const displayCode = isYoude ? getShortYoudeLabel(room.code) : room.code;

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

    const tooltip = staying
      ? `${room.name}｜${statusLabel}：${staying.guestName}`
      : activeBlock
        ? `${room.name}｜鎖房：${activeBlock.reason}`
        : `${room.name}｜空房（${HOUSEKEEPING_LABELS[room.housekeepingStatus]}）`;

    return (
      <button
        key={room.id}
        type="button"
        className={`swiss-room-tile tone-${tone} ${isYoude ? 'is-wide' : ''}`}
        title={tooltip}
        onClick={handleClick}
      >
        <div className="swiss-room-top">
          <strong className="swiss-room-code">{displayCode}</strong>
          {isDirty && (
            <span
              className="swiss-dirty-dot"
              title="待清掃"
              aria-label="待清掃"
            />
          )}
        </div>

        {staying ? (
          <div className="swiss-room-body">
            <span className="swiss-room-status">{statusLabel}</span>
            <span className="swiss-room-guest">{staying.guestName}</span>
          </div>
        ) : activeBlock ? (
          <div className="swiss-room-body">
            <span className="swiss-room-status is-lock">
              <Lock size={10} aria-hidden="true" />
              鎖房
            </span>
            <span className="swiss-room-guest">{activeBlock.reason}</span>
          </div>
        ) : (
          <div className="swiss-room-body">
            {departing ? (
              <span className="swiss-room-turnover">上午退</span>
            ) : null}
            <span className="swiss-room-vacant">空房</span>
          </div>
        )}
      </button>
    );
  };

  return (
    <div className={`swiss-matrix-wrap ${compact ? 'is-compact' : ''}`}>
      {(xinyueRows.length > 0 || extraXinyue.length > 0) && (
        <section className="swiss-section" aria-label={BUILDING_LABELS.xinyue}>
          <div className="swiss-section-title">
            <span>{BUILDING_LABELS.xinyue}</span>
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
        </section>
      )}

      {allYoude.length > 0 && (
        <section className="swiss-section" aria-label={BUILDING_LABELS.youde}>
          <div className="swiss-section-title">
            <span>{BUILDING_LABELS.youde}・獨棟木屋區</span>
          </div>
          <div className="swiss-youde-grid">
            {allYoude.map((room) => renderTile(room, true))}
          </div>
        </section>
      )}
    </div>
  );
}
