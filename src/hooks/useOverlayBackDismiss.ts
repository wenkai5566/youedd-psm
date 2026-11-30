import { useEffect, useRef } from 'react';

interface CloseWatcherInstance extends EventTarget {
  requestClose(): void;
  close(): void;
  destroy(): void;
}

interface CloseWatcherConstructor {
  new (options?: { signal?: AbortSignal }): CloseWatcherInstance;
}

declare global {
  interface Window {
    CloseWatcher?: CloseWatcherConstructor;
  }
}

interface FallbackOverlayEntry {
  token: number;
  handleEscape: boolean;
  onClose: () => void;
}

let nextOverlayToken = 1;
const fallbackStack: FallbackOverlayEntry[] = [];
const consumedPopEvents = new WeakSet<PopStateEvent>();
let ignoreNextPopCount = 0;
let pendingReclaimToken: number | null = null;
let reclaimTimerId: number | null = null;
let listenersAttached = false;

function hasCloseWatcherSupport(): boolean {
  return typeof window !== 'undefined' && typeof window.CloseWatcher === 'function';
}

function getCurrentOverlayToken(): number | null {
  if (typeof window === 'undefined') return null;
  const state = window.history.state as { youeddOverlayToken?: unknown } | null;
  return typeof state?.youeddOverlayToken === 'number'
    ? state.youeddOverlayToken
    : null;
}

function clearPendingReclaim(): void {
  pendingReclaimToken = null;
  if (reclaimTimerId !== null && typeof window !== 'undefined') {
    window.clearTimeout(reclaimTimerId);
    reclaimTimerId = null;
  }
}

function scheduleHistoryReclaim(token: number): void {
  if (typeof window === 'undefined') return;
  clearPendingReclaim();
  pendingReclaimToken = token;
  reclaimTimerId = window.setTimeout(() => {
    reclaimTimerId = null;
    const tokenToReclaim = pendingReclaimToken;
    pendingReclaimToken = null;
    if (tokenToReclaim !== null && getCurrentOverlayToken() === tokenToReclaim) {
      ignoreNextPopCount += 1;
      window.history.back();
    }
  }, 0);
}

/**
 * Processes a `popstate` event for legacy-fallback overlays (browsers without CloseWatcher).
 * Returns true if the event was consumed by an overlay or a programmatic history cleanup,
 * so root view navigation does not also react to the same `popstate`.
 */
export function consumeOverlayPopState(event: PopStateEvent): boolean {
  if (consumedPopEvents.has(event)) {
    return true;
  }

  if (ignoreNextPopCount > 0) {
    ignoreNextPopCount -= 1;
    consumedPopEvents.add(event);
    return true;
  }

  if (fallbackStack.length === 0) {
    return false;
  }

  const currentToken = getCurrentOverlayToken();
  const top = fallbackStack[fallbackStack.length - 1];
  if (currentToken !== top.token) {
    fallbackStack.pop();
    consumedPopEvents.add(event);
    top.onClose();
    return true;
  }

  return false;
}

function handleGlobalFallbackPopState(event: PopStateEvent): void {
  consumeOverlayPopState(event);
}

function handleGlobalFallbackKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) {
    return;
  }
  const top = fallbackStack[fallbackStack.length - 1];
  if (!top || !top.handleEscape) {
    return;
  }
  event.preventDefault();
  top.onClose();
}

function syncGlobalFallbackListeners(): void {
  if (typeof window === 'undefined') return;
  if (fallbackStack.length > 0 && !listenersAttached) {
    window.addEventListener('popstate', handleGlobalFallbackPopState);
    window.addEventListener('keydown', handleGlobalFallbackKeyDown);
    listenersAttached = true;
  } else if (fallbackStack.length === 0 && listenersAttached) {
    window.removeEventListener('popstate', handleGlobalFallbackPopState);
    window.removeEventListener('keydown', handleGlobalFallbackKeyDown);
    listenersAttached = false;
  }
}

