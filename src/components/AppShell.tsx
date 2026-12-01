import type { ReactNode } from 'react';
import {
  CalendarCheck,
  ClipboardList,
  Grid,
  LogOut,
  Plus,
  Settings,
} from 'lucide-react';
import { APP_BRAND, NAV_LABELS } from '../constants/labels';
import type { AppView, BackendMode, StaffUser } from '../types/domain';

interface AppShellProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onCreateBooking: () => void;
  todayActionCount: number;
  dirtyRoomCount: number;
  overdueDepositCount: number;
  mode: BackendMode;
  user: StaffUser;
  onSignOut: () => Promise<void>;
  children: ReactNode;
}

/* Unified 4-tab order across BOTH Desktop Icon Rail and Mobile Bottom Tab Bar (Option 4-A) */
const NAV_ITEMS: Array<{
  id: AppView;
  icon: typeof Grid;
}> = [
  { id: 'today', icon: CalendarCheck },
  { id: 'timeline', icon: Grid },
  { id: 'bookings', icon: ClipboardList },
  { id: 'settings', icon: Settings },
];

export function AppShell({
  activeView,
  onSelectView,
  onCreateBooking,
  todayActionCount,
  dirtyRoomCount,
  overdueDepositCount,
  mode,
  user,
  onSignOut,
  children,
}: AppShellProps) {
  const todayBadgeCount = todayActionCount + dirtyRoomCount;

  return (
    <div className="preno-shell">
      {/* Desktop / Tablet: Authentic Preno Slim 68px Dark Slate-Navy Icon Rail */}
      <aside className="preno-rail" aria-label="主導覽列">
        <button
          type="button"
          className="preno-rail-brand"
          title={APP_BRAND.title}
          onClick={() => onSelectView('today')}
        >
          <img
            src="./icons/icon-192.png"
            alt={APP_BRAND.title}
            width={36}
            height={36}
            className="preno-rail-logo"
          />
        </button>

        <nav className="preno-rail-nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            const badge =
              item.id === 'today' && todayBadgeCount > 0
                ? todayBadgeCount
                : item.id === 'bookings' && overdueDepositCount > 0
                  ? overdueDepositCount
                  : 0;
            const badgeToneClass =
              item.id === 'bookings'
                ? 'is-danger'
                : item.id === 'today' && todayActionCount === 0 && dirtyRoomCount > 0
                  ? 'is-amber'
                  : '';

            return (
              <button
                key={item.id}
                id={`rail-nav-${item.id}`}
                type="button"
                className={`preno-rail-btn ${isActive ? 'active' : ''}`}
                onClick={() => onSelectView(item.id)}
              >
                <span className="preno-rail-icon-wrap">
                  <Icon size={20} strokeWidth={isActive ? 2.2 : 1.85} />
                  {badge > 0 && (
                    <span
                      className={`preno-rail-badge tabular-nums ${badgeToneClass}`}
                    >
                      {badge}
                    </span>
                  )}
                </span>
                <span className="preno-rail-label">{NAV_LABELS[item.id]}</span>
              </button>
            );
          })}
        </nav>

        <div className="preno-rail-footer">
          <span
            className={`preno-sync-pip ${mode === 'demo' ? 'is-demo' : ''}`}
            title={
              mode === 'firebase'
                ? `雲端同步中｜${user.email}`
                : `本機預覽｜${user.email}`
            }
          />
          <button
            id="btn-desktop-signout"
            type="button"
            className="preno-rail-btn preno-rail-signout"
            title={`登出（${user.email}）`}
            aria-label="登出系統"
            onClick={() => void onSignOut()}
          >
            <LogOut size={18} />
            <span className="preno-rail-label">登出</span>
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="preno-main">
        {/* Mobile Only: Authentic Preno Dark Slate-Navy Top Header */}
        <header className="preno-mobile-header">
          <button
            type="button"
            className="preno-mobile-brand-btn"
            aria-label={APP_BRAND.shortTitle}
            title={
              mode === 'firebase'
                ? `雲端同步中｜${user.email}`
                : `本機預覽｜${user.email}`
            }
            onClick={() => onSelectView('today')}
          >
            <img
              src="./icons/icon-192.png"
              alt=""
              width={28}
              height={28}
              className="preno-mobile-brand-logo"
            />
            <span
              className={`preno-sync-pip preno-mobile-sync-pip ${
                mode === 'demo' ? 'is-demo' : ''
              }`}
            />
          </button>

          <h1 className="preno-mobile-title">{NAV_LABELS[activeView]}</h1>

          <button
            id="btn-mobile-add-booking"
            type="button"
            className="preno-mobile-add-btn"
            aria-label="新增訂房"
            onClick={onCreateBooking}
          >
            <Plus size={20} strokeWidth={2.5} />
          </button>
        </header>

        <main className="preno-workspace">{children}</main>
      </div>

      {/* Mobile Bottom 4-Tab Bar (Unified Order: 今日 → 房況 → 訂單 → 設定) */}
      <nav className="preno-mobile-tabs" aria-label="行動版底部導覽">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          const showDot =
            (item.id === 'today' && dirtyRoomCount > 0) ||
            (item.id === 'bookings' && overdueDepositCount > 0);
          const dotTone = item.id === 'bookings' ? 'is-danger' : '';

          return (
            <button
              key={item.id}
              id={`mobile-tab-${item.id}`}
              type="button"
              className={`preno-mobile-tab ${isActive ? 'active' : ''}`}
              onClick={() => onSelectView(item.id)}
            >
              <span className="preno-mobile-tab-icon">
                <Icon size={21} strokeWidth={isActive ? 2.2 : 1.8} />
                {showDot && <span className={`preno-mobile-dot ${dotTone}`} />}
              </span>
              <span>{NAV_LABELS[item.id]}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
