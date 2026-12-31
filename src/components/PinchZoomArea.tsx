import { RotateCcw } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

interface PinchZoomAreaProps {
  children: ReactNode;
  className?: string;
  maxScale?: number;
  resetButtonClassName?: string;
}

interface ViewState {
  scale: number;
  x: number;
  y: number;
}

const DEFAULT_VIEW: ViewState = { scale: 1, x: 0, y: 0 };

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function getTouchDistance(t1: Touch, t2: Touch): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

function getTouchMidpoint(t1: Touch, t2: Touch): { x: number; y: number } {
  return {
    x: (t1.clientX + t2.clientX) / 2,
    y: (t1.clientY + t2.clientY) / 2,
  };
}

export function PinchZoomArea({
  children,
  className = '',
  maxScale = 4,
  resetButtonClassName = '',
}: PinchZoomAreaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<ViewState>(DEFAULT_VIEW);
  const [animating, setAnimating] = useState(false);

  const viewRef = useRef<ViewState>(DEFAULT_VIEW);
  viewRef.current = view;

  const gestureRef = useRef<{
    mode: 'none' | 'pinch' | 'pan';
    startDist: number;
    startScale: number;
    startMidX: number;
    startMidY: number;
    startX: number;
    startY: number;
    lastTapTs: number;
    lastTapX: number;
    lastTapY: number;
  }>({
    mode: 'none',
    startDist: 0,
    startScale: 1,
    startMidX: 0,
    startMidY: 0,
    startX: 0,
    startY: 0,
    lastTapTs: 0,
    lastTapX: 0,
    lastTapY: 0,
  });

  const clampPan = (scale: number, x: number, y: number): ViewState => {
    if (scale <= 1.01) return DEFAULT_VIEW;
    const el = containerRef.current;
    if (!el) return { scale, x, y };
    const rect = el.getBoundingClientRect();
    const maxPanX = (rect.width * (scale - 1)) / 2;
    const maxPanY = (rect.height * (scale - 1)) / 2;
    return {
      scale,
      x: clamp(x, -maxPanX, maxPanX),
      y: clamp(y, -maxPanY, maxPanY),
    };
  };

  const resetZoom = () => {
    setAnimating(true);
    setView(DEFAULT_VIEW);
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        setAnimating(false);
        const mid = getTouchMidpoint(e.touches[0], e.touches[1]);
        gestureRef.current.mode = 'pinch';
        gestureRef.current.startDist = getTouchDistance(e.touches[0], e.touches[1]) || 1;
        gestureRef.current.startScale = viewRef.current.scale;
        gestureRef.current.startMidX = mid.x;
        gestureRef.current.startMidY = mid.y;
        gestureRef.current.startX = viewRef.current.x;
        gestureRef.current.startY = viewRef.current.y;
      } else if (e.touches.length === 1) {
        const touch = e.touches[0];
        const now = Date.now();
        const distFromLastTap = Math.hypot(
          touch.clientX - gestureRef.current.lastTapX,
          touch.clientY - gestureRef.current.lastTapY,
        );

        // Double-tap toggles zoom (1x <-> 2.2x) centered on tap location
        if (now - gestureRef.current.lastTapTs < 290 && distFromLastTap < 28) {
          e.preventDefault();
          gestureRef.current.lastTapTs = 0;
          setAnimating(true);
          if (viewRef.current.scale > 1.1) {
            setView(DEFAULT_VIEW);
          } else {
            const rect = el.getBoundingClientRect();
            const targetScale = Math.min(2.2, maxScale);
            const relX = touch.clientX - (rect.left + rect.width / 2);
            const relY = touch.clientY - (rect.top + rect.height / 2);
            setView(
              clampPan(
                targetScale,
                -relX * (targetScale - 1),
                -relY * (targetScale - 1),
              ),
            );
          }
          return;
        }

        gestureRef.current.lastTapTs = now;
        gestureRef.current.lastTapX = touch.clientX;
        gestureRef.current.lastTapY = touch.clientY;

        if (viewRef.current.scale > 1.02) {
          setAnimating(false);
          gestureRef.current.mode = 'pan';
          gestureRef.current.startMidX = touch.clientX;
          gestureRef.current.startMidY = touch.clientY;
          gestureRef.current.startX = viewRef.current.x;
          gestureRef.current.startY = viewRef.current.y;
        } else {
          gestureRef.current.mode = 'none';
        }
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      const g = gestureRef.current;
      if (e.touches.length === 2 && g.mode === 'pinch') {
        e.preventDefault();
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        const mid = getTouchMidpoint(e.touches[0], e.touches[1]);
        const nextScale = clamp(g.startScale * (dist / (g.startDist || 1)), 1, maxScale);
        const dx = mid.x - g.startMidX;
        const dy = mid.y - g.startMidY;
        const scaleRatio = nextScale / (g.startScale || 1);
        setView(clampPan(nextScale, g.startX * scaleRatio + dx, g.startY * scaleRatio + dy));
      } else if (e.touches.length === 1 && g.mode === 'pan' && viewRef.current.scale > 1.02) {
        e.preventDefault();
        const touch = e.touches[0];
        const dx = touch.clientX - g.startMidX;
        const dy = touch.clientY - g.startMidY;
        setView(clampPan(viewRef.current.scale, g.startX + dx, g.startY + dy));
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) {
        gestureRef.current.mode = 'none';
        if (viewRef.current.scale < 1.05) {
          setAnimating(true);
          setView(DEFAULT_VIEW);
        }
      } else if (e.touches.length === 1 && viewRef.current.scale > 1.02) {
        gestureRef.current.mode = 'pan';
        gestureRef.current.startMidX = e.touches[0].clientX;
        gestureRef.current.startMidY = e.touches[0].clientY;
        gestureRef.current.startX = viewRef.current.x;
        gestureRef.current.startY = viewRef.current.y;
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setAnimating(false);
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextScale = clamp(viewRef.current.scale * factor, 1, maxScale);
      const ratio = nextScale / (viewRef.current.scale || 1);
      setView(clampPan(nextScale, viewRef.current.x * ratio, viewRef.current.y * ratio));
    };

    el.addEventListener('touchstart', handleTouchStart, { passive: false });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    el.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    el.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchEnd);
      el.removeEventListener('wheel', handleWheel);
    };
  }, [maxScale]);

  const isZoomed = view.scale > 1.03;

  return (
    <div
      ref={containerRef}
      className={`allow-zoom relative ${isZoomed ? 'overflow-hidden touch-none' : 'touch-pan-y'} ${className}`}
    >
      <div
        ref={contentRef}
        className={`origin-center will-change-transform ${
          animating ? 'transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]' : ''
        }`}
        style={{
          transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
        }}
      >
        {children}
      </div>

      {isZoomed && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            resetZoom();
          }}
          aria-label="Reset zoom"
          className={`no-print absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#14151a]/82 text-white border border-white/20 shadow-lg cursor-pointer active:scale-95 transition-transform duration-100 ${resetButtonClassName}`}
        >
          <RotateCcw className="w-3 h-3" />
          {view.scale.toFixed(1)}×
        </button>
      )}
    </div>
  );
}
