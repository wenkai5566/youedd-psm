import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell, type SettingsTabId } from './components/AppShell';
import { AuthGate } from './components/AuthGate';
import { BookingDetailDrawer } from './components/BookingDetailDrawer';
import {
  BookingFormModal,
  type BookingDraftPreset,
} from './components/BookingFormModal';
import { BookingsListView } from './components/BookingsListView';
import { HousekeepingView } from './components/HousekeepingView';
import { ReportsView } from './components/ReportsView';
import {
  RoomBlockModal,
  type RoomBlockDraftPreset,
} from './components/RoomBlockModal';
import {
  RoomTimelineView,
  type GridDisplayMode,
} from './components/RoomTimelineView';
import { SettingsView } from './components/SettingsView';
import { ToastContainer } from './components/ToastContainer';
import { TodayOperationsView } from './components/TodayOperationsView';
import { getDepositTrackingState, getTodayISO } from './domain/bookingLogic';
import { useGuesthouseData } from './hooks/useGuesthouseData';
import { useMediaQuery } from './hooks/useMediaQuery';
import { consumeOverlayPopState } from './hooks/useOverlayBackDismiss';
import type { AppView, Booking, BookingInput, RoomBlock } from './types/domain';

interface NavSnapshot {
  view: AppView;
  displayMode: GridDisplayMode;
  bookingId: string | null;
  formMode: 'new' | 'edit' | null;
  editingBookingId: string | null;
}

interface AppNavHistoryState {
  youeddNav?: Partial<NavSnapshot> & {
    view: AppView;
    displayMode: GridDisplayMode;
  };
}

const DEFAULT_HOME_VIEW: AppView = 'today';

const VALID_VIEWS = new Set<AppView>([
  'today',
  'timeline',
  'bookings',
  'housekeeping',
  'reports',
  'settings',
]);

function buildNavHash(nav: NavSnapshot): string {
  if (nav.formMode === 'new') return '#/new-booking';
  if (nav.formMode === 'edit' && nav.editingBookingId) {
    return `#/edit-booking/${encodeURIComponent(nav.editingBookingId)}`;
  }
  if (nav.bookingId) {
    return `#/booking/${encodeURIComponent(nav.bookingId)}`;
  }
  if (nav.view === 'timeline' && nav.displayMode === 'calendar') {
    return '#/timeline/calendar';
  }
  return `#/${nav.view}`;
}

function readInitialRouteFromHash(): {
  view: AppView;
  displayMode: GridDisplayMode;
} {
  if (typeof window === 'undefined') {
    return { view: DEFAULT_HOME_VIEW, displayMode: 'grid' };
  }
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) {
    return { view: DEFAULT_HOME_VIEW, displayMode: 'grid' };
  }
  const [first, second] = raw.split('/');
  if (first === 'timeline' && second === 'calendar') {
    return { view: 'timeline', displayMode: 'calendar' };
  }
  if (VALID_VIEWS.has(first as AppView)) {
    return { view: first as AppView, displayMode: 'grid' };
  }
  return { view: DEFAULT_HOME_VIEW, displayMode: 'grid' };
}

