import { useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Layers,
  ListChecks,
  Lock,
  MessageSquarePlus,
  Printer,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BUILDING_LABELS,
  HOUSEKEEPING_LABELS,
  HOUSEKEEPING_SECTION_META,
  WEEKDAY_ZH,
} from '../constants/labels';
import {
  addDaysISO,
  classifyHousekeepingSections,
  formatShortDateZh,
  getTodayISO,
  HOUSEKEEPING_SECTION_ORDER,
} from '../domain/bookingLogic';
import type {
  Booking,
  BuildingZone,
  HousekeepingRoomItem,
  HousekeepingStatus,
  Room,
  RoomBlock,
} from '../types/domain';
import { SmartDateInput } from './SmartDateInput';

interface HousekeepingViewProps {
  rooms: Room[];
  bookings: Booking[];
  roomBlocks: RoomBlock[];
  onUpdateHousekeeping: (
    roomId: string,
    status: HousekeepingStatus,
    note?: string
  ) => Promise<void>;
  onBulkUpdateHousekeeping: (
    roomIds: string[],
    status: HousekeepingStatus
  ) => Promise<void>;
  onInspectBooking: (booking: Booking) => void;
}

type GroupMode = 'workflow' | 'building';
type StatusFilter = 'all' | HousekeepingStatus;

const STATUS_OPTIONS: HousekeepingStatus[] = ['dirty', 'cleaning', 'clean'];

