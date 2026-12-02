import { useState, type ReactNode } from 'react';
import {
  BarChart3,
  BedDouble,
  CalendarCheck,
  CalendarHeart,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Grid,
  Landmark,
  LogOut,
  Menu,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { APP_BRAND, NAV_LABELS } from '../constants/labels';
import type { AppView, BackendMode, StaffUser } from '../types/domain';
import { NativeModalDialog } from './NativeModalDialog';

export type SettingsTabId = 'rooms' | 'holidays' | 'remittance' | 'access';

interface AppShellProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onOpenSettingsTab?: (tab: SettingsTabId) => void;
  onBackFromSettings?: () => void;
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

const SETTINGS_MENU_SHORTCUTS: Array<{
  id: SettingsTabId;
  title: string;
  subtitle: string;
  icon: typeof BedDouble;
}> = [
  {
    id: 'rooms',
    title: '房型與房價・鎖房排程',
    subtitle: '管理 15 間客房定價、加床規則與維修鎖房',
    icon: BedDouble,
  },
  {
    id: 'holidays',
    title: '特殊假日設定',
    subtitle: '設定春節、連假等自動套用假日房價日期',
    icon: CalendarHeart,
  },
  {
    id: 'remittance',
    title: '匯款帳號與 LINE 通知',
    subtitle: '編輯銀行帳號與訂房確認訊息範本',
    icon: Landmark,
  },
  {
    id: 'access',
    title: '團隊授權與系統管理',
    subtitle: '管理員工白名單與展示資料重設',
    icon: ShieldCheck,
  },
];

export function AppShell({
  activeView,
  onSelectView,
  onOpenSettingsTab,
  onBackFromSettings,
  onCreateBooking,
  todayActionCount,
  dirtyRoomCount,
  overdueDepositCount,
  mode,
  user,
  onSignOut,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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

  const isMobileSettingsSubpage = activeView === 'settings';

  const handleJumpSettings = (tab: SettingsTabId) => {
    setMobileMenuOpen(false);
    if (onOpenSettingsTab) {
      onOpenSettingsTab(tab);
    } else {
      onSelectView('settings');
    }
  };

  return (
    <div
      className={`preno-shell preno-shell-topnav ${
        isMobileSettingsSubpage ? 'is-mobile-subpage' : ''
      }`}
    >
      {/* Desktop / Tablet: Authentic 2026 Native Preno Pure White Flat Top Navigation Bar */}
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
              width={24}
              height={24}
              className="preno-topnav-logo"
            />
            <span className="preno-topnav-brand-name">{APP_BRAND.shortTitle}</span>
          </button>

          <nav className="preno-topnav-links" aria-label="主導覽列">
            {DESKTOP_NAV_ITEMS.filter((i) => i.id !== 'settings').map((item) => {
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
            className="btn btn-primary preno-topnav-cta"
            onClick={onCreateBooking}
          >
            <Plus size={14} strokeWidth={2.5} aria-hidden="true" />
            新增訂房
          </button>

          <button
            id="rail-nav-settings"
            type="button"
            aria-current={activeView === 'settings' ? 'page' : undefined}
            className={`preno-topnav-util-btn ${activeView === 'settings' ? 'active' : ''}`}
            onClick={() => onSelectView('settings')}
          >
            <Settings size={15} strokeWidth={1.9} aria-hidden="true" />
            <span>{NAV_LABELS.settings}</span>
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
            <span className="preno-topnav-avatar" aria-hidden="true">
              {(user.displayName || '管').slice(0, 1)}
            </span>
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
            <LogOut size={15} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Content Workspace */}
      <div className="preno-main">
        {/* Mobile Only: Clean Native App Header */}
        <header className="preno-mobile-header">
          {isMobileSettingsSubpage ? (
            <>
              <button
                id="btn-mobile-settings-back"
                type="button"
                className="preno-mobile-back-btn"
                aria-label="返回上一頁"
                onClick={() =>
                  onBackFromSettings ? onBackFromSettings() : onSelectView('today')
                }
              >
                <ChevronLeft size={20} strokeWidth={2.2} aria-hidden="true" />
                <span>返回</span>
              </button>

              <h1 className="preno-mobile-title">系統設定</h1>

              <span className="preno-mobile-header-spacer" aria-hidden="true" />
            </>
          ) : (
            <>
              <button
                id="btn-mobile-menu"
                type="button"
                className="preno-mobile-menu-trigger"
                aria-label="帳號與系統設定選單"
                aria-haspopup="dialog"
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen(true)}
              >
                <span className="preno-mobile-brand-avatar">
                  <img
                    src="./icons/icon-192.png"
                    alt=""
                    width={26}
                    height={26}
                    className="preno-mobile-brand-logo"
                  />
                  <span
                    className={`preno-sync-pip preno-mobile-sync-pip ${
                      mode === 'demo' ? 'is-demo' : ''
                    }`}
                  />
                </span>
                <Menu size={16} strokeWidth={2.1} aria-hidden="true" />
              </button>

              <h1 className="preno-mobile-title">{NAV_LABELS[activeView]}</h1>

              <div className="preno-mobile-header-actions">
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
            </>
          )}
        </header>

        <main className="preno-workspace">{children}</main>
      </div>

      {/* Mobile Bottom 5-Tab Bar (hidden while drilled into Settings sub-page) */}
      {!isMobileSettingsSubpage && (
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
      )}

      {/* Mobile Workspace & Settings Bottom Sheet */}
      {mobileMenuOpen && (
        <NativeModalDialog
          labelledBy="mobile-menu-sheet-title"
          maxWidth={440}
          className="is-mobile-sheet"
          onClose={() => setMobileMenuOpen(false)}
        >
          <div className="modal-card mobile-menu-sheet">
            <div className="mobile-sheet-grabber" aria-hidden="true" />
            <div className="mobile-menu-profile">
              <div className="mobile-menu-profile-left">
                <img
                  src="./icons/icon-192.png"
                  alt=""
                  width={40}
                  height={40}
                  className="mobile-menu-logo"
                />
                <div>
                  <h2 id="mobile-menu-sheet-title" className="mobile-menu-name">
                    {user.displayName}
                  </h2>
                  <div className="mobile-menu-sub">
                    <span
                      className={`preno-sync-pip ${mode === 'demo' ? 'is-demo' : ''}`}
                      aria-hidden="true"
                    />
                    <span>
                      {mode === 'firebase' ? '雲端即時同步中' : '本機展示模式'}・
                      {user.email}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="關閉選單"
                onClick={() => setMobileMenuOpen(false)}
              >
                <X size={19} />
              </button>
            </div>

            <div className="mobile-menu-section-label">系統設定</div>
            <div className="mobile-menu-list">
              {SETTINGS_MENU_SHORTCUTS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    id={`btn-mobile-menu-${item.id}`}
                    type="button"
                    className="mobile-menu-item"
                    onClick={() => handleJumpSettings(item.id)}
                  >
                    <span className="mobile-menu-item-icon" aria-hidden="true">
                      <Icon size={18} />
                    </span>
                    <span className="mobile-menu-item-text">
                      <span className="mobile-menu-item-title">{item.title}</span>
                      <span className="mobile-menu-item-sub">{item.subtitle}</span>
                    </span>
                    <ChevronRight size={16} className="mobile-menu-item-arrow" aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            <div className="mobile-menu-footer">
              <button
                id="btn-mobile-menu-signout"
                type="button"
                className="btn btn-danger-outline"
                style={{ width: '100%' }}
                onClick={() => {
                  setMobileMenuOpen(false);
                  void onSignOut();
                }}
              >
                <LogOut size={16} aria-hidden="true" />
                登出系統
              </button>
            </div>
          </div>
        </NativeModalDialog>
      )}
    </div>
  );
}
