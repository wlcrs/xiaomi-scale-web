<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";

  let { state: rippleState = "idle", weightKg = null, color = "currentColor" }: {
    state?: "idle" | "measuring" | "stable";
    weightKg?: number | null;
    color?: string;
  } = $props();

  interface Ring {
    p: number;
    angle: number;
    driftDist: number;
    startWidth: number;
    endWidth: number;
    opacity: number;
    cx: number;
    cy: number;
    r: number;
    strokeWidth: number;
  }

  interface HaloRing {
    baseR: number;
    amp: number;
    speed: number;
    phase: number;
    baseWidth: number;
    baseOpacity: number;
    filter: string | undefined;
    r: number;
    strokeWidth: number;
    opacity: number;
  }

  const MAX_RINGS = 4;
  const rand = (min: number, max: number) => min + Math.random() * (max - min);

  function resetRing(p = 0): Ring {
    return {
      p,
      angle: rand(0, Math.PI * 2),
      driftDist: rand(18, 46),
      startWidth: rand(3, 5),
      endWidth: rand(70, 110),
      opacity: rand(0.46, 0.72),
      cx: 250,
      cy: 250,
      r: 95,
      strokeWidth: 3.5
    };
  }

  let rings = $state<Ring[]>(Array.from({ length: MAX_RINGS }, (_, i) => resetRing(i / MAX_RINGS)));

  let halos = $state<HaloRing[]>([
    { baseR: 108, amp: 4, speed: 1.1, phase: 0, baseWidth: 4.5, baseOpacity: 0.55, filter: "url(#glow-soft)", r: 108, strokeWidth: 4.5, opacity: 0.55 },
    { baseR: 120, amp: 6, speed: 0.85, phase: 1.4, baseWidth: 2.5, baseOpacity: 0.38, filter: "url(#glow-soft)", r: 120, strokeWidth: 2.5, opacity: 0.38 },
    { baseR: 134, amp: 8, speed: 0.65, phase: 2.8, baseWidth: 1.5, baseOpacity: 0.24, filter: undefined, r: 134, strokeWidth: 1.5, opacity: 0.24 }
  ]);

  let lockPulse = $state({ active: false, t: 0, r: 98, opacity: 0 });
  let prevState = untrack(() => rippleState);
  let lastWeight = untrack(() => weightKg);
  let activityBoost = 0;
  let rafId = 0;
  let lastTs = 0;
  let elapsed = 0;

  $effect(() => {
    if (rippleState !== prevState) {
      if (prevState === "measuring" && rippleState === "stable") {
        lockPulse = { active: true, t: 0, r: 98, opacity: 0.75 };
      }
      prevState = rippleState;
    }
  });

  $effect(() => {
    if (weightKg !== null && lastWeight !== null && Math.abs(weightKg - lastWeight) > 0.03) {
      activityBoost = Math.min(0.3, activityBoost + 0.12);
      lastWeight = weightKg;
    } else if (weightKg !== null) {
      lastWeight = weightKg;
    }
  });

  function step(ts: number) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    elapsed += dt;
    activityBoost = Math.max(0, activityBoost - dt * 0.5);

    const weightFactor = weightKg !== null ? Math.min(1.5, Math.max(0, weightKg / 100)) : 0.4;
    const speed = 0.11 * (1 + weightFactor * 0.55 + activityBoost);

    if (rippleState === "measuring") {
      rings = rings.map(ring => {
        let p = ring.p + dt * speed;
        let next = ring;
        if (p >= 1) {
          next = resetRing(p % 1);
          p = next.p;
        }
        const driftEase = 1 - Math.pow(1 - p, 2);
        const expandEase = Math.pow(p, 1.35);
        const widthEase = Math.pow(p, 1.5);
        return {
          ...next,
          p,
          cx: 250 + Math.cos(next.angle) * next.driftDist * driftEase,
          cy: 250 + Math.sin(next.angle) * next.driftDist * driftEase,
          r: 95 + expandEase * 950,
          strokeWidth: next.startWidth + (next.endWidth - next.startWidth) * widthEase
        };
      });
    }

    if (rippleState === "stable") {
      halos = halos.map(h => {
        const s = Math.sin(elapsed * h.speed + h.phase);
        return {
          ...h,
          r: h.baseR + s * h.amp,
          strokeWidth: Math.max(0.5, h.baseWidth + s * 0.8),
          opacity: Math.max(0.05, Math.min(1, h.baseOpacity + s * 0.08))
        };
      });
    }

    if (lockPulse.active) {
      const t = Math.min(1, lockPulse.t + dt / 0.75);
      const ease = 1 - Math.pow(1 - t, 3);
      lockPulse = {
        active: t < 1,
        t,
        r: 98 + (156 - 98) * ease,
        opacity: 0.75 * (1 - t)
      };
    }

    rafId = requestAnimationFrame(step);
  }

  onMount(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    rafId = requestAnimationFrame(step);
  });

  onDestroy(() => {
    if (rafId) cancelAnimationFrame(rafId);
  });
</script>

<svg class="scale-ripple-svg" viewBox="0 0 500 500" aria-hidden="true" style:color>
  <defs>
    <filter id="glow-soft" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="4" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
    <filter id="glow-strong" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="8" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  </defs>

  <g id="rings-layer" style:opacity={rippleState === "measuring" ? 1 : 0}>
    {#each rings as ring}
      <circle
        cx={ring.cx}
        cy={ring.cy}
        r={ring.r}
        fill="none"
        stroke="currentColor"
        stroke-width={ring.strokeWidth}
        stroke-opacity={ring.opacity}
      />
    {/each}
  </g>

  <g id="stable-halo-layer" style:opacity={rippleState === "stable" ? 1 : 0}>
    {#each halos as h}
      <circle
        cx="250"
        cy="250"
        r={h.r}
        fill="none"
        stroke="currentColor"
        stroke-width={h.strokeWidth}
        stroke-opacity={h.opacity}
        filter={h.filter}
      />
    {/each}
    {#if lockPulse.active}
      <circle
        cx="250"
        cy="250"
        r={lockPulse.r}
        fill="none"
        stroke="currentColor"
        stroke-width="5"
        stroke-opacity={lockPulse.opacity}
        filter="url(#glow-strong)"
      />
    {/if}
  </g>
</svg>