export function HousekeepingView({
  rooms,
  bookings,
  roomBlocks,
  onUpdateHousekeeping,
  onBulkUpdateHousekeeping,
  onInspectBooking,
}: HousekeepingViewProps) {
  const todayISO = getTodayISO();
  const tomorrowISO = addDaysISO(todayISO, 1);

  const [selectedDate, setSelectedDate] = useState<string>(todayISO);
  const [groupMode, setGroupMode] = useState<GroupMode>('workflow');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingNoteRoomId, setEditingNoteRoomId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [busyBulk, setBusyBulk] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

  const sectionsMap = useMemo(
    () => classifyHousekeepingSections(selectedDate, rooms, bookings, roomBlocks),
    [selectedDate, rooms, bookings, roomBlocks]
  );

  const allItems = useMemo(
    () => HOUSEKEEPING_SECTION_ORDER.flatMap((key) => sectionsMap[key]),
    [sectionsMap]
  );

  const counts = useMemo(() => {
    let dirty = 0;
    let cleaning = 0;
    let clean = 0;
    for (const item of allItems) {
      if (item.room.housekeepingStatus === 'dirty') dirty += 1;
      else if (item.room.housekeepingStatus === 'cleaning') cleaning += 1;
      else clean += 1;
    }
    return { total: allItems.length, dirty, cleaning, clean };
  }, [allItems]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesFilter = (item: HousekeepingRoomItem): boolean => {
    if (statusFilter !== 'all' && item.room.housekeepingStatus !== statusFilter) {
      return false;
    }
    if (!normalizedQuery) return true;
    const haystack = [
      item.room.code,
      item.room.name,
      item.room.floorLabel,
      item.room.housekeepingNote || '',
      item.departingBooking?.guestName || '',
      item.arrivingBooking?.guestName || '',
      item.stayoverBooking?.guestName || '',
      item.departingBooking?.notes || '',
      item.arrivingBooking?.notes || '',
      item.stayoverBooking?.notes || '',
      item.activeBlock?.reason || '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  };

  const buildingGroups = useMemo(() => {
    const zones: BuildingZone[] = ['xinyue', 'youde'];
    return zones
      .map((zone) => ({
        zone,
        title: BUILDING_LABELS[zone],
        items: allItems.filter(
          (item) => item.room.building === zone && matchesFilter(item)
        ),
      }))
      .filter((g) => g.items.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allItems, statusFilter, normalizedQuery]);

  const handleBulkCleanAll = async () => {
    const targetIds = allItems
      .filter((i) => i.room.housekeepingStatus !== 'clean')
      .map((i) => i.room.id);
    if (targetIds.length === 0) return;
    try {
      setBusyBulk(true);
      await onBulkUpdateHousekeeping(targetIds, 'clean');
    } finally {
      setBusyBulk(false);
    }
  };

  const handleBulkDirtyTurnovers = async () => {
    const targetIds = [...sectionsMap.turnovers, ...sectionsMap.departures]
      .filter((i) => i.room.housekeepingStatus === 'clean')
      .map((i) => i.room.id);
    if (targetIds.length === 0) return;
    try {
      setBusyBulk(true);
      await onBulkUpdateHousekeeping(targetIds, 'dirty');
    } finally {
      setBusyBulk(false);
    }
  };

  const startEditNote = (room: Room) => {
    setEditingNoteRoomId(room.id);
    setDraftNote(room.housekeepingNote || '');
  };

  const saveEditNote = async (room: Room) => {
    await onUpdateHousekeeping(room.id, room.housekeepingStatus, draftNote);
    setEditingNoteRoomId(null);
  };

  const dateTag =
    selectedDate === todayISO
      ? '今天'
      : selectedDate === tomorrowISO
        ? '明天'
        : '';

  const renderRoomRow = (item: HousekeepingRoomItem) => {
    const { room } = item;
    const status = room.housekeepingStatus;
    const accentDot =
      item.section === 'turnovers' && status !== 'clean'
        ? 'dot-red'
        : status === 'dirty'
          ? 'dot-red'
          : status === 'cleaning'
            ? 'dot-amber'
            : 'dot-green';

    const guestBooking =
      item.arrivingBooking || item.stayoverBooking || item.departingBooking;
    const bookingNotes = [
      item.departingBooking?.notes,
      item.arrivingBooking?.notes,
      item.stayoverBooking?.notes,
    ].filter(Boolean)[0];

    const isEditingNote = editingNoteRoomId === room.id;

    return (
      <div
        key={room.id}
        className={`preno-flat-row preno-hk-row swiss-accent-row ${accentDot}`}
      >
        <div className="preno-row-main">
          <div className="preno-hk-main-col">
            <div className="preno-row-line1">
              <span className="preno-floor-badge">{room.floorLabel}</span>
              <span className="preno-hk-room-code">{room.code}</span>
              <span className="preno-hk-room-type desktop-only-inline">
                {room.roomType}
              </span>
              {item.section === 'turnovers' && (
                <span className="preno-mini-state is-danger">交接優先</span>
              )}
              {item.section === 'stayovers' && item.stayNightIndex && item.stayTotalNights && (
                <span className="preno-mini-state is-info tabular-nums">
                  續住第 {item.stayNightIndex}/{item.stayTotalNights} 晚
                </span>
              )}
              {item.section === 'closed' && (
                <span className="preno-mini-state is-muted">
                  <Lock size={10} aria-hidden="true" /> 鎖房
                </span>
              )}
            </div>

            <div className="preno-row-line2 preno-hk-context-row">
              {item.section === 'turnovers' && (
                <span className="preno-hk-ctx-active">
                  退 {item.departingBooking?.guestName} → 入{' '}
                  {item.arrivingBooking?.guestName}（
                  {(item.arrivingBooking?.adults || 0) +
                    (item.arrivingBooking?.children || 0)}
                  人）
                </span>
              )}
              {item.section === 'departures' && (
                <span className="preno-hk-ctx-active">
                  退房：{item.departingBooking?.guestName}
                </span>
              )}
              {item.section === 'stayovers' && (
                <span className="preno-hk-ctx-active">
                  在館：{item.stayoverBooking?.guestName}（
                  {(item.stayoverBooking?.adults || 0) +
                    (item.stayoverBooking?.children || 0)}
                  人）
                </span>
              )}
              {item.section === 'arrivals' && (
                <span className="preno-hk-ctx-active">
                  今日入住：{item.arrivingBooking?.guestName}（
                  {(item.arrivingBooking?.adults || 0) +
                    (item.arrivingBooking?.children || 0)}
                  人）
                </span>
              )}
              {item.section === 'closed' && (
                <span className="preno-hk-ctx-vacant">
                  維護原因：{item.activeBlock?.reason}
                </span>
              )}
              {item.section === 'empty' && (
                <span className="preno-hk-ctx-vacant">
                  {selectedDate === todayISO ? '今日空房' : '當日空房'}
                </span>
              )}

              {guestBooking && (
                <button
                  type="button"
                  className="preno-hk-guest-link no-print"
                  onClick={() => onInspectBooking(guestBooking)}
                >
                  看訂單
                </button>
              )}
            </div>

            {(bookingNotes || room.housekeepingNote || isEditingNote) && (
              <div className="preno-hk-notes-wrap">
                {bookingNotes && (
                  <span className="preno-hk-booking-note">
                    旅客備註：{bookingNotes}
                  </span>
                )}
                {!isEditingNote && room.housekeepingNote && (
                  <button
                    type="button"
                    className="preno-hk-room-note-chip"
                    onClick={() => startEditNote(room)}
                    title="點擊編輯房務備註"
                  >
                    房務備註：{room.housekeepingNote}
                  </button>
                )}
                {isEditingNote && (
                  <form
                    className="preno-hk-note-form no-print"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveEditNote(room);
                    }}
                  >
                    <input
                      type="text"
                      className="input preno-hk-note-input"
                      value={draftNote}
                      placeholder="輸入房務備註（例：加兒童澡盆、更換床單）…"
                      autoFocus
                      onChange={(e) => setDraftNote(e.target.value)}
                    />
                    <button type="submit" className="btn btn-primary btn-xs">
                      <Check size={13} /> 儲存
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => setEditingNoteRoomId(null)}
                    >
                      取消
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="preno-row-right preno-hk-controls">
          {!isEditingNote && (
            <button
              type="button"
              className="btn btn-ghost btn-icon-sm no-print"
              title="編輯房務備註"
              aria-label={`編輯 ${room.code} 房務備註`}
              onClick={() => startEditNote(room)}
            >
              <MessageSquarePlus size={15} />
            </button>
          )}

          <div
            className="preno-hk-status-seg"
            role="group"
            aria-label={`${room.code} 清潔狀態`}
          >
            {STATUS_OPTIONS.map((opt) => {
              const active = status === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={active}
                  className={`preno-hk-seg-btn is-${opt} ${active ? 'active' : ''}`}
                  onClick={() => void onUpdateHousekeeping(room.id, opt)}
                >
                  {HOUSEKEEPING_LABELS[opt]}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const hasVisibleRows =
    groupMode === 'workflow'
      ? HOUSEKEEPING_SECTION_ORDER.some((k) =>
          sectionsMap[k].some(matchesFilter)
        )
      : buildingGroups.length > 0;

  const activeMobileToolsCount =
    (searchQuery.trim() ? 1 : 0) + (groupMode !== 'workflow' ? 1 : 0);

  return (
    <section className="preno-page" aria-label="房務清潔管理">
      {/* Top Date & View Switcher Bar */}
      <div className="preno-topbar preno-hk-topbar">
        <div className="preno-topbar-left">
          <div className="preno-date-nav">
            <button
              type="button"
              className="preno-icon-btn"
              aria-label="前一天"
              onClick={() => setSelectedDate((d) => addDaysISO(d, -1))}
            >
              <ChevronLeft size={18} />
            </button>

            <button
              type="button"
              className="preno-date-heading"
              onClick={() => setSelectedDate(todayISO)}
            >
              <span>{formatShortDateZh(selectedDate, WEEKDAY_ZH)}</span>
              {dateTag && <span className="preno-today-tag">{dateTag}</span>}
            </button>

            <button
              type="button"
              className="preno-icon-btn"
              aria-label="後一天"
              onClick={() => setSelectedDate((d) => addDaysISO(d, 1))}
            >
              <ChevronRight size={18} />
            </button>
          </div>

          <div className="preno-segmented desktop-only-flex no-print">
            <button
              type="button"
              className={`preno-seg-btn ${selectedDate === todayISO ? 'active' : ''}`}
              onClick={() => setSelectedDate(todayISO)}
            >
              今天
            </button>
            <button
              type="button"
              className={`preno-seg-btn ${selectedDate === tomorrowISO ? 'active' : ''}`}
              onClick={() => setSelectedDate(tomorrowISO)}
            >
              明天
            </button>
          </div>

          <div className="desktop-only-flex no-print" style={{ width: 152 }}>
            <SmartDateInput
              value={selectedDate}
              ariaLabel="選擇房務日期"
              onChange={(val) => setSelectedDate(val)}
            />
          </div>

          <span className="preno-topbar-divider desktop-only-flex" aria-hidden="true" />

          <div
            className="preno-segmented desktop-only-flex no-print"
            role="group"
            aria-label="房務分組檢視"
          >
            <button
              id="btn-hk-mode-workflow"
              type="button"
              className={`preno-seg-btn ${groupMode === 'workflow' ? 'active' : ''}`}
              onClick={() => setGroupMode('workflow')}
            >
              <ListChecks size={13} />
              作業動線
            </button>
            <button
              id="btn-hk-mode-building"
              type="button"
              className={`preno-seg-btn ${groupMode === 'building' ? 'active' : ''}`}
              onClick={() => setGroupMode('building')}
            >
              <Layers size={13} />
              館別樓層
            </button>
          </div>
        </div>

        <div className="preno-topbar-right no-print">
          <button
            id="btn-hk-mobile-tools"
            type="button"
            aria-expanded={mobileToolsOpen}
            className={`mobile-filter-toggle-btn ${
              mobileToolsOpen || activeMobileToolsCount > 0 ? 'active' : ''
            }`}
            onClick={() => setMobileToolsOpen((prev) => !prev)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>工具</span>
            {activeMobileToolsCount > 0 && (
              <span className="mobile-filter-badge tabular-nums">
                {activeMobileToolsCount}
              </span>
            )}
          </button>

          <button
            id="btn-hk-print"
            type="button"
            className="btn btn-secondary btn-sm desktop-only-flex"
            onClick={() => window.print()}
          >
            <Printer size={14} />
            列印房務表
          </button>
        </div>
      </div>

      {/* Filter & Bulk Action Sub-bar (Desktop full inline; Mobile compact single-line pills + collapsible tools) */}
      <div className="preno-hk-subbar no-print">
        <div className="preno-hk-filter-pills">
          <button
            type="button"
            className={`preno-filter-pill ${statusFilter === 'all' ? 'active' : ''}`}
            onClick={() => setStatusFilter('all')}
          >
            全部 {counts.total}
          </button>
          <button
            type="button"
            className={`preno-filter-pill ${statusFilter === 'dirty' ? 'active' : ''}`}
            onClick={() => setStatusFilter('dirty')}
          >
            待打掃 {counts.dirty}
          </button>
          <button
            type="button"
            className={`preno-filter-pill ${statusFilter === 'cleaning' ? 'active' : ''}`}
            onClick={() => setStatusFilter('cleaning')}
          >
            清掃中 {counts.cleaning}
          </button>
          <button
            type="button"
            className={`preno-filter-pill ${statusFilter === 'clean' ? 'active' : ''}`}
            onClick={() => setStatusFilter('clean')}
          >
            已清潔 {counts.clean}
          </button>
        </div>

        <div className="preno-search-box desktop-only-flex" style={{ maxWidth: 230 }}>
          <Search size={14} className="preno-search-icon" />
          <input
            type="search"
            className="preno-search-input preno-search-sm"
            placeholder="搜尋房號、房客或備註…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="preno-search-clear"
              aria-label="清除搜尋"
              onClick={() => setSearchQuery('')}
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="preno-hk-bulk-actions desktop-only-flex">
          {counts.dirty + counts.cleaning > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busyBulk}
              onClick={() => void handleBulkCleanAll()}
            >
              <CheckCheck size={14} />
              全部標為已清潔
            </button>
          )}
          {sectionsMap.turnovers.length + sectionsMap.departures.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busyBulk}
              onClick={() => void handleBulkDirtyTurnovers()}
            >
              <Sparkles size={14} />
              退房房標為待打掃
            </button>
          )}
        </div>
      </div>

      {/* Mobile Collapsible Secondary Tools Panel */}
      {mobileToolsOpen && (
        <div className="mobile-tools-drawer no-print" aria-label="房務篩選與批次工具">
          <div className="mobile-tools-row">
            <div className="preno-segmented" role="group" aria-label="快速切換日期">
              <button
                type="button"
                className={`preno-seg-btn ${selectedDate === todayISO ? 'active' : ''}`}
                onClick={() => setSelectedDate(todayISO)}
              >
                今天
              </button>
              <button
                type="button"
                className={`preno-seg-btn ${selectedDate === tomorrowISO ? 'active' : ''}`}
                onClick={() => setSelectedDate(tomorrowISO)}
              >
                明天
              </button>
            </div>

            <div className="preno-segmented" role="group" aria-label="房務分組模式">
              <button
                type="button"
                className={`preno-seg-btn ${groupMode === 'workflow' ? 'active' : ''}`}
                onClick={() => setGroupMode('workflow')}
              >
                <ListChecks size={13} />
                作業動線
              </button>
              <button
                type="button"
                className={`preno-seg-btn ${groupMode === 'building' ? 'active' : ''}`}
                onClick={() => setGroupMode('building')}
              >
                <Layers size={13} />
                館別樓層
              </button>
            </div>
          </div>

          <div className="preno-search-box">
            <Search size={14} className="preno-search-icon" />
            <input
              type="search"
              className="preno-search-input preno-search-sm"
              placeholder="搜尋房號、房客或備註…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="preno-search-clear"
                aria-label="清除搜尋"
                onClick={() => setSearchQuery('')}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="mobile-tools-actions">
            {counts.dirty + counts.cleaning > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busyBulk}
                onClick={() => void handleBulkCleanAll()}
              >
                <CheckCheck size={14} />
                全部標為已清潔
              </button>
            )}
            {sectionsMap.turnovers.length + sectionsMap.departures.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busyBulk}
                onClick={() => void handleBulkDirtyTurnovers()}
              >
                <Sparkles size={14} />
                退房房標為待打掃
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => window.print()}
            >
              <Printer size={14} />
              列印房務表
            </button>
          </div>
        </div>
      )}

      {/* Print-only Header */}
      <div className="print-only-header">
        <h1>侑德心悅・侑德園｜每日房務清潔表</h1>
        <p>
          日期：{selectedDate}（{formatShortDateZh(selectedDate, WEEKDAY_ZH)}）｜
          待打掃 {counts.dirty} 間・清掃中 {counts.cleaning} 間・已清潔{' '}
          {counts.clean} 間
        </p>
      </div>

      {/* Main Content */}
      <div className="preno-page-scroll swiss-page-body">
        {!hasVisibleRows ? (
          <div className="swiss-surface-card">
            <div className="preno-empty-list">
              <span>目前篩選條件下沒有符合的客房</span>
            </div>
          </div>
        ) : groupMode === 'workflow' ? (
          <div className="preno-bookings-groups">
            {HOUSEKEEPING_SECTION_ORDER.map((sectionKey) => {
              const items = sectionsMap[sectionKey].filter(matchesFilter);
              if (items.length === 0) return null;
              const meta = HOUSEKEEPING_SECTION_META[sectionKey];
              const pendingInSection = items.filter(
                (i) => i.room.housekeepingStatus !== 'clean'
              ).length;

              return (
                <section
                  key={sectionKey}
                  className="swiss-surface-card preno-bookings-month-group"
                  aria-label={meta.label}
                >
                  <div className="preno-list-section-header">
                    <div className="preno-hk-section-title-wrap">
                      <span>{meta.label}</span>
                      <span className="preno-hk-section-desc desktop-only-inline">
                        {meta.desc}
                      </span>
                    </div>
                    <span className="preno-list-section-count tabular-nums">
                      {pendingInSection > 0
                        ? `未完成 ${pendingInSection} / ${items.length} 間`
                        : `${items.length} 間全淨`}
                    </span>
                  </div>
                  <div className="preno-flat-list">
                    {items.map(renderRoomRow)}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="preno-bookings-groups">
            {buildingGroups.map((group) => {
              const pending = group.items.filter(
                (i) => i.room.housekeepingStatus !== 'clean'
              ).length;
              return (
                <section
                  key={group.zone}
                  className="swiss-surface-card preno-bookings-month-group"
                  aria-label={group.title}
                >
                  <div className="preno-list-section-header">
                    <span>{group.title}</span>
                    <span className="preno-list-section-count tabular-nums">
                      {pending > 0
                        ? `未完成 ${pending} / ${group.items.length} 間`
                        : `${group.items.length} 間全淨`}
                    </span>
                  </div>
                  <div className="preno-flat-list">
                    {group.items.map(renderRoomRow)}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
