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
import type { AppView, Booking, BookingInput, RoomBlock } from './types/domain';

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

  const viewHistoryRef = useRef<AppView[]>([]);
  const lastBackExitAttemptRef = useRef<number>(0);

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

  const handleSelectView = useCallback(
    (nextView: AppView) => {
      setCalendarSheetOpen(false);
      setSelectedView((prevSelected) => {
        const current = prevSelected ?? defaultHomeView;
        if (current !== nextView) {
          const stack = viewHistoryRef.current;
          if (stack[stack.length - 1] !== current) {
            stack.push(current);
            if (stack.length > 15) stack.shift();
          }
        }
        return nextView;
      });
    },
    [defaultHomeView]
  );

  /* Live state ref for deterministic Android PWA hardware Back button handling */
  const backStateRef = useRef({
    blockModalOpen,
    formModalOpen,
    inspectedBookingId,
    mobileMenuOpen,
    calendarSheetOpen,
    activeView,
    defaultHomeView,
    timelineDisplayMode,
    pushToast,
  });

  useEffect(() => {
    backStateRef.current = {
      blockModalOpen,
      formModalOpen,
      inspectedBookingId,
      mobileMenuOpen,
      calendarSheetOpen,
      activeView,
      defaultHomeView,
      timelineDisplayMode,
      pushToast,
    };
  }, [
    blockModalOpen,
    formModalOpen,
    inspectedBookingId,
    mobileMenuOpen,
    calendarSheetOpen,
    activeView,
    defaultHomeView,
    timelineDisplayMode,
    pushToast,
  ]);

  /* Android PWA / Mobile Back Button Handler: closes overlays, steps back views, double-back to exit */
  useEffect(() => {
    if (typeof window === 'undefined' || !window.history?.pushState) {
      return undefined;
    }

    const guardState = { youeddPmsGuard: 'app' };
    if (!window.history.state?.youeddPmsGuard) {
      window.history.replaceState({ youeddPmsGuard: 'base' }, '');
      window.history.pushState(guardState, '');
    }

    const handlePopState = () => {
      const s = backStateRef.current;

      if (s.blockModalOpen) {
        setBlockModalOpen(false);
        window.history.pushState(guardState, '');
        return;
      }
      if (s.formModalOpen) {
        setFormModalOpen(false);
        window.history.pushState(guardState, '');
        return;
      }
      if (s.inspectedBookingId) {
        setInspectedBookingId(null);
        window.history.pushState(guardState, '');
        return;
      }
      if (s.mobileMenuOpen) {
        setMobileMenuOpen(false);
        window.history.pushState(guardState, '');
        return;
      }
      if (s.calendarSheetOpen) {
        setCalendarSheetOpen(false);
        window.history.pushState(guardState, '');
        return;
      }
      if (s.activeView === 'timeline' && s.timelineDisplayMode !== 'grid') {
        setTimelineDisplayMode('grid');
        window.history.pushState(guardState, '');
        return;
      }
      if (viewHistoryRef.current.length > 0) {
        const prev = viewHistoryRef.current.pop()!;
        setSelectedView(prev);
        window.history.pushState(guardState, '');
        return;
      }
      if (s.activeView !== s.defaultHomeView) {
        setSelectedView(s.defaultHomeView);
        window.history.pushState(guardState, '');
        return;
      }

      /* At root home screen with no open overlays: require double-back within 2.2s to exit PWA */
      const now = Date.now();
      if (now - lastBackExitAttemptRef.current < 2200) {
        window.history.back();
        return;
      }
      lastBackExitAttemptRef.current = now;
      s.pushToast('再按一次返回鍵離開 App', 'info');
      window.history.pushState(guardState, '');
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const s = backStateRef.current;
      if (s.blockModalOpen) {
        setBlockModalOpen(false);
      } else if (s.formModalOpen) {
        setFormModalOpen(false);
      } else if (s.inspectedBookingId) {
        setInspectedBookingId(null);
      } else if (s.mobileMenuOpen) {
        setMobileMenuOpen(false);
      } else if (s.calendarSheetOpen) {
        setCalendarSheetOpen(false);
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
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
            onDisplayModeChange={(nextMode) => {
              setCalendarSheetOpen(false);
              setTimelineDisplayMode(nextMode);
            }}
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