export default function App() {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const initialRoute = useMemo(() => readInitialRouteFromHash(), []);
  const [activeView, setActiveView] = useState<AppView>(initialRoute.view);
  const [lastMainView, setLastMainView] = useState<AppView>(
    initialRoute.view === 'settings' ? DEFAULT_HOME_VIEW : initialRoute.view
  );
  const [settingsTabPreset, setSettingsTabPreset] =
    useState<SettingsTabId>('rooms');

  const [todayDate, setTodayDate] = useState<string>(() => getTodayISO());
  const [timelineDisplayMode, setTimelineDisplayMode] =
    useState<GridDisplayMode>(initialRoute.displayMode);
  const [calendarSheetOpen, setCalendarSheetOpen] = useState(false);

  const [inspectedBookingId, setInspectedBookingId] = useState<string | null>(
    null
  );
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [draftPreset, setDraftPreset] = useState<BookingDraftPreset | null>(null);

  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<RoomBlock | null>(null);
  const [blockDraftPreset, setBlockDraftPreset] =
    useState<RoomBlockDraftPreset | null>(null);

  const {
    mode,
    user,
    authReady,
    isAuthorized,
    accessConfig,
    specialHolidayDates,
    remittanceConfig,
    rooms,
    bookings,
    roomBlocks,
    toasts,
    pushToast,
    signInWithGoogle,
    signOut,
    saveBooking,
    updateBookingStatus,
    updateBookingRoomLock,
    recordBookingDeposit,
    markBookingPaidInFull,
    saveRoom,
    updateRoomHousekeeping,
    bulkUpdateRoomHousekeeping,
    deleteRoom,
    saveRoomBlock,
    deleteRoomBlock,
    updateAllowedEmails,
    updateSpecialHolidays,
    updateRemittanceConfig,
    resetDemoData,
  } = useGuesthouseData();

  const bookingsRef = useRef(bookings);
  useEffect(() => {
    bookingsRef.current = bookings;
  }, [bookings]);

  /* Push real user-activated history entries on tab/mode/full-page switches (never on mount,
     so Chromium's History Manipulation Intervention never marks entry 0 as skippable). */
  const pushNavHistory = useCallback((nav: NavSnapshot) => {
    if (typeof window === 'undefined' || !window.history?.pushState) {
      return;
    }
    const prevState =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    const nextState: AppNavHistoryState = {
      ...prevState,
      youeddNav: nav,
    };
    window.history.pushState(nextState, '', buildNavHash(nav));
  }, []);

  const handleSelectView = useCallback(
    (nextView: AppView) => {
      setCalendarSheetOpen(false);
      setBlockModalOpen(false);
      const hadOverlay = Boolean(inspectedBookingId || formModalOpen);
      setInspectedBookingId(null);
      setFormModalOpen(false);
      setEditingBooking(null);
      if (nextView !== 'settings') {
        setLastMainView(nextView);
      }
      if (activeView !== nextView || hadOverlay) {
        pushNavHistory({
          view: nextView,
          displayMode: timelineDisplayMode,
          bookingId: null,
          formMode: null,
          editingBookingId: null,
        });
      }
      setActiveView(nextView);
    },
    [activeView, formModalOpen, inspectedBookingId, pushNavHistory, timelineDisplayMode]
  );

  const handleOpenSettingsTab = useCallback(
    (tab: SettingsTabId) => {
      setSettingsTabPreset(tab);
      handleSelectView('settings');
    },
    [handleSelectView]
  );

  const handleBackFromSettings = useCallback(() => {
    handleSelectView(lastMainView === 'settings' ? 'today' : lastMainView);
  }, [handleSelectView, lastMainView]);

  const handleTimelineDisplayModeChange = useCallback(
    (nextMode: GridDisplayMode) => {
      setCalendarSheetOpen(false);
      if (timelineDisplayMode !== nextMode) {
        pushNavHistory({
          view: activeView,
          displayMode: nextMode,
          bookingId: null,
          formMode: null,
          editingBookingId: null,
        });
      }
      setTimelineDisplayMode(nextMode);
    },
    [activeView, pushNavHistory, timelineDisplayMode]
  );

  /* Restore tab, timeline mode, and full-page Booking View / New Booking on Desktop & Mobile Back/Forward */
  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const handlePopState = (event: PopStateEvent) => {
      if (consumeOverlayPopState(event)) {
        return;
      }

      const nav = (event.state as AppNavHistoryState | null)?.youeddNav;
      setCalendarSheetOpen(false);
      setBlockModalOpen(false);

      if (nav) {
        setActiveView(nav.view);
        setTimelineDisplayMode(nav.displayMode);
        setInspectedBookingId(nav.bookingId ?? null);

        if (nav.formMode === 'new') {
          setEditingBooking(null);
          setDraftPreset(null);
          setFormModalOpen(true);
        } else if (nav.formMode === 'edit' && nav.editingBookingId) {
          const found = bookingsRef.current.find(
            (b) => b.id === nav.editingBookingId
          );
          if (found) {
            setEditingBooking(found);
            setDraftPreset(null);
            setFormModalOpen(true);
          } else {
            setEditingBooking(null);
            setFormModalOpen(false);
          }
        } else {
          setFormModalOpen(false);
          setEditingBooking(null);
        }
      } else {
        const fallback = readInitialRouteFromHash();
        setActiveView(fallback.view);
        setTimelineDisplayMode(fallback.displayMode);
        setInspectedBookingId(null);
        setFormModalOpen(false);
        setEditingBooking(null);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const { todayActionCount, overdueDepositCount } = useMemo(() => {
    const today = getTodayISO();
    let actions = 0;
    let overdue = 0;
    for (const b of bookings) {
      if (b.status === 'cancelled') continue;
      if (
        (b.checkInDate === today && b.status === 'confirmed') ||
        (b.checkOutDate === today && b.status === 'checked_in')
      ) {
        actions += 1;
      }
      if (getDepositTrackingState(b, today) === 'deposit_overdue') {
        overdue += 1;
      }
    }
    return { todayActionCount: actions, overdueDepositCount: overdue };
  }, [bookings]);

  const dirtyRoomCount = useMemo(
    () =>
      rooms.filter((r) => r.isActive && r.housekeepingStatus !== 'clean').length,
    [rooms]
  );

  const inspectedBooking = useMemo(
    () => bookings.find((b) => b.id === inspectedBookingId) || null,
    [bookings, inspectedBookingId]
  );

  const openInspectBooking = useCallback(
    (booking: Booking) => {
      setCalendarSheetOpen(false);
      setFormModalOpen(false);
      setEditingBooking(null);
      if (inspectedBookingId !== booking.id) {
        pushNavHistory({
          view: activeView,
          displayMode: timelineDisplayMode,
          bookingId: booking.id,
          formMode: null,
          editingBookingId: null,
        });
      }
      setInspectedBookingId(booking.id);
    },
    [activeView, inspectedBookingId, pushNavHistory, timelineDisplayMode]
  );

  const closeInspectBooking = useCallback(() => {
    const curNav = (window.history.state as AppNavHistoryState | null)?.youeddNav;
    if (curNav?.bookingId && curNav.bookingId === inspectedBookingId) {
      window.history.back();
      return;
    }
    setInspectedBookingId(null);
  }, [inspectedBookingId]);

  const openNewBooking = useCallback(
    (preset?: BookingDraftPreset) => {
      setCalendarSheetOpen(false);
      setInspectedBookingId(null);
      setEditingBooking(null);
      setDraftPreset(preset || null);
      pushNavHistory({
        view: activeView,
        displayMode: timelineDisplayMode,
        bookingId: null,
        formMode: 'new',
        editingBookingId: null,
      });
      setFormModalOpen(true);
    },
    [activeView, pushNavHistory, timelineDisplayMode]
  );

  const openEditBooking = useCallback(
    (booking: Booking) => {
      setInspectedBookingId(null);
      setDraftPreset(null);
      setEditingBooking(booking);
      pushNavHistory({
        view: activeView,
        displayMode: timelineDisplayMode,
        bookingId: null,
        formMode: 'edit',
        editingBookingId: booking.id,
      });
      setFormModalOpen(true);
    },
    [activeView, pushNavHistory, timelineDisplayMode]
  );

  const closeBookingForm = useCallback(() => {
    const curNav = (window.history.state as AppNavHistoryState | null)?.youeddNav;
    if (curNav?.formMode) {
      window.history.back();
      return;
    }
    setFormModalOpen(false);
    setEditingBooking(null);
  }, []);

  const openNewRoomBlock = (preset?: RoomBlockDraftPreset) => {
    setEditingBlock(null);
    setBlockDraftPreset(preset || null);
    setBlockModalOpen(true);
  };

  const openInspectRoomBlock = (block: RoomBlock) => {
    setBlockDraftPreset(null);
    setEditingBlock(block);
    setBlockModalOpen(true);
  };

  const handleMoveBooking = async (
    booking: Booking,
    nextInput: BookingInput,
    summaryLabel: string
  ) => {
    try {
      await saveBooking(nextInput, booking.id, summaryLabel);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '無法移動此訂房';
      pushToast(msg, 'error');
    }
  };

  if (!authReady || !user || !isAuthorized) {
    return (
      <>
        <AuthGate
          mode={mode}
          user={user}
          authReady={authReady}
          isAuthorized={isAuthorized}
          allowedEmails={accessConfig.allowedEmails}
          onSignInWithGoogle={signInWithGoogle}
          onSignOut={signOut}
        />
        <ToastContainer toasts={toasts} />
      </>
    );
  }

  return (
    <>
      <AppShell
        activeView={activeView}
        onSelectView={handleSelectView}
        onOpenSettingsTab={handleOpenSettingsTab}
        onBackFromSettings={handleBackFromSettings}
        onCreateBooking={() => openNewBooking()}
        todayActionCount={todayActionCount}
        dirtyRoomCount={dirtyRoomCount}
        overdueDepositCount={overdueDepositCount}
        mode={mode}
        user={user}
        onSignOut={signOut}
      >
        {activeView === 'today' && (
          <TodayOperationsView
            rooms={rooms}
            bookings={bookings}
            selectedDate={todayDate}
            onChangeDate={setTodayDate}
            onInspectBooking={openInspectBooking}
            onQuickStatusChange={updateBookingStatus}
            onNavigateHousekeeping={() => handleSelectView('housekeeping')}
          />
        )}

        {activeView === 'timeline' && (
          <RoomTimelineView
            rooms={rooms}
            bookings={bookings}
            roomBlocks={roomBlocks}
            specialHolidayDates={specialHolidayDates}
            isDesktop={isDesktop}
            displayMode={timelineDisplayMode}
            onDisplayModeChange={handleTimelineDisplayModeChange}
            calendarSheetOpen={calendarSheetOpen}
            onCalendarSheetOpenChange={setCalendarSheetOpen}
            onCreateBookingAt={(preset) => openNewBooking(preset)}
            onInspectBooking={openInspectBooking}
            onMoveBooking={handleMoveBooking}
            onCreateRoomBlockAt={(roomId, startDate) =>
              openNewRoomBlock({ roomId, startDate })
            }
            onInspectRoomBlock={openInspectRoomBlock}
            onToggleHousekeeping={updateRoomHousekeeping}
            onNotifyError={(msg) => pushToast(msg, 'error')}
          />
        )}

        {activeView === 'bookings' && (
          <BookingsListView
            rooms={rooms}
            bookings={bookings}
            onInspectBooking={openInspectBooking}
            onNotify={(msg) => pushToast(msg, 'success')}
          />
        )}

        {activeView === 'housekeeping' && (
          <HousekeepingView
            rooms={rooms}
            bookings={bookings}
            roomBlocks={roomBlocks}
            onUpdateHousekeeping={updateRoomHousekeeping}
            onBulkUpdateHousekeeping={bulkUpdateRoomHousekeeping}
            onInspectBooking={openInspectBooking}
          />
        )}

        {activeView === 'reports' && (
          <ReportsView
            rooms={rooms}
            bookings={bookings}
            onInspectBooking={openInspectBooking}
            onNotify={(msg) => pushToast(msg, 'success')}
          />
        )}

        {activeView === 'settings' && (
          <SettingsView
            key={settingsTabPreset}
            initialTab={settingsTabPreset}
            mode={mode}
            currentUser={user}
            rooms={rooms}
            roomBlocks={roomBlocks}
            accessConfig={accessConfig}
            specialHolidayDates={specialHolidayDates}
            remittanceConfig={remittanceConfig}
            onSaveRoom={saveRoom}
            onDeleteRoom={deleteRoom}
            onCreateRoomBlock={openNewRoomBlock}
            onInspectRoomBlock={openInspectRoomBlock}
            onUpdateAllowedEmails={updateAllowedEmails}
            onUpdateSpecialHolidays={updateSpecialHolidays}
            onUpdateRemittanceConfig={updateRemittanceConfig}
            onResetDemoData={resetDemoData}
            onSignOut={signOut}
          />
        )}
      </AppShell>

      <BookingDetailDrawer
        booking={inspectedBooking}
        allBookings={bookings}
        rooms={rooms}
        remittanceConfig={remittanceConfig}
        onClose={closeInspectBooking}
        onInspectOtherBooking={openInspectBooking}
        onEdit={openEditBooking}
        onStatusChange={updateBookingStatus}
        onToggleRoomLock={updateBookingRoomLock}
        onRecordDeposit={recordBookingDeposit}
        onMarkPaidInFull={markBookingPaidInFull}
        onNotify={(msg) => pushToast(msg, 'success')}
      />

      {formModalOpen && (
        <BookingFormModal
          key={`${editingBooking?.id || 'new'}-${(draftPreset?.roomIds || []).join(',')}-${draftPreset?.checkInDate || ''}-${draftPreset?.checkOutDate || ''}`}
          rooms={rooms}
          bookings={bookings}
          roomBlocks={roomBlocks}
          specialHolidayDates={specialHolidayDates}
          editingBooking={editingBooking}
          preset={draftPreset}
          onClose={closeBookingForm}
          onSubmit={async (input, existingId) => {
            await saveBooking(input, existingId);
          }}
        />
      )}

      {blockModalOpen && (
        <RoomBlockModal
          key={`${editingBlock?.id || 'new'}-${blockDraftPreset?.roomId || ''}-${blockDraftPreset?.startDate || ''}`}
          rooms={rooms}
          bookings={bookings}
          roomBlocks={roomBlocks}
          editingBlock={editingBlock}
          preset={blockDraftPreset}
          onClose={() => setBlockModalOpen(false)}
          onSubmit={async (input, existingBlockId) => {
            await saveRoomBlock(input, existingBlockId);
          }}
          onDelete={deleteRoomBlock}
        />
      )}

      <ToastContainer toasts={toasts} />
    </>
  );
}
