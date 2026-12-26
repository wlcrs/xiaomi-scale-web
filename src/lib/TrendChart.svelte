<script lang="ts">
  import type { MeasurementRecord } from "./types.ts";
  let { records = [] }: { records?: MeasurementRecord[] } = $props();
  let range = $state<number | "all">(30);
  const choices: [number | "all", string][] = [[30, "30 d"], [90, "90 d"], [365, "1 year"], ["all", "All"]];
  const cutoff = $derived(range === "all" ? 0 : Date.now() - range * 86400000);
  const points = $derived(records.filter(record => Date.parse(record.receivedAt) >= cutoff).slice().sort((a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt)));
  const times = $derived(points.map(p => Date.parse(p.receivedAt)));
  const weights = $derived(points.map(p => p.weight));
  const fats = $derived(points.flatMap(p => typeof p.metrics?.bodyFat === "number" && Number.isFinite(p.metrics.bodyFat) ? [{ receivedAt: p.receivedAt, bodyFat: p.metrics.bodyFat }] : []));
  const first = $derived(times[0] ?? 0);
  const span = $derived((times.at(-1) ?? first) - first || 1);
  const minWeight = $derived(Math.min(...weights) - 0.5);
  const weightSpan = $derived(Math.max(...weights) - minWeight + 0.5 || 1);
  const minFat = $derived(fats.length ? Math.min(...fats.map(p => p.bodyFat)) - 0.5 : 0);
  const fatSpan = $derived(fats.length ? Math.max(...fats.map(p => p.bodyFat)) - minFat + 0.5 : 1);
  const x = (date: string, start: number, duration: number) => 5 + (Date.parse(date) - start) / duration * 990;
  const y = (value: number, min: number, duration: number) => 192 - (value - min) / duration * 184;
  const weightPath = $derived(points.map(p => `${x(p.receivedAt, first, span)},${y(p.weight, minWeight, weightSpan)}`).join(" "));
  const fatPath = $derived(fats.map(p => `${x(p.receivedAt, first, span)},${y(p.bodyFat, minFat, fatSpan)}`).join(" "));
</script>

<section class="panel chart-panel">
  <div class="section-heading"><h2 class="eyebrow">Weight</h2><div class="segments" aria-label="Chart range">
    {#each choices as choice}
      <button class={{ active: range === choice[0] }} aria-pressed={range === choice[0]} onclick={() => range = choice[0]}>{choice[1]}</button>
    {/each}
  </div></div>
  {#if points.length}
    <div class="chart-legend"><span>● Weight (kg)</span>{#if fats.length}<span class="fat-legend">┄ Body fat (%)</span>{/if}</div>
    <div class="chart-layout">
      <div class="chart-axis" aria-label="Weight axis, kilograms">{#each [0, 1, 2, 3] as i}<span>{(minWeight + weightSpan * (1 - i / 3)).toFixed(1)}</span>{/each}</div>
      <div class="chart-main">
        <svg class="chart" viewBox="0 0 1000 200" preserveAspectRatio="none" role="img" aria-label={`Weight trend for ${points.length} measurements`}>
          {#each [0, 1, 2, 3] as i}<line x1="0" x2="1000" y1={8 + i * 184 / 3} y2={8 + i * 184 / 3} stroke="#e9ece8" vector-effect="non-scaling-stroke"/>{/each}
          <polyline points={weightPath} fill="none" stroke="#288366" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
          {#each points as point}<path d={`M ${x(point.receivedAt, first, span)} ${y(point.weight, minWeight, weightSpan)} h 0.01`} stroke="#288366" stroke-width="6" stroke-linecap="round" vector-effect="non-scaling-stroke"/>{/each}
          {#if fats.length}<polyline points={fatPath} fill="none" stroke="#c9823c" stroke-dasharray="4 4" stroke-width="2" vector-effect="non-scaling-stroke"/>{/if}
        </svg>
        <div class="chart-dates"><span>{new Date(first).toLocaleDateString()}</span>{#if points.length > 1}<span>{new Date(times[times.length - 1]).toLocaleDateString()}</span>{/if}</div>
      </div>
      {#if fats.length}<div class="chart-axis fat-axis" aria-label="Body fat axis, percent">{#each [0, 1, 2, 3] as i}<span>{(minFat + fatSpan * (1 - i / 3)).toFixed(1)}</span>{/each}</div>{/if}
    </div>
  {:else}<p class="empty">Your trend will appear after a weigh-in.</p>{/if}
</section>
