<script lang="ts">
  let { bodyType, bmi = undefined, bodyFat = undefined }: {
    bodyType: string;
    bmi?: number;
    bodyFat?: number;
  } = $props();

  type CellId =
    | "athletic"
    | "overweight-top"
    | "obese"
    | "muscular"
    | "fit"
    | "overweight-mid"
    | "slim-muscular"
    | "slim"
    | "invisibly-obese"
    | "underweight"
    | "lean";

  function resolveActiveCell(): CellId | null {
    const t = bodyType.toLowerCase();
    if (t === "obese") return "obese";
    if (t === "overweight") return bmi !== undefined && bmi >= 24 ? "overweight-top" : "overweight-mid";
    if (t === "thick set" || t === "athletic") return "athletic";
    if (t === "balanced muscular" || t === "muscular") return "muscular";
    if (t === "balanced" || t === "fit") return "fit";
    if (t === "skinny muscular" || t === "slim & muscular") return "slim-muscular";
    if (t === "balanced skinny" || t === "slim") return "slim";
    if (t === "lack of exercise" || t === "invisibly obese") return "invisibly-obese";
    if (t === "skinny" || t === "underweight") return "underweight";
    if (t === "lean") return "lean";
    return null;
  }

  const active = $derived(resolveActiveCell());
</script>

<div class="gauge-popover body-type-popover" role="tooltip">
  <div class="gauge-header">
    <span class="gauge-title">Body type</span>
    <span class="gauge-badge">{bodyType}</span>
  </div>
  <div class="bt-chart">
    <div class="bt-y-axis">
      <span class="bt-tick bt-tick-high">24.0</span>
      <span class="bt-tick bt-tick-low">18.5</span>
      <span class="bt-axis-name">BMI</span>
    </div>
    <div class="bt-grid-wrap">
      <svg class="bt-axes-svg" viewBox="0 0 180 144" preserveAspectRatio="none" aria-hidden="true">
        <polyline points="4,8 1,2 1,142 178,142 172,138" fill="none" stroke="#8592a6" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <div class="bt-grid">
        <div class={["bt-cell bt-athletic", { active: active === "athletic" }]}>Athletic</div>
        <div class={["bt-cell bt-overweight-top", { active: active === "overweight-top" }]}>Overweight</div>
        <div class={["bt-cell bt-obese", { active: active === "obese" }]}>Obese</div>
        <div class={["bt-cell bt-muscular", { active: active === "muscular" }]}>Muscular</div>
        <div class={["bt-cell bt-fit", { active: active === "fit" }]}>Fit</div>
        <div class={["bt-cell bt-overweight-mid", { active: active === "overweight-mid" }]}>Overweight</div>
        <div class={["bt-cell bt-slim-muscular", { active: active === "slim-muscular" }]}>Slim &amp; muscular</div>
        <div class={["bt-cell bt-slim", { active: active === "slim" }]}>Slim</div>
        <div class={["bt-cell bt-invisibly-obese", { active: active === "invisibly-obese" }]}>Invisibly obese</div>
        <div class={["bt-cell bt-underweight", { active: active === "underweight" }]}>Underweight</div>
        <div class={["bt-cell bt-lean", { active: active === "lean" }]}>Lean</div>
      </div>
    </div>
    <div class="bt-x-axis">
      <span class="bt-axis-name">Body fat %</span>
      <span class="bt-x-tick1">10%</span>
      <span class="bt-x-tick2">20%</span>
    </div>
  </div>
  {#if bmi !== undefined && bodyFat !== undefined}
    <p class="gauge-desc">BMI {bmi.toFixed(1)} · Body fat {bodyFat.toFixed(1)}%</p>
  {/if}
</div>
