import { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  BarChart3,
  Download,
  Printer,
  Share2,
  SlidersHorizontal,
  Users,
  Wallet,
} from 'lucide-react';
import {
  BOOKING_SOURCE_LABELS,
  BUILDING_SHORT_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../constants/labels';
import {
  addDaysISO,
  buildGuestsCsv,
  buildReconciliationCsv,
  buildRevenueCsv,
  calculateGuestsSummary,
  calculatePeriodPerformance,
  calculateReconciliationSummary,
  calculateSourcesSummary,
  downloadCsvFile,
  formatCurrencyTWD,
  getTodayISO,
} from '../domain/bookingLogic';
import type { Booking, Room } from '../types/domain';
import { SmartDateInput } from './SmartDateInput';

interface ReportsViewProps {
  rooms: Room[];
  bookings: Booking[];
  onInspectBooking?: (booking: Booking) => void;
  onNotify?: (message: string) => void;
}

type ReportTab = 'revenue' | 'reconciliation' | 'sources' | 'guests';
type PeriodPreset = 'this_month' | 'last_month' | 'next_30' | 'this_year' | 'custom';
type SortDir = 'ascending' | 'descending';

const zhCollator = new Intl.Collator('zh-Hant-TW', {
  numeric: true,
  sensitivity: 'base',
});

function getMonthBounds(year: number, monthIndex: number): { start: string; end: string } {
  const start = `${year}-${String(monthIndex + 1).padStart(2, '0')}-01`;
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const end = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(days).padStart(2, '0')}`;
  return { start, end };
}

export function ReportsView({
  rooms,
  bookings,
  onInspectBooking,
  onNotify,
}: ReportsViewProps) {
  const todayISO = getTodayISO();
  const [nowYear, nowMonth] = todayISO.split('-').map(Number);

  const [activeTab, setActiveTab] = useState<ReportTab>('revenue');
  const [preset, setPreset] = useState<PeriodPreset>('this_month');
  const initialBounds = getMonthBounds(nowYear, nowMonth - 1);
  const [startDate, setStartDate] = useState(initialBounds.start);
  const [endDate, setEndDate] = useState(initialBounds.end);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

  /* Sort state for Revenue Room Table */
  const [roomSortKey, setRoomSortKey] = useState<'roomCode' | 'roomNightsSold' | 'occupancyRate' | 'revenue' | 'adr'>('revenue');
  const [roomSortDir, setRoomSortDir] = useState<SortDir>('descending');
  const [sortAnnouncement, setSortAnnouncement] = useState('');

  const applyPreset = (next: PeriodPreset) => {
    setPreset(next);
    if (next === 'this_month') {
      const b = getMonthBounds(nowYear, nowMonth - 1);
      setStartDate(b.start);
      setEndDate(b.end);
    } else if (next === 'last_month') {
      const d = new Date(nowYear, nowMonth - 2, 1);
      const b = getMonthBounds(d.getFullYear(), d.getMonth());
      setStartDate(b.start);
      setEndDate(b.end);
    } else if (next === 'next_30') {
      setStartDate(todayISO);
      setEndDate(addDaysISO(todayISO, 29));
    } else if (next === 'this_year') {
      setStartDate(`${nowYear}-01-01`);
      setEndDate(`${nowYear}-12-31`);
    }
  };

  const performance = useMemo(
    () => calculatePeriodPerformance(startDate, endDate, rooms, bookings),
    [startDate, endDate, rooms, bookings]
  );

  const reconciliation = useMemo(
    () => calculateReconciliationSummary(startDate, endDate, bookings, rooms),
    [startDate, endDate, bookings, rooms]
  );

  const sources = useMemo(
    () => calculateSourcesSummary(startDate, endDate, bookings),
    [startDate, endDate, bookings]
  );

  const guestsSummary = useMemo(
    () => calculateGuestsSummary(startDate, endDate, bookings),
    [startDate, endDate, bookings]
  );

  const sortedRooms = useMemo(() => {
    const factor = roomSortDir === 'ascending' ? 1 : -1;
    return performance.byRoom.slice().sort((a, b) => {
      if (roomSortKey === 'roomCode') {
        return factor * zhCollator.compare(a.roomCode, b.roomCode);
      }
      return factor * (a[roomSortKey] - b[roomSortKey]);
    });
  }, [performance.byRoom, roomSortKey, roomSortDir]);

  const handleSortRooms = (
    key: 'roomCode' | 'roomNightsSold' | 'occupancyRate' | 'revenue' | 'adr',
    label: string
  ) => {
    const nextDir: SortDir =
      roomSortKey === key && roomSortDir === 'descending'
        ? 'ascending'
        : 'descending';
    setRoomSortKey(key);
    setRoomSortDir(nextDir);
    setSortAnnouncement(
      `已依${label}${nextDir === 'ascending' ? '升冪' : '降冪'}排序，共 ${sortedRooms.length} 筆`
    );
  };

  /* Group chart bars if range > 35 days so chart stays legible */
  const chartBars = useMemo(() => {
    const series = performance.dailySeries;
    if (series.length <= 35) {
      return series.map((pt, idx) => {
        const [, mm, dd] = pt.dateISO.split('-');
        const compactLabel =
          series.length > 16
            ? idx === 0 || dd === '01'
              ? `${Number(mm)}/${Number(dd)}`
              : String(Number(dd))
            : pt.label;
        return {
          key: pt.dateISO,
          label: compactLabel,
          revenue: pt.revenue,
          occupancyRate: pt.occupancyRate,
          tooltip: `${pt.dateISO}｜住房率 ${pt.occupancyRate}%｜房費 ${formatCurrencyTWD(pt.revenue)}`,
        };
      });
    }
    const byMonth = new Map<string, { revenue: number; occSum: number; count: number }>();
    for (const pt of series) {
      const mKey = pt.dateISO.slice(0, 7);
      const cur = byMonth.get(mKey) || { revenue: 0, occSum: 0, count: 0 };
      cur.revenue += pt.revenue;
      cur.occSum += pt.occupancyRate;
      cur.count += 1;
      byMonth.set(mKey, cur);
    }
    return Array.from(byMonth.entries()).map(([mKey, val]) => {
      const avgOcc = Math.round((val.occSum / Math.max(1, val.count)) * 10) / 10;
      return {
        key: mKey,
        label: `${Number(mKey.slice(5, 7))}月`,
        revenue: val.revenue,
        occupancyRate: avgOcc,
        tooltip: `${mKey}｜平均住房率 ${avgOcc}%｜房費 ${formatCurrencyTWD(val.revenue)}`,
      };
    });
  }, [performance.dailySeries]);

  const maxChartRevenue = useMemo(
    () => Math.max(1, ...chartBars.map((b) => b.revenue)),
    [chartBars]
  );

  const handleExportCsv = () => {
    const periodTag = `${performance.startISO}_${performance.endISO}`;
    if (activeTab === 'revenue') {
      downloadCsvFile(`侑德營運業績_${periodTag}.csv`, buildRevenueCsv(performance));
    } else if (activeTab === 'reconciliation') {
      downloadCsvFile(
        `侑德收款對帳_${periodTag}.csv`,
        buildReconciliationCsv(reconciliation)
      );
    } else if (activeTab === 'guests') {
      downloadCsvFile(`侑德旅客分析_${periodTag}.csv`, buildGuestsCsv(guestsSummary));
    } else {
      const rows = sources.map((s) => [
        BOOKING_SOURCE_LABELS[s.source],
        s.bookingCount,
        s.roomNights,
        s.revenue,
        `${s.sharePercent}%`,
        s.averageOrderValue,
      ]);
      const csv = `\uFEFF訂房來源,訂單數,房晚數,房費總營收,營收佔比,平均客單價\r\n${rows
        .map((r) => r.join(','))
        .join('\r\n')}`;
      downloadCsvFile(`侑德訂房來源_${periodTag}.csv`, csv);
    }
    onNotify?.('已下載 CSV 報表（UTF-8 格式，可直接以 Excel 開啟）');
  };

  const bookingMap = useMemo(
    () => new Map(bookings.map((b) => [b.id, b])),
    [bookings]
  );

  const reportTitles: Record<ReportTab, string> = {
    revenue: '營運業績',
    reconciliation: '收款對帳',
    sources: '訂房來源',
    guests: '旅客分析',
  };

  return (
    <section className="preno-page preno-sidebar-page" aria-label="營運報表與財務對帳">
      <div className="sr-only" role="status" aria-live="polite">
        {sortAnnouncement}
      </div>

      {/* Desktop Top Page Heading (matching native Preno Reports header) */}
      <div className="preno-sidebar-page-header desktop-only-flex no-print">
        <h2 className="preno-sidebar-page-title">報表</h2>
      </div>

      <div className="preno-sidebar-shell">
        {/* Desktop Left Sidebar / Mobile Horizontal Underline Tabs */}
        <div
          className="preno-underline-tabs preno-side-nav no-print"
          role="tablist"
          aria-label="報表類型"
        >
          {(
            [
              { id: 'revenue', label: '營運業績', icon: BarChart3 },
              { id: 'reconciliation', label: '收款對帳', icon: Wallet },
              { id: 'sources', label: '訂房來源', icon: Share2 },
              { id: 'guests', label: '旅客分析', icon: Users },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`tab-report-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                className={`preno-tab-btn preno-side-nav-btn ${active ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <Icon size={15} className="mobile-only-inline" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="preno-sidebar-main preno-reports-main">
          {/* Period & Export Controls Bar (Preno Blue Section Title + Right Controls on Desktop) */}
          <div className="preno-topbar preno-reports-topbar">
            <div className="preno-topbar-left">
              <h3 className="preno-blue-section-title desktop-only-inline">
                {reportTitles[activeTab]}
              </h3>

              <div className="preno-segmented preno-reports-presets no-print" role="group" aria-label="報表期間快選">
                {(
                  [
                    { id: 'this_month', label: '本月' },
                    { id: 'last_month', label: '上月' },
                    { id: 'next_30', label: '未來 30 天' },
                    { id: 'this_year', label: '今年' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`preno-seg-btn ${preset === opt.id ? 'active' : ''}`}
                    onClick={() => applyPreset(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="preno-report-date-range desktop-only-flex no-print">
                <div style={{ width: 162 }}>
                  <SmartDateInput
                    value={startDate}
                    ariaLabel="報表開始日期"
                    onChange={(val) => {
                      setPreset('custom');
                      setStartDate(val);
                    }}
                  />
                </div>
                <span className="preno-range-sep">→</span>
                <div style={{ width: 162 }}>
                  <SmartDateInput
                    value={endDate}
                    ariaLabel="報表結束日期"
                    onChange={(val) => {
                      setPreset('custom');
                      setEndDate(val);
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="preno-topbar-right no-print">
              <button
                id="btn-reports-mobile-tools"
                type="button"
                aria-expanded={mobileToolsOpen}
                className={`mobile-filter-toggle-btn ${
                  mobileToolsOpen || preset === 'custom' ? 'active' : ''
                }`}
                onClick={() => setMobileToolsOpen((prev) => !prev)}
              >
                <SlidersHorizontal size={14} aria-hidden="true" />
                <span>區間</span>
              </button>

              <button
                id="btn-report-export-csv"
                type="button"
                className="btn btn-secondary btn-sm desktop-only-flex"
                onClick={handleExportCsv}
              >
                <Download size={14} />
                匯出 CSV
              </button>
              <button
                id="btn-report-print"
                type="button"
                className="btn btn-secondary btn-sm desktop-only-flex"
                onClick={() => window.print()}
              >
                <Printer size={14} />
                列印／PDF
              </button>
            </div>
          </div>

          {/* Mobile Collapsible Date Range & Export Drawer */}
          {mobileToolsOpen && (
            <div className="mobile-tools-drawer no-print" aria-label="自訂報表區間與匯出">
              <div className="preno-report-date-range">
                <SmartDateInput
                  value={startDate}
                  ariaLabel="報表開始日期"
                  onChange={(val) => {
                    setPreset('custom');
                    setStartDate(val);
                  }}
                />
                <span className="preno-range-sep">→</span>
                <SmartDateInput
                  value={endDate}
                  ariaLabel="報表結束日期"
                  onChange={(val) => {
                    setPreset('custom');
                    setEndDate(val);
                  }}
                />
              </div>
              <div className="mobile-tools-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleExportCsv}
                >
                  <Download size={14} />
                  匯出 CSV
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => window.print()}
                >
                  <Printer size={14} />
                  列印／PDF
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setMobileToolsOpen(false)}
                >
                  完成
                </button>
              </div>
            </div>
          )}

          {/* Print Header */}
          <div className="print-only-header">
            <h1>侑德心悅・侑德園｜營運報表</h1>
            <p>
              統計期間：{performance.startISO} ～ {performance.endISO}（共{' '}
              {performance.dayCount} 天）
            </p>
          </div>

          {/* Scrollable Report Canvas */}
          <div className="preno-page-scroll swiss-page-body">
            {activeTab === 'revenue' && (
              <div className="preno-report-stack">
            {/* 4 Preno Headline KPI Cards */}
            <div className="preno-kpi-grid">
              <div className="preno-kpi-card">
                <div className="preno-kpi-label">期間住房率（Occupancy）</div>
                <div className="preno-kpi-value tabular-nums">
                  {performance.occupancyRate.toFixed(1)}%
                </div>
                <div className="preno-kpi-sub tabular-nums">
                  已售 {performance.occupiedRoomNights} / {performance.totalRoomNights} 房晚
                </div>
              </div>

              <div className="preno-kpi-card">
                <div className="preno-kpi-label">期間房費總營收</div>
                <div className="preno-kpi-value is-teal tabular-nums">
                  {formatCurrencyTWD(performance.grossRevenue)}
                </div>
                <div className="preno-kpi-sub tabular-nums">
                  有效訂單 {performance.bookingCount} 筆（依住宿夜拆分）
                </div>
              </div>

              <div className="preno-kpi-card">
                <div className="preno-kpi-label">平均房價（ADR）</div>
                <div className="preno-kpi-value tabular-nums">
                  {formatCurrencyTWD(performance.adr)}
                </div>
                <div className="preno-kpi-sub">每售出房晚平均收益</div>
              </div>

              <div className="preno-kpi-card">
                <div className="preno-kpi-label">單房收益（RevPAR）</div>
                <div className="preno-kpi-value tabular-nums">
                  {formatCurrencyTWD(performance.revpar)}
                </div>
                <div className="preno-kpi-sub">總營收 ÷ 總可售房晚</div>
              </div>
            </div>

            {/* Revenue Trend Bar Chart (Authentic Native Preno Slate Chart + Charcoal Key Bar) */}
            <section className="preno-native-surface preno-report-card">
              <div className="preno-list-section-header">
                <span>
                  {performance.dailySeries.length <= 35
                    ? '每日房費營收走勢'
                    : '每月房費營收走勢'}
                </span>
                <span className="preno-list-section-count tabular-nums">
                  {performance.startISO} → {performance.endISO}
                </span>
              </div>
              <div className="preno-chart-slate-wrap">
                <div className="preno-bar-chart" role="img" aria-label="期間營收長條圖">
                  {chartBars.map((bar) => {
                    const pct = Math.max(
                      bar.revenue > 0 ? 4 : 0,
                      Math.round((bar.revenue / maxChartRevenue) * 100)
                    );
                    return (
                      <div
                        key={bar.key}
                        className="preno-bar-col"
                        title={bar.tooltip}
                      >
                        <div className="preno-bar-track">
                          <div
                            className="preno-bar-fill"
                            style={{ height: `${pct}%` }}
                          />
                        </div>
                        <span className="preno-bar-label tabular-nums">
                          {bar.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="preno-chart-key-bar">
                  <span className="preno-chart-key-title">圖例（Key）</span>
                  <div className="preno-chart-key-items tabular-nums">
                    <span className="preno-chart-key-item">
                      <span className="preno-chart-key-swatch is-mint" aria-hidden="true" />
                      每日房費營收（滑鼠移至長條查看單日金額與住房率）
                    </span>
                    <span className="preno-chart-key-item">
                      最高單日：{formatCurrencyTWD(maxChartRevenue)}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Sortable Room Performance Table */}
            <section className="swiss-surface-card preno-report-card">
              <div className="preno-list-section-header">
                <span id="report-room-table-caption">各房型營運績效明細</span>
                <span className="preno-list-section-count tabular-nums">
                  共 {sortedRooms.length} 間客房
                </span>
              </div>
              <div
                className="preno-table-scroll"
                role="region"
                aria-labelledby="report-room-table-caption"
                tabIndex={0}
              >
                <table className="preno-data-table">
                  <caption className="sr-only">各房型營運績效明細</caption>
                  <thead>
                    <tr>
                      <th
                        scope="col"
                        aria-sort={roomSortKey === 'roomCode' ? roomSortDir : undefined}
                      >
                        <button
                          type="button"
                          className="preno-th-sort-btn"
                          onClick={() => handleSortRooms('roomCode', '房號')}
                        >
                          <span>房號／館別</span>
                          <ArrowDownUp size={12} aria-hidden="true" className="preno-sort-icon" />
                        </button>
                      </th>
                      <th
                        scope="col"
                        className="is-num"
                        aria-sort={roomSortKey === 'roomNightsSold' ? roomSortDir : undefined}
                      >
                        <button
                          type="button"
                          className="preno-th-sort-btn is-num"
                          onClick={() => handleSortRooms('roomNightsSold', '已售房晚')}
                        >
                          <span>已售房晚</span>
                          <ArrowDownUp size={12} aria-hidden="true" className="preno-sort-icon" />
                        </button>
                      </th>
                      <th
                        scope="col"
                        className="is-num"
                        aria-sort={roomSortKey === 'occupancyRate' ? roomSortDir : undefined}
                      >
                        <button
                          type="button"
                          className="preno-th-sort-btn is-num"
                          onClick={() => handleSortRooms('occupancyRate', '住房率')}
                        >
                          <span>住房率</span>
                          <ArrowDownUp size={12} aria-hidden="true" className="preno-sort-icon" />
                        </button>
                      </th>
                      <th
                        scope="col"
                        className="is-num"
                        aria-sort={roomSortKey === 'adr' ? roomSortDir : undefined}
                      >
                        <button
                          type="button"
                          className="preno-th-sort-btn is-num"
                          onClick={() => handleSortRooms('adr', '平均房價')}
                        >
                          <span>平均房價 ADR</span>
                          <ArrowDownUp size={12} aria-hidden="true" className="preno-sort-icon" />
                        </button>
                      </th>
                      <th
                        scope="col"
                        className="is-num"
                        aria-sort={roomSortKey === 'revenue' ? roomSortDir : undefined}
                      >
                        <button
                          type="button"
                          className="preno-th-sort-btn is-num"
                          onClick={() => handleSortRooms('revenue', '總營收')}
                        >
                          <span>房費營收</span>
                          <ArrowDownUp size={12} aria-hidden="true" className="preno-sort-icon" />
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRooms.map((r) => (
                      <tr key={r.roomId}>
                        <th scope="row" className="preno-td-strong">
                          <span>{r.roomCode}</span>
                          <span className="preno-td-muted">
                            {' '}
                            · {BUILDING_SHORT_LABELS[r.building]}
                          </span>
                        </th>
                        <td className="is-num tabular-nums">
                          {r.roomNightsSold} / {r.availableNights}
                        </td>
                        <td className="is-num tabular-nums">
                          {r.occupancyRate.toFixed(1)}%
                        </td>
                        <td className="is-num tabular-nums">
                          {formatCurrencyTWD(r.adr)}
                        </td>
                        <td className="is-num tabular-nums preno-td-strong">
                          {formatCurrencyTWD(r.revenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'reconciliation' && (
          <div className="preno-report-stack">
            <div className="preno-kpi-grid">
              <div className="preno-kpi-card">
                <div className="preno-kpi-label">期間實收總計</div>
                <div className="preno-kpi-value is-teal tabular-nums">
                  {formatCurrencyTWD(reconciliation.totalCollected)}
                </div>
                <div className="preno-kpi-sub tabular-nums">
                  共 {reconciliation.entries.length} 筆收款紀錄
                </div>
              </div>
              <div className="preno-kpi-card">
                <div className="preno-kpi-label">已收訂金</div>
                <div className="preno-kpi-value tabular-nums">
                  {formatCurrencyTWD(reconciliation.totalDeposit)}
                </div>
                <div className="preno-kpi-sub">入帳前預收訂金</div>
              </div>
              <div className="preno-kpi-card">
                <div className="preno-kpi-label">已收尾款／全額</div>
                <div className="preno-kpi-value tabular-nums">
                  {formatCurrencyTWD(reconciliation.totalBalance)}
                </div>
                <div className="preno-kpi-sub">現場或一次結清</div>
              </div>
              <div className="preno-kpi-card">
                <div className="preno-kpi-label">期間待收尾款</div>
                <div className="preno-kpi-value is-amber tabular-nums">
                  {formatCurrencyTWD(reconciliation.totalOutstanding)}
                </div>
                <div className="preno-kpi-sub">尚未結清餘額</div>
              </div>
            </div>

            {/* Payment Method Breakdown */}
            <section className="swiss-surface-card preno-report-card">
              <div className="preno-list-section-header">
                <span>依付款方式彙整（對帳用）</span>
                <span className="preno-list-section-count">5 種收款管道</span>
              </div>
              <div className="preno-method-grid">
                {reconciliation.byMethod.map((m) => (
                  <div key={m.method} className="preno-method-card">
                    <div className="preno-method-name">
                      {PAYMENT_METHOD_LABELS[m.method]}
                    </div>
                    <div className="preno-method-amount tabular-nums">
                      {formatCurrencyTWD(m.amount)}
                    </div>
                    <div className="preno-method-count tabular-nums">
                      {m.count} 筆
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Itemized Reconciliation Table */}
            <section className="swiss-surface-card preno-report-card">
              <div className="preno-list-section-header">
                <span id="report-recon-caption">收款對帳明細</span>
                <span className="preno-list-section-count tabular-nums">
                  {reconciliation.entries.length} 筆
                </span>
              </div>
              {reconciliation.entries.length === 0 ? (
                <div className="preno-empty-list">此期間尚無已登錄收款紀錄</div>
              ) : (
                <div
                  className="preno-table-scroll"
                  role="region"
                  aria-labelledby="report-recon-caption"
                  tabIndex={0}
                >
                  <table className="preno-data-table">
                    <caption className="sr-only">收款對帳明細</caption>
                    <thead>
                      <tr>
                        <th scope="col">日期</th>
                        <th scope="col">旅客／房號</th>
                        <th scope="col">款項類別</th>
                        <th scope="col">付款方式</th>
                        <th scope="col">後四碼</th>
                        <th scope="col" className="is-num">
                          實收金額
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {reconciliation.entries.map((entry) => {
                        const targetBooking = bookingMap.get(entry.bookingId);
                        return (
                          <tr
                            key={entry.id}
                            className={targetBooking ? 'is-clickable' : ''}
                            onClick={() =>
                              targetBooking && onInspectBooking?.(targetBooking)
                            }
                          >
                            <td className="tabular-nums">{entry.recordedAt}</td>
                            <th scope="row" className="preno-td-strong">
                              {entry.guestName}{' '}
                              <span className="preno-room-chip">
                                {entry.roomCodes}
                              </span>
                            </th>
                            <td>
                              {entry.type === 'deposit'
                                ? '訂金'
                                : entry.type === 'refund'
                                  ? '退款'
                                  : '尾款／全額'}
                            </td>
                            <td>
                              <span className="preno-source-chip">
                                {PAYMENT_METHOD_LABELS[entry.method]}
                              </span>
                            </td>
                            <td className="tabular-nums preno-td-muted">
                              {entry.transferLastFour || '—'}
                            </td>
                            <td className="is-num tabular-nums preno-td-strong">
                              {formatCurrencyTWD(entry.amount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'sources' && (
          <div className="preno-report-stack">
            <section className="swiss-surface-card preno-report-card">
              <div className="preno-list-section-header">
                <span id="report-sources-caption">各訂房來源營收佔比與表現</span>
                <span className="preno-list-section-count">
                  依入住日區間統計
                </span>
              </div>
              <div
                className="preno-table-scroll"
                role="region"
                aria-labelledby="report-sources-caption"
                tabIndex={0}
              >
                <table className="preno-data-table">
                  <caption className="sr-only">各訂房來源營收佔比與表現</caption>
                  <thead>
                    <tr>
                      <th scope="col">訂房來源</th>
                      <th scope="col" className="is-num">
                        訂單數
                      </th>
                      <th scope="col" className="is-num">
                        總房晚
                      </th>
                      <th scope="col" className="is-num">
                        平均客單價
                      </th>
                      <th scope="col" style={{ minWidth: 160 }}>
                        營收佔比
                      </th>
                      <th scope="col" className="is-num">
                        總房費
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sources.map((src) => (
                      <tr key={src.source}>
                        <th scope="row" className="preno-td-strong">
                          {BOOKING_SOURCE_LABELS[src.source]}
                        </th>
                        <td className="is-num tabular-nums">{src.bookingCount}</td>
                        <td className="is-num tabular-nums">{src.roomNights}</td>
                        <td className="is-num tabular-nums">
                          {formatCurrencyTWD(src.averageOrderValue)}
                        </td>
                        <td>
                          <div className="preno-share-cell">
                            <div className="preno-share-track">
                              <div
                                className="preno-share-fill"
                                style={{ width: `${src.sharePercent}%` }}
                              />
                            </div>
                            <span className="tabular-nums">
                              {src.sharePercent.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                        <td className="is-num tabular-nums preno-td-strong">
                          {formatCurrencyTWD(src.revenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'guests' && (
          <div className="preno-report-stack">
            <div className="preno-kpi-grid">
              <div className="preno-kpi-card">
                <div className="preno-kpi-label">期間不重複旅客</div>
                <div className="preno-kpi-value tabular-nums">
                  {guestsSummary.uniqueGuests} 位
                </div>
                <div className="preno-kpi-sub">依聯絡電話歸戶</div>
              </div>
              <div className="preno-kpi-card">
                <div className="preno-kpi-label">老顧客人數</div>
                <div className="preno-kpi-value is-teal tabular-nums">
                  {guestsSummary.returningGuests} 位
                </div>
                <div className="preno-kpi-sub">累計來訪 2 次以上</div>
              </div>
              <div className="preno-kpi-card">
                <div className="preno-kpi-label">老顧客回訪率</div>
                <div className="preno-kpi-value tabular-nums">
                  {guestsSummary.returningRate.toFixed(1)}%
                </div>
                <div className="preno-kpi-sub">直客經營核心指標</div>
              </div>
              <div className="preno-kpi-card">
                <div className="preno-kpi-label">平均住宿晚數</div>
                <div className="preno-kpi-value tabular-nums">
                  {guestsSummary.averageStayNights.toFixed(1)} 晚
                </div>
                <div className="preno-kpi-sub">每筆訂單平均晚數</div>
              </div>
            </div>

            <section className="swiss-surface-card preno-report-card">
              <div className="preno-list-section-header">
                <span id="report-guests-caption">旅客消費與回訪名冊</span>
                <span className="preno-list-section-count tabular-nums">
                  共 {guestsSummary.topGuests.length} 位
                </span>
              </div>
              {guestsSummary.topGuests.length === 0 ? (
                <div className="preno-empty-list">此期間尚無有效旅客紀錄</div>
              ) : (
                <div
                  className="preno-table-scroll"
                  role="region"
                  aria-labelledby="report-guests-caption"
                  tabIndex={0}
                >
                  <table className="preno-data-table">
                    <caption className="sr-only">旅客消費與回訪名冊</caption>
                    <thead>
                      <tr>
                        <th scope="col">旅客姓名</th>
                        <th scope="col">聯絡電話</th>
                        <th scope="col" className="is-num">
                          累計來訪
                        </th>
                        <th scope="col" className="is-num">
                          區間晚數
                        </th>
                        <th scope="col">最近入住</th>
                        <th scope="col" className="is-num">
                          區間消費
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {guestsSummary.topGuests.slice(0, 50).map((g) => (
                        <tr key={`${g.guestPhone}-${g.guestName}`}>
                          <th scope="row" className="preno-td-strong">
                            {g.guestName}
                            {g.stayCount >= 2 && (
                              <span className="preno-returning-badge-inline">
                                ★ 老顧客
                              </span>
                            )}
                          </th>
                          <td className="tabular-nums">{g.guestPhone}</td>
                          <td className="is-num tabular-nums">{g.stayCount} 次</td>
                          <td className="is-num tabular-nums">{g.totalNights} 晚</td>
                          <td className="tabular-nums">{g.lastCheckIn}</td>
                          <td className="is-num tabular-nums preno-td-strong">
                            {formatCurrencyTWD(g.totalSpend)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
          </div>
        </div>
      </div>
    </section>
  );
}
