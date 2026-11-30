import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AuthGate } from './components/AuthGate';
import { BookingDetailDrawer } from './components/BookingDetailDrawer';
import {
  BookingFormModal,
  type BookingDraftPreset,
} from './components/BookingFormModal';
import { BookingsListView } from './components/BookingsListView';
import { HousekeepingView } from './components/HousekeepingView';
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
import { getTodayISO } from './domain/bookingLogic';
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

export default function App() {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const defaultHomeView: AppView = isDesktop ? 'timeline' : 'today';
  const [selectedView, setSelectedView] = useState<AppView | null>(null);
  const activeView: AppView = selectedView ?? defaultHomeView;

  const [todayDate, setTodayDate] = useState<string>(() => getTodayISO());
  const [timelineDisplayMode, setTimelineDisplayMode] =
    useState<GridDisplayMode>('grid');
  const [calendarSheetOpen, setCalendarSheetOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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

  const defaultHomeViewRef = useRef<AppView>(defaultHomeView);
  useEffect(() => {
    defaultHomeViewRef.current = defaultHomeView;
  }, [defaultHomeView]);

  const {
    mode,
    user,
    authReady,
    isAuthorized,
    accessConfig,
    specialHolidayDates,
    rooms,
    bookings,
    roomBlocks,
    toasts,
    pushToast,
    signInWithGoogle,
    signOut,
    saveBooking,
    updateBookingStatus,
    recordBookingDeposit,
    markBookingPaidInFull,
    saveRoom,
    updateRoomHousekeeping,
    deleteRoom,
    saveRoomBlock,
    deleteRoomBlock,
    updateAllowedEmails,
    updateSpecialHolidays,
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
      if (activeView !== nextView) {
        pushNavHistory(nextView, timelineDisplayMode);
      }
      setSelectedView(nextView);
    },
    [activeView, pushNavHistory, timelineDisplayMode]
  );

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
      setMobileMenuOpen(false);
      if (nav) {
        setSelectedView(nav.view);
        setTimelineDisplayMode(nav.displayMode);
      } else {
        setSelectedView(defaultHomeViewRef.current);
        setTimelineDisplayMode('grid');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const todayActionCount = useMemo(() => {
    const today = getTodayISO();
    return bookings.filter(
      (b) =>
        b.status !== 'cancelled' &&
        ((b.checkInDate === today && b.status === 'confirmed') ||
          (b.checkOutDate === today && b.status === 'checked_in'))
    ).length;
  }, [bookings]);

  const dirtyRoomCount = useMemo(
    () =>
      rooms.filter((r) => r.isActive && r.housekeepingStatus === 'dirty').length,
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
        onCreateBooking={() => openNewBooking()}
        todayActionCount={todayActionCount}
        dirtyRoomCount={dirtyRoomCount}
        mode={mode}
        user={user}
        onSignOut={signOut}
        mobileMenuOpen={mobileMenuOpen}
        onMobileMenuOpenChange={setMobileMenuOpen}
      >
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
            onCreateRoomBlock={openNewRoomBlock}
            onInspectRoomBlock={openInspectRoomBlock}
            onToggleHousekeeping={updateRoomHousekeeping}
            onNotifyError={(msg) => pushToast(msg, 'error')}
          />
        )}

        {activeView === 'today' && (
          <TodayOperationsView
            rooms={rooms}
            bookings={bookings}
            selectedDate={todayDate}
            onChangeDate={setTodayDate}
            onCreateBooking={() => openNewBooking({ checkInDate: todayDate })}
            onInspectBooking={(b) => setInspectedBookingId(b.id)}
          />
        )}

        {activeView === 'bookings' && (
          <BookingsListView
            rooms={rooms}
            bookings={bookings}
            onCreateBooking={() => openNewBooking()}
            onInspectBooking={(b) => setInspectedBookingId(b.id)}
          />
        )}

        {activeView === 'housekeeping' && (
          <HousekeepingView
            rooms={rooms}
            bookings={bookings}
            roomBlocks={roomBlocks}
            onToggleHousekeeping={updateRoomHousekeeping}
          />
        )}

        {activeView === 'settings' && (
          <SettingsView
            mode={mode}
            currentUser={user}
            rooms={rooms}
            accessConfig={accessConfig}
            specialHolidayDates={specialHolidayDates}
            onSaveRoom={saveRoom}
            onDeleteRoom={deleteRoom}
            onUpdateAllowedEmails={updateAllowedEmails}
            onUpdateSpecialHolidays={updateSpecialHolidays}
            onResetDemoData={resetDemoData}
          />
        )}
      </AppShell>

      <BookingDetailDrawer
        booking={inspectedBooking}
        allBookings={bookings}
        rooms={rooms}
        onClose={() => setInspectedBookingId(null)}
        onEdit={openEditBooking}
        onStatusChange={updateBookingStatus}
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
