import { useCallback, useEffect, useMemo, useState } from 'react';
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

interface AppNavHistoryState {
  youeddNav?: {
    view: AppView;
    displayMode: GridDisplayMode;
  };
}

const DEFAULT_HOME_VIEW: AppView = 'today';

export default function App() {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const [activeView, setActiveView] = useState<AppView>(DEFAULT_HOME_VIEW);
  const [lastMainView, setLastMainView] = useState<AppView>(DEFAULT_HOME_VIEW);
  const [settingsTabPreset, setSettingsTabPreset] =
    useState<SettingsTabId>('rooms');

  const [todayDate, setTodayDate] = useState<string>(() => getTodayISO());
  const [timelineDisplayMode, setTimelineDisplayMode] =
    useState<GridDisplayMode>('grid');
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

  /* Push real user-activated history entries on tab/mode switches (never on mount,
     so Chromium's History Manipulation Intervention never marks entry 0 as skippable). */
  const pushNavHistory = useCallback(
    (nextView: AppView, nextMode: GridDisplayMode) => {
      if (typeof window === 'undefined' || !window.history?.pushState) {
        return;
      }
      const prevState =
        window.history.state && typeof window.history.state === 'object'
          ? (window.history.state as Record<string, unknown>)
          : {};
      const nextState: AppNavHistoryState = {
        ...prevState,
        youeddNav: { view: nextView, displayMode: nextMode },
      };
      window.history.pushState(nextState, '');
    },
    []
  );

  const handleSelectView = useCallback(
    (nextView: AppView) => {
      setCalendarSheetOpen(false);
      setInspectedBookingId(null);
      setFormModalOpen(false);
      if (nextView !== 'settings') {
        setLastMainView(nextView);
      }
      if (activeView !== nextView) {
        pushNavHistory(nextView, timelineDisplayMode);
      }
      setActiveView(nextView);
    },
    [activeView, pushNavHistory, timelineDisplayMode]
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
        pushNavHistory(activeView, nextMode);
      }
      setTimelineDisplayMode(nextMode);
    },
    [activeView, pushNavHistory, timelineDisplayMode]
  );

  /* Restore tab/view state on browser/Android Back once all modal/drawer CloseWatchers are closed */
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
      if (nav) {
        setActiveView(nav.view);
        setTimelineDisplayMode(nav.displayMode);
      } else {
        setActiveView(DEFAULT_HOME_VIEW);
        setTimelineDisplayMode('grid');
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

  const openNewBooking = (preset?: BookingDraftPreset) => {
    setEditingBooking(null);
    setDraftPreset(preset || null);
    setFormModalOpen(true);
  };

  const openEditBooking = (booking: Booking) => {
    setInspectedBookingId(null);
    setDraftPreset(null);
    setEditingBooking(booking);
    setFormModalOpen(true);
  };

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
            onInspectBooking={(b) => setInspectedBookingId(b.id)}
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
            onInspectBooking={(b) => setInspectedBookingId(b.id)}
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
            onInspectBooking={(b) => setInspectedBookingId(b.id)}
            onCreateBooking={() => openNewBooking()}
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
            onInspectBooking={(b) => setInspectedBookingId(b.id)}
          />
        )}

        {activeView === 'reports' && (
          <ReportsView
            rooms={rooms}
            bookings={bookings}
            onInspectBooking={(b) => setInspectedBookingId(b.id)}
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
        onClose={() => setInspectedBookingId(null)}
        onInspectOtherBooking={(b) => setInspectedBookingId(b.id)}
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
          onClose={() => setFormModalOpen(false)}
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
