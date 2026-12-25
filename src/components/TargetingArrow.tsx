"use client";

import { useEffect, useRef } from "react";

export interface HoverTarget {
  key: string;
  legal: boolean;
}

function centerOf(key: string): { x: number; y: number } | null {
  const element = document.querySelector<HTMLElement>(`[data-vfx-key="${key}"]`);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** Animated quadratic bezier and reticle, drawn above the table but not input. */
export default function TargetingArrow({
  sourceKey,
  target,
}: {
  sourceKey: string | null;
  target: HoverTarget | null;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const reticleRef = useRef<SVGGElement | null>(null);
  const active = sourceKey !== null && target !== null;

  useEffect(() => {
    if (!active || !sourceKey || !target) {
      if (svgRef.current) svgRef.current.dataset.active = "false";
      return;
    }
    let raf = 0;
    const draw = () => {
      const svg = svgRef.current;
      const path = pathRef.current;
      const reticle = reticleRef.current;
      const source = centerOf(sourceKey);
      const destination = centerOf(target.key);
      if (!svg || !path || !reticle || !source || !destination) {
        if (svg) svg.dataset.active = "false";
        raf = requestAnimationFrame(draw);
        return;
      }
      const dx = destination.x - source.x;
      const dy = destination.y - source.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const bend = Math.min(90, distance * 0.18);
      const control = {
        x: (source.x + destination.x) / 2 - (dy / distance) * bend,
        y: (source.y + destination.y) / 2 + (dx / distance) * bend,
      };
      svg.setAttribute("viewBox", `0 0 ${window.innerWidth} ${window.innerHeight}`);
      svg.dataset.active = "true";
      svg.dataset.legal = String(target.legal);
      path.setAttribute("d", `M ${source.x} ${source.y} Q ${control.x} ${control.y} ${destination.x} ${destination.y}`);
      reticle.setAttribute("transform", `translate(${destination.x} ${destination.y})`);
      raf = requestAnimationFrame(draw);
    };
    // Draw the initial segment immediately; subsequent frames only track layout.
    // This keeps targeting responsive even when a browser throttles rAF.
    draw();
    return () => cancelAnimationFrame(raf);
  }, [active, sourceKey, target]);

  return (
    <svg
      ref={svgRef}
      className={`targeting-arrow ${target?.legal ? "is-legal" : "is-illegal"}`}
      data-testid="targeting-arrow"
      data-active="false"
      data-legal={target?.legal ? "true" : "false"}
      data-source-key={sourceKey ?? ""}
      data-target-key={target?.key ?? ""}
      aria-hidden="true"
    >
      <path ref={pathRef} className="targeting-arrow-line" pathLength={1} />
      <g ref={reticleRef} className="targeting-reticle">
        <circle r="19" />
        <circle r="8" />
        <path d="M-27 0H-12 M12 0H27 M0-27V-12 M0 12V27" />
        <path className="reticle-illegal-cross" d="M-7-7L7 7 M7-7L-7 7" />
      </g>
    </svg>
  );
}
