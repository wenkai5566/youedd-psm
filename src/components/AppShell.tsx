import type { ReactNode } from 'react';
import {
  BarChart3,
  CalendarCheck,
  ClipboardList,
  Grid,
  LogOut,
  Plus,
  Settings,
  Sparkles,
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

const DESKTOP_NAV_ITEMS: Array<{
  id: AppView;
  icon: typeof Grid;
}> = [
  { id: 'today', icon: CalendarCheck },
  { id: 'timeline', icon: Grid },
  { id: 'bookings', icon: ClipboardList },
  { id: 'housekeeping', icon: Sparkles },
  { id: 'reports', icon: BarChart3 },
  { id: 'settings', icon: Settings },
];

const MOBILE_TAB_ITEMS: Array<{
  id: AppView;
  icon: typeof Grid;
}> = [
  { id: 'today', icon: CalendarCheck },
  { id: 'timeline', icon: Grid },
  { id: 'bookings', icon: ClipboardList },
  { id: 'housekeeping', icon: Sparkles },
  { id: 'reports', icon: BarChart3 },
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
  const getBadge = (id: AppView): { count: number; toneClass: string } => {
    if (id === 'today' && todayActionCount > 0) {
      return { count: todayActionCount, toneClass: '' };
    }
    if (id === 'housekeeping' && dirtyRoomCount > 0) {
      return { count: dirtyRoomCount, toneClass: 'is-amber' };
    }
    if (id === 'bookings' && overdueDepositCount > 0) {
      return { count: overdueDepositCount, toneClass: 'is-danger' };
    }
    return { count: 0, toneClass: '' };
  };

  return (
    <div className="preno-shell preno-shell-topnav">
      {/* Desktop / Tablet: Authentic Preno Dark Slate-Navy Top Navigation Bar */}
      <header className="preno-desktop-topnav">
        <div className="preno-topnav-left">
          <button
            type="button"
            className="preno-topnav-brand"
            title={APP_BRAND.title}
            onClick={() => onSelectView('timeline')}
          >
            <img
              src="./icons/icon-192.png"
              alt=""
              width={28}
              height={28}
              className="preno-topnav-logo"
            />
            <span className="preno-topnav-brand-name">{APP_BRAND.shortTitle}</span>
          </button>

          <nav className="preno-topnav-links" aria-label="主導覽列">
            {DESKTOP_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              const badge = getBadge(item.id);
              return (
                <button
                  key={item.id}
                  id={`rail-nav-${item.id}`}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  className={`preno-topnav-link ${isActive ? 'active' : ''}`}
                  onClick={() => onSelectView(item.id)}
                >
                  <Icon size={16} strokeWidth={isActive ? 2.25 : 1.85} aria-hidden="true" />
                  <span>{NAV_LABELS[item.id]}</span>
                  {badge.count > 0 && (
                    <span
                      className={`preno-topnav-badge tabular-nums ${badge.toneClass}`}
                    >
                      {badge.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="preno-topnav-right">
          <button
            id="btn-topnav-new-booking"
            type="button"
            className="preno-btn-teal preno-topnav-cta"
            onClick={onCreateBooking}
          >
            <Plus size={15} strokeWidth={2.5} aria-hidden="true" />
            新增訂房
          </button>

          <span className="preno-topnav-divider" aria-hidden="true" />

          <span
            className="preno-topnav-sync"
            title={
              mode === 'firebase'
                ? `雲端即時同步｜${user.email}`
                : `本機預覽模式｜${user.email}`
            }
          >
            <span
              className={`preno-sync-pip ${mode === 'demo' ? 'is-demo' : ''}`}
              aria-hidden="true"
            />
            <span className="preno-topnav-user">{user.displayName}</span>
          </span>

          <button
            id="btn-desktop-signout"
            type="button"
            className="preno-topnav-signout"
            title={`登出（${user.email}）`}
            aria-label="登出系統"
            onClick={() => void onSignOut()}
          >
            <LogOut size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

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

          <div className="preno-mobile-header-actions">
            <button
              id="btn-mobile-settings"
              type="button"
              aria-label="系統設定"
              aria-current={activeView === 'settings' ? 'page' : undefined}
              className={`preno-mobile-icon-btn ${
                activeView === 'settings' ? 'active' : ''
              }`}
              onClick={() => onSelectView('settings')}
            >
              <Settings size={19} strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              id="btn-mobile-add-booking"
              type="button"
              className="preno-mobile-add-btn"
              aria-label="新增訂房"
              onClick={onCreateBooking}
            >
              <Plus size={20} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="preno-workspace">{children}</main>
      </div>

      {/* Mobile Bottom 5-Tab Bar: 今日 → 房況 → 訂單 → 房務 → 報表 */}
      <nav className="preno-mobile-tabs" aria-label="行動版底部導覽">
        {MOBILE_TAB_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          const badge = getBadge(item.id);
          const showDot = badge.count > 0;

          return (
            <button
              key={item.id}
              id={`mobile-tab-${item.id}`}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              className={`preno-mobile-tab ${isActive ? 'active' : ''}`}
              onClick={() => onSelectView(item.id)}
            >
              <span className="preno-mobile-tab-icon">
                <Icon size={20} strokeWidth={isActive ? 2.2 : 1.8} aria-hidden="true" />
                {showDot && (
                  <span
                    className={`preno-mobile-dot ${
                      badge.toneClass === 'is-danger' ? 'is-danger' : ''
                    }`}
                  />
                )}
              </span>
              <span>{NAV_LABELS[item.id]}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
