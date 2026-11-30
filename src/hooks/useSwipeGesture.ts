import { useRef, type TouchEventHandler } from 'react';

interface SwipeGestureOptions {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  thresholdPx?: number;
  disabled?: boolean;
}

/**
 * Lightweight horizontal touch swipe detector that never interferes with vertical scrolling
 * or interactive form inputs / horizontally scrollable tables.
 */
export function useSwipeGesture({
  onSwipeLeft,
  onSwipeRight,
  thresholdPx = 56,
  disabled = false,
}: SwipeGestureOptions): {
  onTouchStart: TouchEventHandler<HTMLElement>;
  onTouchEnd: TouchEventHandler<HTMLElement>;
  onTouchCancel: TouchEventHandler<HTMLElement>;
} {
  const startRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const onTouchStart: TouchEventHandler<HTMLElement> = (event) => {
    if (disabled || event.touches.length !== 1) {
      startRef.current = null;
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      target.closest('input, textarea, select, [data-no-swipe="true"]')
    ) {
      startRef.current = null;
      return;
    }
    const touch = event.touches[0];
    startRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      time: Date.now(),
    };
  };

  const onTouchEnd: TouchEventHandler<HTMLElement> = (event) => {
    const start = startRef.current;
    startRef.current = null;
    if (disabled || !start || event.changedTouches.length === 0) {
      return;
    }
    const elapsed = Date.now() - start.time;
    if (elapsed > 750) {
      return;
    }
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (Math.abs(dx) < thresholdPx) {
      return;
    }
    if (Math.abs(dx) < Math.abs(dy) * 1.45) {
      return;
    }
    if (dx < 0) {
      onSwipeLeft?.();
    } else {
      onSwipeRight?.();
    }
  };

  const onTouchCancel: TouchEventHandler<HTMLElement> = () => {
    startRef.current = null;
  };

  return { onTouchStart, onTouchEnd, onTouchCancel };
}
