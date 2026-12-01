import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useOverlayBackDismiss } from '../hooks/useOverlayBackDismiss';

interface NativeModalDialogProps {
  labelledBy?: string;
  label?: string;
  maxWidth?: number;
  dismissible?: boolean;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Native `<dialog>` modal opened via `showModal()` per Modern Web Guidance
 * (`platform-controls-dismiss-dialog` & `dialog`).
 * Automatically handles top-layer rendering, focus containment, inert background,
 * Escape key, and Android back button/gesture close requests on supporting browsers,
 * with progressive fallbacks for light-dismiss (`closedby="any"`) and older Android history back.
 */
export function NativeModalDialog({
  labelledBy,
  label,
  maxWidth = 640,
  dismissible = true,
  className,
  onClose,
  children,
}: NativeModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);

  useEffect(() => {
    onCloseRef.current = onClose;
    dismissibleRef.current = dismissible;
  }, [onClose, dismissible]);

  // Fallback for older Android browsers without CloseWatcher/dialog back-gesture support
  useOverlayBackDismiss({
    active: true,
    nativeDialog: true,
    dismissible,
    onClose: () => {
      const dialog = dialogRef.current;
      if (dialog?.open) {
        dialog.close();
      } else {
        onCloseRef.current();
      }
    },
  });

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (!dialog.open) {
      try {
        dialog.showModal();
      } catch {
        // Fallback if already open or detached in test environments
      }
    }

    const handleCancel = (event: Event) => {
      if (!dismissibleRef.current) {
        event.preventDefault();
      }
    };

    const handleClose = () => {
      dialog.returnValue = '';
      onCloseRef.current();
    };

    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleClose);

    // Light-dismiss fallback when `closedby="any"` is unsupported (e.g. Safari)
    const supportsClosedBy =
      typeof HTMLDialogElement !== 'undefined' &&
      'closedBy' in HTMLDialogElement.prototype;

    let pressedOutside = false;
    const isOutsideDialog = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = dismissibleRef.current && isOutsideDialog(e);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && dismissibleRef.current && isOutsideDialog(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    if (!supportsClosedBy) {
      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointerup', handlePointerUp);
    }

    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleClose);
      if (!supportsClosedBy) {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
      }
      if (dialog.open) {
        dialog.close();
      }
    };
  }, []);

  const closedByProps = {
    closedby: dismissible ? 'any' : 'none',
  } as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      className={`native-modal-dialog ${className || ''}`.trim()}
      aria-labelledby={labelledBy}
      aria-label={!labelledBy ? label : undefined}
      style={{ maxWidth }}
      {...closedByProps}
    >
      {children}
    </dialog>
  );
}
