import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { buildSketchyRectPaths } from '../lib/sketchy';

export type SketchyTone = 'stale' | 'unverified' | 'blocked';

interface SketchyFrameProps {
  seedKey: string;
  enabled: boolean;
  tone?: SketchyTone;
  className?: string;
  children: ReactNode;
}

/**
 * Renders deterministic double-pass SVG graphite strokes over uncertain/stale
 * or unendorsed surfaces (Wood et al., InfoVis 2012).
 */
export function SketchyFrame({
  seedKey,
  enabled,
  tone = 'stale',
  className = '',
  children,
}: SketchyFrameProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 280,
    height: 100,
  });

  useEffect(() => {
    if (!enabled) return;
    const node = hostRef.current;
    if (!node) return;

    const measure = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled]);

  const [pass1, pass2] = useMemo(
    () =>
      enabled
        ? buildSketchyRectPaths(size.width, size.height, seedKey)
        : ['', ''],
    [enabled, size.width, size.height, seedKey],
  );

  if (!enabled) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div
      ref={hostRef}
      className={`sg-sketchy-host sg-sketchy-tone-${tone} ${className}`.trim()}
      data-sketchy-seed={seedKey}
    >
      {children}
      <svg
        className="sg-sketchy-overlay"
        viewBox={`0 0 ${size.width} ${size.height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          className="sg-sketchy-pass-1"
          d={pass1}
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
        <path
          className="sg-sketchy-pass-2"
          d={pass2}
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}
