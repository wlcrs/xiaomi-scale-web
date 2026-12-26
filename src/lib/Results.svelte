<script lang="ts">
  import { onMount } from "svelte";
  import Check from "@lucide/svelte/icons/check";
  import UserPlus from "@lucide/svelte/icons/user-plus";
  import X from "@lucide/svelte/icons/x";
  import Avatar from "./Avatar.svelte";
  import BodyTypePopover from "./BodyTypePopover.svelte";
  import MetricGaugePopover from "./MetricGaugePopover.svelte";
  import { metrics, formatMetric, metricRange, recordMetric, type MetricKey } from "./metrics.ts";
  import type { MeasurementRecord, Profile } from "./types.ts";
  let {
    record,
    profiles,
    onClose,
    onAssign,
    onAdd,
    notice,
    onDismiss
  }: {
    record: MeasurementRecord;
    profiles: Profile[];
    onClose: () => void;
    onAssign: (id: string, personId: string) => boolean;
    onAdd: () => void;
    notice: string;
    onDismiss: () => void;
  } = $props();
  let expanded = $state(false);
  let dialog: HTMLDialogElement;
  onMount(() => dialog.showModal());
  const person = $derived(profiles.find(p => p.id === record.personId));
  const primary: MetricKey[] = ["bodyFat", "muscleMass", "water", "bmi", "bodyScore", "visceralFat"];
  const remaining = (Object.keys(metrics) as MetricKey[]).filter(key => !primary.includes(key));
</script>

<dialog bind:this={dialog} class="results" aria-label="Measurement details" oncancel={(event) => { event.preventDefault(); onClose(); }} onkeydown={(event) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }}>
  <div class="result-content">
    <button class="result-close" aria-label="Close results" onclick={onClose}><X size={20}/></button>
    {#if notice}<div class="notice" role="alert">{notice}<button class="icon-button" aria-label="Dismiss error" onclick={onDismiss}><X size={16}/></button></div>{/if}
    <div class="result-hero">
      <div class="result-avatar"><Avatar sex={person?.sex}/><span class="complete-mark" aria-label="Complete"><Check size={14} strokeWidth={3}/></span></div>
      <div class="result-weight"><strong>{record.weight.toFixed(1)}</strong><span>kg</span></div>
      {#if person}<span class="result-person">{person.name}</span>{/if}
    </div>
    {#if !person}
      <div class="assign-result">
        <label>Assign to <select value="" onchange={(event) => { if (!onAssign(record.id, event.currentTarget.value)) event.currentTarget.value = ""; }}><option value="" disabled>Choose a person</option>{#each profiles as profile}<option value={profile.id}>{profile.name}</option>{/each}</select></label>
        <button class="button icon-btn" onclick={onAdd}><UserPlus size={15}/> Add person</button>
      </div>
    {:else if record.calculationError}
      <p class="result-message">Could not calculate estimates: {record.calculationError}</p>
    {:else if record.ignoreImpedance}
      <p class="result-message">Impedance readings ignored.</p>
    {:else if record.missingImpedance}
      <p class="result-message">This method needs {person.mode === "s400" || person.mode === "xiaomi_home" ? "both impedance readings" : "an impedance reading"} for all estimates.</p>
    {/if}
    <div class="results-grid">
      {#each primary as key, i}
        {const range = $derived(metricRange(key, recordMetric(record, key), person?.sex ?? "male", record.metrics?.bodyScorePenalties))}
        <div class={["result-card", { "has-gauge": range !== null }]} style={`--i:${i}`}>
          <strong>{formatMetric(recordMetric(record, key), key)}</strong>
          <span>{metrics[key][0]}</span>
          {#if range}<MetricGaugePopover {range} title={metrics[key][0]}/>{/if}
        </div>
      {/each}
    </div>
    <details bind:open={expanded} class="more-results">
      <summary>See all measurements</summary>
      <div class="results-grid">
        {#each remaining as key, i}
          {const range = $derived(metricRange(key, recordMetric(record, key), person?.sex ?? "male", record.metrics?.bodyScorePenalties))}
          {const showBodyType = $derived(key === "bodyType" && !!record.metrics?.bodyType)}
          <div class={["result-card", { "has-gauge": range !== null || showBodyType }]} style={`--i:${i}`}>
            <strong>{formatMetric(recordMetric(record, key), key)}</strong>
            <span>{metrics[key][0]}</span>
            {#if showBodyType && record.metrics?.bodyType}
              <BodyTypePopover bodyType={record.metrics.bodyType} bmi={record.metrics.bmi} bodyFat={record.metrics.bodyFat} />
            {:else if range}
              <MetricGaugePopover {range} title={metrics[key][0]}/>
            {/if}
          </div>
        {/each}
      </div>
    </details>
  </div>
</dialog>
