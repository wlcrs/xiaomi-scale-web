<script lang="ts">
  import type { MetricRange } from "./metrics.ts";
  let { range, title }: { range: MetricRange; title: string } = $props();

  const cx = 90, cy = 86, r = 64;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const angleFor = (v: number) => Math.PI * (1 - clamp((v - range.min) / (range.max - range.min), 0, 1));
  const pt = (a: number, rad = r) => ({ x: cx + rad * Math.cos(a), y: cy - rad * Math.sin(a) });

  function arcPath(from: number, to: number) {
    const a1 = angleFor(from), a2 = angleFor(to);
    const p1 = pt(a1), p2 = pt(a2);
    return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  const needleAngle = $derived(angleFor(range.value));
  const needleTip = $derived(pt(needleAngle, r - 6));
  const marker = $derived(pt(needleAngle, r));
</script>

<div class="gauge-popover" role="tooltip">
  <div class="gauge-header">
    <span class="gauge-title">{title}</span>
    <span class="gauge-badge">{range.currentLabel}</span>
  </div>
  <svg class="gauge-svg" viewBox="0 0 180 100" aria-hidden="true">
    {#each range.segments as seg}
      <path d={arcPath(seg.from, seg.to)} fill="none" stroke={seg.color} stroke-width="11" stroke-linecap="butt" opacity="0.88" />
    {/each}
    <line x1={cx} y1={cy} x2={needleTip.x} y2={needleTip.y} stroke="#262a2b" stroke-width="2.5" stroke-linecap="round" />
    <circle cx={cx} cy={cy} r="4.5" fill="#262a2b" />
    <circle cx={marker.x} cy={marker.y} r="5.5" fill="#ffffff" stroke="#262a2b" stroke-width="2.5" />
    <text x="16" y="98" class="gauge-bound">{range.min}</text>
    <text x="164" y="98" text-anchor="end" class="gauge-bound">{range.max}</text>
  </svg>
  <div class="gauge-legend">
    {#each range.segments as seg}
      <span class="gauge-legend-item"><i style={`background:${seg.color}`}></i>{seg.label}</span>
    {/each}
  </div>
  {#if range.description}
    <p class="gauge-desc">{range.description}</p>
  {/if}
  {#if range.details?.length}
    <ul class="gauge-details">
      {#each range.details as item}
        <li><span>{item.label}</span><strong>{item.value}</strong></li>
      {/each}
    </ul>
  {/if}
</div>