export interface UseOverlayBackDismissOptions {
  active: boolean;
  onClose: () => void;
  /**
   * Set true when the overlay is already a native `<dialog>` opened via `showModal()`,
   * which natively registers a browser CloseWatcher and Escape handler on supporting engines.
   */
  nativeDialog?: boolean;
  /** Set false when dismissal is temporarily blocked (e.g., submitting). */
  dismissible?: boolean;
}

/**
 * Handles platform close requests (Android hardware Back button, Android 14+ predictive Back gesture,
 * Desktop Escape, assistive-tech dismiss) for custom sheets/drawers and provides a user-activated
 * History API fallback for older Android browsers that lack CloseWatcher.
 */
export function useOverlayBackDismiss({
  active,
  onClose,
  nativeDialog = false,
  dismissible = true,
}: UseOverlayBackDismissOptions): void {
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);

  useEffect(() => {
    onCloseRef.current = onClose;
    dismissibleRef.current = dismissible;
  }, [onClose, dismissible]);

  useEffect(() => {
    if (!active || typeof window === 'undefined') {
      return undefined;
    }

    // Modern path: Chrome/Edge 126+, Firefox 149+, Samsung Internet 28+
    if (hasCloseWatcherSupport()) {
      // Native <dialog>.showModal() already creates its own internal CloseWatcher.
      if (nativeDialog) {
        return undefined;
      }

      const CloseWatcherCtor = window.CloseWatcher!;
      let watcher: CloseWatcherInstance | null = null;
      let closedByWatcher = false;

      try {
        watcher = new CloseWatcherCtor();
      } catch {
        watcher = null;
      }

      if (watcher) {
        const handleCancel = (event: Event) => {
          if (!dismissibleRef.current) {
            event.preventDefault();
          }
        };
        const handleClose = () => {
          closedByWatcher = true;
          if (dismissibleRef.current) {
            onCloseRef.current();
          }
        };

        watcher.addEventListener('cancel', handleCancel);
        watcher.addEventListener('close', handleClose);

        return () => {
          watcher?.removeEventListener('cancel', handleCancel);
          watcher?.removeEventListener('close', handleClose);
          if (!closedByWatcher) {
            watcher?.destroy();
          }
        };
      }
    }

    // Fallback path for browsers without CloseWatcher (older Chrome/WebView, Safari, Firefox < 149):
    // Push a user-activated history entry when the overlay opens (never on initial page load,
    // avoiding Chromium's History Manipulation Intervention skipping entry 0).
    const token = nextOverlayToken++;
    const entry: FallbackOverlayEntry = {
      token,
      handleEscape: !nativeDialog,
      onClose: () => {
        if (dismissibleRef.current) {
          onCloseRef.current();
        }
      },
    };

    fallbackStack.push(entry);
    syncGlobalFallbackListeners();

    if (window.history?.pushState) {
      const prevState =
        window.history.state && typeof window.history.state === 'object'
          ? (window.history.state as Record<string, unknown>)
          : {};

      // If another overlay just closed in the same tick (e.g. sheet -> detail drawer),
      // reuse its history slot via replaceState instead of racing history.back() + pushState().
      if (
        pendingReclaimToken !== null &&
        getCurrentOverlayToken() === pendingReclaimToken
      ) {
        clearPendingReclaim();
        window.history.replaceState(
          { ...prevState, youeddOverlayToken: token },
          ''
        );
      } else {
        window.history.pushState(
          { ...prevState, youeddOverlayToken: token },
          ''
        );
      }
    }

    return () => {
      const idx = fallbackStack.indexOf(entry);
      const wasStillInStack = idx !== -1;
      if (wasStillInStack) {
        fallbackStack.splice(idx, 1);
      }
      syncGlobalFallbackListeners();

      if (wasStillInStack && getCurrentOverlayToken() === token) {
        scheduleHistoryReclaim(token);
      }
    };
  }, [active, nativeDialog]);
}
