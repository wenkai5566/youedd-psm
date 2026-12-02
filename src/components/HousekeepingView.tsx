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
        desc: zone === 'xinyue' ? '本館 1F～3F 共 11 間套房' : '園區獨棟別墅與景觀木屋共 4 棟',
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

  const renderDesktopTable = (items: HousekeepingRoomItem[], caption: string) => (
    <div className="preno-native-surface desktop-only-block">
      <div className="preno-table-scroll" role="region" aria-label={caption} tabIndex={0}>
        <table className="preno-data-table preno-native-table preno-hk-native-table">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" style={{ width: 132 }}>狀態</th>
              <th scope="col" style={{ width: 250 }}>房號與房型</th>
              <th scope="col" style={{ width: 170 }}>退房</th>
              <th scope="col" style={{ width: 210 }}>入住／在館</th>
              <th scope="col">旅客備註</th>
              <th scope="col" style={{ width: 220, textAlign: 'right' }}>房務備註</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const { room } = item;
              const status = room.housekeepingStatus;
              const isEditingNote = editingNoteRoomId === room.id;
              const bookingNotes = [
                item.departingBooking?.notes,
                item.arrivingBooking?.notes,
                item.stayoverBooking?.notes,
              ]
                .filter(Boolean)
                .join('；');

              return (
                <tr key={room.id}>
                  <td>
                    <select
                      aria-label={`${room.code} 清潔狀態`}
                      className={`preno-hk-status-select is-${status}`}
                      value={status}
                      onChange={(e) =>
                        void onUpdateHousekeeping(
                          room.id,
                          e.target.value as HousekeepingStatus
                        )
                      }
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {HOUSEKEEPING_LABELS[opt]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <th scope="row" className="preno-hk-table-room">
                    <strong>{room.code}</strong>
                    <span className="preno-td-muted">（{room.roomType}）</span>
                    {item.section === 'closed' && (
                      <span className="preno-hk-closed-inline">
                        <Lock size={12} aria-hidden="true" /> 鎖房
                      </span>
                    )}
                  </th>
                  <td>
                    {item.departingBooking ? (
                      <button
                        type="button"
                        className="preno-inline-link-btn"
                        onClick={() => onInspectBooking(item.departingBooking!)}
                      >
                        {item.departingBooking.guestName}
                      </button>
                    ) : (
                      <span className="preno-td-muted">—</span>
                    )}
                  </td>
                  <td>
                    {item.arrivingBooking ? (
                      <button
                        type="button"
                        className="preno-inline-link-btn"
                        onClick={() => onInspectBooking(item.arrivingBooking!)}
                      >
                        {item.arrivingBooking.guestName}（
                        {item.arrivingBooking.adults}大
                        {item.arrivingBooking.children > 0
                          ? `${item.arrivingBooking.children}小`
                          : ''}
                        ）
                      </button>
                    ) : item.stayoverBooking ? (
                      <button
                        type="button"
                        className="preno-inline-link-btn"
                        onClick={() => onInspectBooking(item.stayoverBooking!)}
                      >
                        {item.stayoverBooking.guestName}
                        {item.stayNightIndex && item.stayTotalNights
                          ? `（續住 ${item.stayNightIndex}/${item.stayTotalNights} 晚）`
                          : ''}
                      </button>
                    ) : item.activeBlock ? (
                      <span className="preno-td-muted">
                        維護：{item.activeBlock.reason}
                      </span>
                    ) : (
                      <span className="preno-td-muted">空房</span>
                    )}
                  </td>
                  <td className="preno-td-muted">
                    {bookingNotes || '—'}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {isEditingNote ? (
                      <form
                        className="preno-hk-note-form no-print"
                        style={{ justifyContent: 'flex-end' }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          void saveEditNote(room);
                        }}
                      >
                        <input
                          type="text"
                          className="input preno-hk-note-input"
                          value={draftNote}
                          placeholder="輸入房務備註…"
                          autoFocus
                          onChange={(e) => setDraftNote(e.target.value)}
                        />
                        <button type="submit" className="btn btn-primary btn-xs">
                          <Check size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => setEditingNoteRoomId(null)}
                        >
                          <X size={13} />
                        </button>
                      </form>
                    ) : room.housekeepingNote ? (
                      <button
                        type="button"
                        className="preno-inline-link-btn preno-hk-note-link"
                        title="點擊編輯房務備註"
                        onClick={() => startEditNote(room)}
                      >
                        {room.housekeepingNote}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="preno-inline-link-btn no-print"
                        onClick={() => startEditNote(room)}
                      >
                        新增備註
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  const renderMobileRow = (item: HousekeepingRoomItem) => {
    const { room } = item;
    const status = room.housekeepingStatus;
    const guestBooking =
      item.arrivingBooking || item.stayoverBooking || item.departingBooking;
    const bookingNotes = [
      item.departingBooking?.notes,
      item.arrivingBooking?.notes,
      item.stayoverBooking?.notes,
    ].filter(Boolean)[0];
    const isEditingNote = editingNoteRoomId === room.id;

    return (
      <div key={room.id} className="preno-flat-row preno-hk-row">
        <div className="preno-row-main">
          <div className="preno-hk-main-col">
            <div className="preno-row-line1">
              <span className="preno-hk-room-code">{room.code}</span>
              <span className="preno-td-muted" style={{ fontSize: '0.8125rem' }}>
                {room.floorLabel}
              </span>
              {item.section === 'turnovers' && (
                <span className="preno-native-status-text is-display-overdue">
                  交接優先
                </span>
              )}
              {item.section === 'stayovers' &&
                item.stayNightIndex &&
                item.stayTotalNights && (
                  <span className="preno-native-status-text is-display-booked tabular-nums">
                    續住 {item.stayNightIndex}/{item.stayTotalNights} 晚
                  </span>
                )}
            </div>

            <div className="preno-row-line2 preno-hk-context-row">
              {item.section === 'turnovers' && (
                <span className="preno-hk-ctx-active">
                  退 {item.departingBooking?.guestName} → 入{' '}
                  {item.arrivingBooking?.guestName}
                </span>
              )}
              {item.section === 'departures' && (
                <span className="preno-hk-ctx-active">
                  退房：{item.departingBooking?.guestName}
                </span>
              )}
              {item.section === 'stayovers' && (
                <span className="preno-hk-ctx-active">
                  在館：{item.stayoverBooking?.guestName}
                </span>
              )}
              {item.section === 'arrivals' && (
                <span className="preno-hk-ctx-active">
                  入住：{item.arrivingBooking?.guestName}
                </span>
              )}
              {item.section === 'closed' && (
                <span className="preno-hk-ctx-vacant">
                  維護：{item.activeBlock?.reason}
                </span>
              )}
              {item.section === 'empty' && (
                <span className="preno-hk-ctx-vacant">當日空房</span>
              )}

              {guestBooking && (
                <button
                  type="button"
                  className="preno-inline-link-btn no-print"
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
                    className="preno-inline-link-btn"
                    onClick={() => startEditNote(room)}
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
                      placeholder="輸入房務備註…"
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

  const visibleWorkflowSections = HOUSEKEEPING_SECTION_ORDER.map((sectionKey) => ({
    sectionKey,
    meta: HOUSEKEEPING_SECTION_META[sectionKey],
    items: sectionsMap[sectionKey].filter(matchesFilter),
  })).filter((s) => s.items.length > 0);

  const hasVisibleRows =
    groupMode === 'workflow'
      ? visibleWorkflowSections.length > 0
      : buildingGroups.length > 0;

  const activeMobileToolsCount =
    (searchQuery.trim() ? 1 : 0) + (groupMode !== 'workflow' ? 1 : 0);

  return (
    <section
      className="preno-page preno-native-canvas-page"
      aria-label="房務清潔管理"
    >
      {/* Mobile Compact Date Bar */}
      <div className="preno-topbar preno-hk-topbar mobile-only-stack no-print">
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
        </div>

        <div className="preno-topbar-right">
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
        </div>
      </div>

      {/* Mobile Compact Filter Pills */}
      <div className="preno-hk-subbar mobile-only-stack no-print">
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
                館別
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
              列印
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

      {/* Main Scrollable Native Preno Canvas */}
      <div className="preno-page-scroll preno-native-scroll">
        <div className="preno-native-container">
          {/* Desktop Authentic Native Preno Housekeeping Header */}
          <div className="preno-native-page-head desktop-only-flex no-print">
            <h1 className="preno-native-h1">房務作業</h1>

            <div className="preno-native-head-actions">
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

              <div style={{ width: 158 }}>
                <SmartDateInput
                  value={selectedDate}
                  ariaLabel="選擇房務日期"
                  onChange={(val) => setSelectedDate(val)}
                />
              </div>

              <button
                id="btn-hk-print"
                type="button"
                className="preno-native-icon-link"
                onClick={() => window.print()}
              >
                <Printer size={16} aria-hidden="true" />
                <span>列印</span>
              </button>
            </div>
          </div>

          {/* Desktop Subtle Filter & Bulk Controls Strip */}
          <div className="preno-hk-native-toolbar desktop-only-flex no-print">
            <div className="preno-hk-native-toolbar-left">
              <div className="preno-segmented" role="group" aria-label="房務狀態篩選">
                <button
                  type="button"
                  className={`preno-seg-btn ${statusFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setStatusFilter('all')}
                >
                  全部 {counts.total}
                </button>
                <button
                  type="button"
                  className={`preno-seg-btn ${statusFilter === 'dirty' ? 'active' : ''}`}
                  onClick={() => setStatusFilter('dirty')}
                >
                  待打掃 {counts.dirty}
                </button>
                <button
                  type="button"
                  className={`preno-seg-btn ${statusFilter === 'cleaning' ? 'active' : ''}`}
                  onClick={() => setStatusFilter('cleaning')}
                >
                  清掃中 {counts.cleaning}
                </button>
                <button
                  type="button"
                  className={`preno-seg-btn ${statusFilter === 'clean' ? 'active' : ''}`}
                  onClick={() => setStatusFilter('clean')}
                >
                  已清潔 {counts.clean}
                </button>
              </div>

              <div className="preno-segmented" role="group" aria-label="房務分組檢視">
                <button
                  id="btn-hk-mode-workflow"
                  type="button"
                  className={`preno-seg-btn ${groupMode === 'workflow' ? 'active' : ''}`}
                  onClick={() => setGroupMode('workflow')}
                >
                  <ListChecks size={14} />
                  作業動線
                </button>
                <button
                  id="btn-hk-mode-building"
                  type="button"
                  className={`preno-seg-btn ${groupMode === 'building' ? 'active' : ''}`}
                  onClick={() => setGroupMode('building')}
                >
                  <Layers size={14} />
                  館別樓層
                </button>
              </div>

              <search className="preno-native-search-field is-compact">
                <input
                  type="search"
                  className="preno-native-search-input"
                  placeholder="搜尋房號、房客或備註…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery ? (
                  <button
                    type="button"
                    className="preno-native-search-btn"
                    aria-label="清除搜尋"
                    onClick={() => setSearchQuery('')}
                  >
                    <X size={15} />
                  </button>
                ) : (
                  <Search
                    size={15}
                    className="preno-native-search-icon-right"
                    aria-hidden="true"
                  />
                )}
              </search>
            </div>

            <div className="preno-hk-native-toolbar-right">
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

          {!hasVisibleRows ? (
            <div className="preno-native-surface">
              <div className="preno-empty-list">
                <span>目前篩選條件下沒有符合的客房</span>
              </div>
            </div>
          ) : groupMode === 'workflow' ? (
            <div className="preno-hk-native-sections">
              {visibleWorkflowSections.map(({ sectionKey, meta, items }, idx) => (
                <section
                  key={sectionKey}
                  className="preno-hk-native-section"
                  aria-label={meta.label}
                >
                  {/* Native Preno Section Heading directly on canvas */}
                  <div className="preno-native-section-heading">
                    <div className="preno-hk-section-title-wrap">
                      <h2>{meta.label}</h2>
                      <span className="preno-hk-section-desc desktop-only-inline">
                        （{meta.desc}）
                      </span>
                    </div>

                    {idx === 0 && (
                      <div className="preno-hk-summary-counters tabular-nums desktop-only-flex">
                        <span>
                          交接：<strong>{sectionsMap.turnovers.length}</strong>
                        </span>
                        <span>
                          入住：<strong>{sectionsMap.arrivals.length}</strong>
                        </span>
                        <span>
                          續住：<strong>{sectionsMap.stayovers.length}</strong>
                        </span>
                        <span>
                          退房：<strong>{sectionsMap.departures.length}</strong>
                        </span>
                      </div>
                    )}
                  </div>

                  {renderDesktopTable(items, meta.label)}

                  {/* Mobile Flat List */}
                  <div className="preno-native-surface mobile-only-stack">
                    <div className="preno-flat-list">
                      {items.map(renderMobileRow)}
                    </div>
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div className="preno-hk-native-sections">
              {buildingGroups.map((group) => (
                <section
                  key={group.zone}
                  className="preno-hk-native-section"
                  aria-label={group.title}
                >
                  <div className="preno-native-section-heading">
                    <div className="preno-hk-section-title-wrap">
                      <h2>{group.title}</h2>
                      <span className="preno-hk-section-desc desktop-only-inline">
                        （{group.desc}）
                      </span>
                    </div>
                  </div>

                  {renderDesktopTable(group.items, group.title)}

                  <div className="preno-native-surface mobile-only-stack">
                    <div className="preno-flat-list">
                      {group.items.map(renderMobileRow)}
                    </div>
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
