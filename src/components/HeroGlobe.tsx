import { useEffect, useRef } from "react";

// Ported from v1 portal/src/pages/index.astro — the rotating military reticle globe.
// Drag to spin Y-axis with inertia; auto-resumes after 1.2s.
export function HeroGlobe() {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const globe = ref.current;
    if (!globe) return;
    const rotor = globe.querySelector<SVGGElement>(".globe-rotor");
    const sweep = globe.querySelector<SVGGElement>(".globe-sweep");
    if (!rotor) return;

    let dragging = false;
    let lastX = 0;
    let spinAngle = 0;
    let velX = 0;
    let resumeTimer: number | null = null;
    let rafId: number | null = null;

    const applySpin = () => {
      rotor.style.animation = "none";
      if (sweep) sweep.style.animation = "none";
      rotor.style.transform = `rotate(${spinAngle}deg)`;
      if (sweep) sweep.style.transform = `rotate(${spinAngle}deg)`;
    };
    const resumeAuto = () => {
      rotor.style.animation = "";
      rotor.style.transform = "";
      if (sweep) {
        sweep.style.animation = "";
        sweep.style.transform = "";
      }
    };
    const start = (x: number) => {
      dragging = true;
      lastX = x;
      velX = 0;
      globe.classList.add("is-dragging");
      if (resumeTimer) {
        clearTimeout(resumeTimer);
        resumeTimer = null;
      }
      const cs = getComputedStyle(rotor).transform;
      if (cs && cs !== "none") {
        const m = cs.match(/matrix\(([^)]+)\)/);
        if (m) {
          const v = m[1].split(",").map(parseFloat);
          spinAngle = (Math.atan2(v[1], v[0]) * 180) / Math.PI;
        }
      }
      applySpin();
    };
    const move = (x: number) => {
      if (!dragging) return;
      const dx = x - lastX;
      lastX = x;
      spinAngle += dx * 0.6;
      velX = dx * 0.6;
      applySpin();
    };
    const inertiaTick = () => {
      if (Math.abs(velX) < 0.05) {
        rafId = null;
        resumeTimer = window.setTimeout(resumeAuto, 1200);
        return;
      }
      spinAngle += velX;
      velX *= 0.94;
      applySpin();
      rafId = requestAnimationFrame(inertiaTick);
    };
    const end = () => {
      if (!dragging) return;
      dragging = false;
      globe.classList.remove("is-dragging");
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(inertiaTick);
    };

    const md = (e: MouseEvent) => {
      e.preventDefault();
      start(e.clientX);
    };
    const mm = (e: MouseEvent) => move(e.clientX);
    const ts = (e: TouchEvent) => {
      if (e.touches[0]) start(e.touches[0].clientX);
    };
    const tm = (e: TouchEvent) => {
      if (e.touches[0]) move(e.touches[0].clientX);
    };
    globe.addEventListener("mousedown", md);
    window.addEventListener("mousemove", mm);
    window.addEventListener("mouseup", end);
    globe.addEventListener("touchstart", ts, { passive: true });
    window.addEventListener("touchmove", tm, { passive: true });
    window.addEventListener("touchend", end);

    return () => {
      globe.removeEventListener("mousedown", md);
      window.removeEventListener("mousemove", mm);
      window.removeEventListener("mouseup", end);
      globe.removeEventListener("touchstart", ts);
      window.removeEventListener("touchmove", tm);
      window.removeEventListener("touchend", end);
      if (rafId) cancelAnimationFrame(rafId);
      if (resumeTimer) clearTimeout(resumeTimer);
    };
  }, []);

  return (
    <div ref={ref} className="hero-globe" aria-hidden="true">
      <svg viewBox="0 0 400 400" xmlns="http://www.w3.org/2000/svg">
        <circle cx="200" cy="200" r="160" className="globe-bg" />
        <circle cx="200" cy="200" r="180" fill="none" stroke="rgb(17,69,126)" strokeWidth="0.5" opacity="0.25" />
        <g className="globe-tick">
          <line x1="200" y1="14" x2="200" y2="26" />
          <line x1="200" y1="374" x2="200" y2="386" />
          <line x1="14" y1="200" x2="26" y2="200" />
          <line x1="374" y1="200" x2="386" y2="200" />
          <line x1="59" y1="59" x2="68" y2="68" opacity="0.5" />
          <line x1="332" y1="59" x2="341" y2="68" opacity="0.5" />
          <line x1="59" y1="341" x2="68" y2="332" opacity="0.5" />
          <line x1="332" y1="341" x2="341" y2="332" opacity="0.5" />
        </g>
        <ellipse cx="200" cy="200" rx="160" ry="160" className="globe-circle globe-equator" />
        <ellipse cx="200" cy="200" rx="160" ry="40" className="globe-circle globe-lat" />
        <ellipse cx="200" cy="200" rx="160" ry="80" className="globe-circle globe-lat" />
        <ellipse cx="200" cy="200" rx="160" ry="120" className="globe-circle globe-lat" />
        <ellipse cx="200" cy="170" rx="148" ry="148" className="globe-circle globe-lat" style={{ opacity: 0.18 }} />
        <ellipse cx="200" cy="230" rx="148" ry="148" className="globe-circle globe-lat" style={{ opacity: 0.18 }} />
        <g className="globe-rotor">
          <ellipse cx="200" cy="200" rx="20" ry="160" className="globe-circle globe-merid" />
          <ellipse cx="200" cy="200" rx="60" ry="160" className="globe-circle globe-merid" />
          <ellipse cx="200" cy="200" rx="100" ry="160" className="globe-circle globe-merid" />
          <ellipse cx="200" cy="200" rx="140" ry="160" className="globe-circle globe-merid" />
          <ellipse cx="200" cy="200" rx="160" ry="160" className="globe-circle globe-merid-active" />
        </g>
        <g className="globe-sweep">
          <line x1="200" y1="200" x2="200" y2="40" stroke="rgb(17,69,126)" strokeWidth="1" opacity="0.5" />
          <line
            x1="200"
            y1="200"
            x2="200"
            y2="40"
            stroke="rgb(17,69,126)"
            strokeWidth="3"
            opacity="0.18"
            filter="blur(4px)"
          />
        </g>
        <g className="globe-crosshair">
          <line x1="170" y1="200" x2="190" y2="200" />
          <line x1="210" y1="200" x2="230" y2="200" />
          <line x1="200" y1="170" x2="200" y2="190" />
          <line x1="200" y1="210" x2="200" y2="230" />
        </g>
        <circle cx="200" cy="200" r="3" fill="rgb(17,69,126)" opacity="0.8" />
        <circle cx="200" cy="200" r="14" fill="none" stroke="rgb(17,69,126)" strokeWidth="0.6" opacity="0.4" />
      </svg>
    </div>
  );
}
