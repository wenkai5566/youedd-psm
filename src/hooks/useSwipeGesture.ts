import { useCallback, useRef, useState, type CSSProperties, type TouchEventHandler } from 'react';

export type SwipeSlideDirection = 'next' | 'prev' | null;

interface SwipeGestureOptions {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  thresholdPx?: number;
  maxDragPreviewPx?: number;
  disabled?: boolean;
}

interface SwipeTouchHandlers {
  onTouchStart: TouchEventHandler<HTMLElement>;
  onTouchMove: TouchEventHandler<HTMLElement>;
  onTouchEnd: TouchEventHandler<HTMLElement>;
  onTouchCancel: TouchEventHandler<HTMLElement>;
}

/**
 * Native-feeling horizontal touch swipe hook with subtle finger-follow preview
 * and directional slide-in transition state (Material 3 Shared Axis X / Apple HIG).
 * Ignores vertical scrolls, multi-touch, and interactive inputs / horizontal scrollers.
 */
export function useSwipeGesture({
  onSwipeLeft,
  onSwipeRight,
  thresholdPx = 52,
  maxDragPreviewPx = 44,
  disabled = false,
}: SwipeGestureOptions): {
  swipeHandlers: SwipeTouchHandlers;
  dragOffsetX: number;
  isDragging: boolean;
  slideDir: SwipeSlideDirection;
  slideTick: number;
  slideClassName: string;
  dragStyle: CSSProperties | undefined;
  triggerSlide: (dir: 'next' | 'prev') => void;
} {
  const startRef = useRef<{
    x: number;
    y: number;
    time: number;
    lockedAxis: 'horizontal' | 'vertical' | null;
  } | null>(null);

  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [slideState, setSlideState] = useState<{
    dir: SwipeSlideDirection;
    tick: number;
  }>({ dir: null, tick: 0 });

  const triggerSlide = useCallback((dir: 'next' | 'prev') => {
    setSlideState((prev) => ({ dir, tick: prev.tick + 1 }));
  }, []);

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
      lockedAxis: null,
    };
  };

  const onTouchMove: TouchEventHandler<HTMLElement> = (event) => {
    const start = startRef.current;
    if (disabled || !start || event.touches.length !== 1) {
      return;
    }
    const touch = event.touches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (!start.lockedAxis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
        return;
      }
      if (Math.abs(dx) > Math.abs(dy) * 1.25) {
        start.lockedAxis = 'horizontal';
        setIsDragging(true);
      } else {
        start.lockedAxis = 'vertical';
        return;
      }
    }

    if (start.lockedAxis === 'horizontal') {
      const damped = Math.max(
        -maxDragPreviewPx,
        Math.min(maxDragPreviewPx, dx * 0.34)
      );
      setDragOffsetX(damped);
    }
  };

  const resetDrag = () => {
    startRef.current = null;
    setIsDragging(false);
    setDragOffsetX(0);
  };

  const onTouchEnd: TouchEventHandler<HTMLElement> = (event) => {
    const start = startRef.current;
    resetDrag();
    if (disabled || !start || event.changedTouches.length === 0) {
      return;
    }
    if (start.lockedAxis === 'vertical') {
      return;
    }
    const elapsed = Date.now() - start.time;
    if (elapsed > 750) {
      return;
    }
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    const effectiveThreshold = elapsed < 240 ? Math.min(thresholdPx, 40) : thresholdPx;
    if (Math.abs(dx) < effectiveThreshold) {
      return;
    }
    if (Math.abs(dx) < Math.abs(dy) * 1.35) {
      return;
    }
    if (dx < 0) {
      triggerSlide('next');
      onSwipeLeft?.();
    } else {
      triggerSlide('prev');
      onSwipeRight?.();
    }
  };

  const onTouchCancel: TouchEventHandler<HTMLElement> = () => {
    resetDrag();
  };

  const slideClassName =
    slideState.dir === 'next'
      ? 'swipe-anim-next'
      : slideState.dir === 'prev'
        ? 'swipe-anim-prev'
        : '';

  const dragStyle: CSSProperties | undefined =
    isDragging && dragOffsetX !== 0
      ? {
          transform: `translate3d(${dragOffsetX.toFixed(1)}px, 0, 0)`,
          transition: 'none',
        }
      : undefined;

  return {
    swipeHandlers: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel },
    dragOffsetX,
    isDragging,
    slideDir: slideState.dir,
    slideTick: slideState.tick,
    slideClassName,
    dragStyle,
    triggerSlide,
  };
}
