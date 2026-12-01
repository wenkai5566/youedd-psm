import { useMemo, useState } from 'react';
import { Check, CheckCheck, Sparkles } from 'lucide-react';
import { getTodayISO } from '../domain/bookingLogic';
import { groupRoomsByBuilding } from '../domain/roomLayout';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import type {
  Booking,
  HousekeepingStatus,
  Room,
  RoomBlock,
} from '../types/domain';

interface HousekeepingViewProps {
  rooms: Room[];
  bookings: Booking[];
  roomBlocks: RoomBlock[];
  onToggleHousekeeping: (
    roomId: string,
    nextStatus: HousekeepingStatus
  ) => Promise<void>;
}

type HkFilter = 'all' | 'dirty' | 'clean';
const HK_FILTER_ORDER: HkFilter[] = ['all', 'dirty', 'clean'];

export function HousekeepingView({
  rooms,
  bookings,
  roomBlocks,
  onToggleHousekeeping,
}: HousekeepingViewProps) {
  const todayISO = getTodayISO();
  const [filter, setFilter] = useState<HkFilter>('all');

  const hkSwipe = useSwipeGesture({
    onSwipeLeft: () =>
      setFilter((prev) => {
        const idx = HK_FILTER_ORDER.indexOf(prev);
        return HK_FILTER_ORDER[Math.min(HK_FILTER_ORDER.length - 1, idx + 1)];
      }),
    onSwipeRight: () =>
      setFilter((prev) => {
        const idx = HK_FILTER_ORDER.indexOf(prev);
        return HK_FILTER_ORDER[Math.max(0, idx - 1)];
      }),
  });

  const handleSelectFilter = (nextFilter: HkFilter) => {
    const curIdx = HK_FILTER_ORDER.indexOf(filter);
    const nextIdx = HK_FILTER_ORDER.indexOf(nextFilter);
    if (nextIdx !== curIdx) {
      hkSwipe.triggerSlide(nextIdx > curIdx ? 'next' : 'prev');
    }
    setFilter(nextFilter);
  };

  const activeRooms = useMemo(() => rooms.filter((r) => r.isActive), [rooms]);

  const roomContextMap = useMemo(() => {
    const active = bookings.filter((b) => b.status !== 'cancelled');
    const map = new Map<
      string,
      {
        departing?: Booking;
        arriving?: Booking;
        staying?: Booking;
        block?: RoomBlock;
      }
    >();

    for (const room of activeRooms) {
      map.set(room.id, {});
    }

    for (const b of active) {
      for (const rid of b.roomIds) {
        const entry = map.get(rid);
        if (!entry) continue;
        if (b.checkOutDate === todayISO) entry.departing = b;
        if (b.checkInDate === todayISO) entry.arriving = b;
        if (b.checkInDate < todayISO && b.checkOutDate > todayISO) {
          entry.staying = b;
        }
      }
    }

    for (const blk of roomBlocks) {
      if (blk.startDate <= todayISO && blk.endDate > todayISO) {
        const entry = map.get(blk.roomId);
        if (entry) entry.block = blk;
      }
    }

    return map;
  }, [activeRooms, bookings, roomBlocks, todayISO]);

  const dirtyCount = activeRooms.filter(
    (r) => r.housekeepingStatus === 'dirty'
  ).length;
  const cleanCount = activeRooms.length - dirtyCount;

  const filteredRooms = useMemo(() => {
    if (filter === 'all') return activeRooms;
    return activeRooms.filter((r) => r.housekeepingStatus === filter);
  }, [activeRooms, filter]);

  const groups = useMemo(
    () => groupRoomsByBuilding(filteredRooms),
    [filteredRooms]
  );

  const handleMarkAllClean = async () => {
    const dirtyRooms = activeRooms.filter(
      (r) => r.housekeepingStatus === 'dirty'
    );
    for (const r of dirtyRooms) {
      await onToggleHousekeeping(r.id, 'clean');
    }
  };

  return (
    <section className="preno-page" aria-label="房務清潔管理">
      <div className="preno-topbar">
        <div className="preno-topbar-left">
          <h2 className="preno-topbar-title">房務清潔</h2>
          <span className="preno-topbar-sub tabular-nums">
            共 {activeRooms.length} 間・待打掃 {dirtyCount} 間
          </span>
        </div>

        {dirtyCount > 0 && (
          <button
            id="btn-mark-all-clean"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleMarkAllClean()}
          >
            <CheckCheck size={15} />
            全部標為已清潔
          </button>
        )}
      </div>

      <div className="preno-underline-tabs" role="tablist" aria-label="房務篩選">
        {(
          [
            { id: 'all', label: '全部房間', count: activeRooms.length },
            { id: 'dirty', label: '待打掃', count: dirtyCount },
            { id: 'clean', label: '已清潔', count: cleanCount },
          ] as Array<{ id: HkFilter; label: string; count: number }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            className={`preno-tab-btn ${filter === tab.id ? 'active' : ''}`}
            onClick={() => handleSelectFilter(tab.id)}
          >
            <span>{tab.label}</span>
            <span className="preno-tab-count tabular-nums">{tab.count}</span>
          </button>
        ))}
      </div>

      <div
        className="preno-page-scroll swiss-page-body swipe-stage"
        {...hkSwipe.swipeHandlers}
      >
        <div
          key={`${filter}-${hkSwipe.slideTick}`}
          className={hkSwipe.slideClassName}
          style={hkSwipe.dragStyle}
        >
          {filteredRooms.length === 0 ? (
            <div className="preno-empty swiss-surface-card">
              <Sparkles size={28} color="var(--brand-teal)" />
              <div className="preno-empty-title">
                {filter === 'dirty'
                  ? '所有房間皆已清潔完成'
                  : '目前無符合條件的房間'}
              </div>
            </div>
          ) : (
            <div className="dense-rooms-wrap">
              <div className="dense-hk-hint">
                點選任一房間列即可快速切換「待打掃 ↔ 已清潔」
              </div>

              <div className="dense-rooms-grid">
                {groups.map((group) => {
                  const groupDirty = group.items.filter(
                    (r) => r.housekeepingStatus === 'dirty'
                  ).length;

                  return (
                    <section
                      key={group.building}
                      className="dense-room-card"
                      aria-label={group.title}
                    >
                      <div className="dense-room-card-head">
                        <span className="dense-room-card-title">
                          {group.title}
                        </span>
                        <span className="dense-room-card-meta tabular-nums">
                          {groupDirty > 0
                            ? `待打掃 ${groupDirty} / ${group.items.length} 間`
                            : `${group.items.length} 間全淨`}
                        </span>
                      </div>

                      <div className="dense-room-list">
                        {group.items.map((room) => {
                          const ctx = roomContextMap.get(room.id);
                          const isDirty = room.housekeepingStatus === 'dirty';
                          const isTurnover = Boolean(
                            ctx?.departing && ctx?.arriving
                          );

                          let contextText = '今日空房';
                          if (ctx?.block) {
                            contextText = `鎖房：${ctx.block.reason}`;
                          } else if (isTurnover) {
                            contextText = `退→入 ${ctx?.arriving?.guestName ?? ''}`;
                          } else if (ctx?.departing) {
                            contextText = `退 ${ctx.departing.guestName}`;
                          } else if (ctx?.arriving) {
                            contextText = `入 ${ctx.arriving.guestName}`;
                          } else if (ctx?.staying) {
                            contextText = `續住 ${ctx.staying.guestName}`;
                          }

                          const tone = isDirty
                            ? isTurnover
                              ? 'overdue'
                              : 'awaiting'
                            : 'clean';

                          return (
                            <button
                              key={room.id}
                              type="button"
                              aria-pressed={isDirty}
                              className={`dense-room-row tone-${tone}`}
                              title={`${room.name}｜${isDirty ? '待打掃（點擊標為已清潔）' : '已清潔（點擊標為待打掃）'}｜${contextText}`}
                              onClick={() =>
                                void onToggleHousekeeping(
                                  room.id,
                                  isDirty ? 'clean' : 'dirty'
                                )
                              }
                            >
                              <div className="dense-row-left">
                                <span className="dense-floor-pill tabular-nums">
                                  {room.floorLabel}
                                </span>
                                <strong className="dense-room-name">
                                  {room.code}
                                </strong>
                              </div>

                              <div className="dense-row-right">
                                <span
                                  className={`dense-row-detail ${
                                    contextText === '今日空房' ? 'is-vacant' : ''
                                  }`}
                                >
                                  {contextText}
                                </span>

                                <span className={`dense-status-pill tone-${tone}`}>
                                  {isDirty ? (
                                    <Sparkles size={11} aria-hidden="true" />
                                  ) : (
                                    <Check
                                      size={11}
                                      strokeWidth={2.8}
                                      aria-hidden="true"
                                    />
                                  )}
                                  {isDirty
                                    ? isTurnover
                                      ? '交接優先'
                                      : '待打掃'
                                    : '已清潔'}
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
          )}
        </div>
      </div>
    </section>
  );
}
