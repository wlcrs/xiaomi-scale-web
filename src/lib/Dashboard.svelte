<script lang="ts">
  import Baby from "@lucide/svelte/icons/baby";
  import Battery from "@lucide/svelte/icons/battery";
  import Bluetooth from "@lucide/svelte/icons/bluetooth";
  import Download from "@lucide/svelte/icons/download";
  import Ellipsis from "@lucide/svelte/icons/ellipsis";
  import HeartPulse from "@lucide/svelte/icons/heart-pulse";
  import Maximize2 from "@lucide/svelte/icons/maximize-2";
  import Minimize2 from "@lucide/svelte/icons/minimize-2";
  import Pencil from "@lucide/svelte/icons/pencil";
  import Scale from "@lucide/svelte/icons/scale";
  import Timer from "@lucide/svelte/icons/timer";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import User from "@lucide/svelte/icons/user";
  import UserPlus from "@lucide/svelte/icons/user-plus";
  import Avatar from "./Avatar.svelte";
  import BodyTypePopover from "./BodyTypePopover.svelte";
  import MetricGaugePopover from "./MetricGaugePopover.svelte";
  import TrendChart from "./TrendChart.svelte";
  import { metrics, formatMetric, metricDelta, metricRange, recordMetric, type MetricKey } from "./metrics.ts";
  import type { AppData, Connection, MeasurementRecord, Profile, Reading, ScaleStatus, ScaleUnit, WorkMode } from "./types.ts";
  let {
    data,
    connection,
    reading,
    scaleStatus = null,
    isS400 = false,
    scaleBusy = false,
    onConnect,
    onSelect,
    onSetUnit = () => {},
    onSetHeartRate = () => {},
    onSetWorkMode = () => {},
    onAdd,
    onEdit,
    onAssign,
    onEditRecord,
    onDeleteRecord,
    onOpenRecord,
    onExportCsv = () => {}
  }: {
    data: AppData;
    connection: Connection;
    reading: Reading | null;
    scaleStatus?: ScaleStatus | null;
    isS400?: boolean;
    scaleBusy?: boolean;
    onConnect: () => void;
    onSelect: (id: string) => void;
    onSetUnit?: (unit: ScaleUnit) => void;
    onSetHeartRate?: (enabled: boolean) => void;
    onSetWorkMode?: (mode: WorkMode) => void;
    onAdd: () => void;
    onEdit: (person: Profile) => void;
    onAssign: (id: string, personId: string) => boolean;
    onEditRecord: (id: string, weight: number, ignoreImpedance: boolean) => boolean;
    onDeleteRecord: (record: MeasurementRecord) => void;
    onOpenRecord: (record: MeasurementRecord) => void;
    onExportCsv?: (personId: string | null) => void;
  } = $props();
  let showUnassigned = $state(false);
  let showAllMetrics = $state(false);
  let actionId = $state<string | null>(null);
  let editingId = $state<string | null>(null);
  let editWeight = $state("");
  let ignoreImpedance = $state(false);
  let limit = $state(15);
  const person = $derived(data.profiles.find(p => p.id === data.selectedId));
  const personRecords = $derived(data.history.filter(record => record.personId === data.selectedId && data.selectedId !== null).slice().sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt)));
  const latest = $derived(personRecords[0]);
  const previous = $derived(personRecords[1]);
  const unassignedCount = $derived(data.history.filter(record => record.personId === null).length);
  const visible = $derived(showUnassigned ? data.history.filter(record => record.personId === null).slice().sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt)) : personRecords);
  function startEdit(record: MeasurementRecord) {
    editingId = record.id;
    editWeight = String(record.weight);
    ignoreImpedance = record.ignoreImpedance ?? false;
  }
  const top: MetricKey[] = ["bmi", "bodyFat", "muscleMass", "water", "heartRate"];
  const remaining = (Object.keys(metrics) as MetricKey[]).filter(key => !top.includes(key));
  const visibleLatestKeys = $derived(showAllMetrics ? [...top, ...remaining] : top);
  const historyMetrics: MetricKey[] = ["bodyFat", "muscleMass", "water", "bmi"];
  const specialMode = $derived(isS400 && connection.status === "connected" && scaleStatus?.workMode && scaleStatus.workMode !== "normal" ? scaleStatus.workMode : null);
</script>

<div class="dashboard">
  <div class="people-row">
    <div class="people">
      {#each data.profiles as profile}
        {const chosen = $derived(!specialMode && data.selectedId === profile.id)}
        <button
          class={["person-chip", { chosen }]}
          aria-pressed={chosen}
          title={chosen ? `Edit ${profile.name}` : `Select ${profile.name}`}
          onclick={() => {
            if (chosen) onEdit(profile);
            else {
              onSelect(profile.id);
              if (specialMode) onSetWorkMode("normal");
            }
          }}
        >
          <span class="mini-avatar"><Avatar sex={profile.sex}/></span>
          <span>{profile.name}</span>
          {#if chosen}<Pencil size={13} class="chip-edit"/>{/if}
        </button>
      {/each}
      <button class="button small icon-btn" onclick={onAdd} title="Add person" aria-label="Add person"><UserPlus size={15}/></button>
    </div>
    {#if isS400}
      <div class="scale-modes">
        <button class={["person-chip", { chosen: specialMode === "visitor" }]} aria-pressed={specialMode === "visitor"} disabled={scaleBusy || connection.status !== "connected"} title={connection.status === "connected" ? "Guest body-composition weigh-in (not saved to a profile)" : "Connect to the scale to use Visitor mode"} onclick={() => onSetWorkMode(specialMode === "visitor" ? "normal" : "visitor")}><span class="mini-avatar mode-avatar"><User size={14}/></span>Visitor</button>
        <button class={["person-chip", { chosen: specialMode === "once" }]} aria-pressed={specialMode === "once"} disabled={scaleBusy || connection.status !== "connected"} title={connection.status === "connected" ? "Single measurement without profile binding" : "Connect to the scale to use Once mode"} onclick={() => onSetWorkMode(specialMode === "once" ? "normal" : "once")}><span class="mini-avatar mode-avatar"><Scale size={14}/></span>Once</button>
        <button class={["person-chip", { chosen: specialMode === "baby" }]} aria-pressed={specialMode === "baby"} disabled={scaleBusy || connection.status !== "connected"} title={connection.status === "connected" ? "Baby weigh-in (adult + baby difference)" : "Connect to the scale to use Baby mode"} onclick={() => onSetWorkMode(specialMode === "baby" ? "normal" : "baby")}><span class="mini-avatar mode-avatar"><Baby size={14}/></span>Baby</button>
        <button class={["person-chip", { chosen: specialMode === "balance" }]} aria-pressed={specialMode === "balance"} disabled={scaleBusy || connection.status !== "connected"} title={connection.status === "connected" ? "Timed one-foot balance test" : "Connect to the scale to use Balance test"} onclick={() => onSetWorkMode(specialMode === "balance" ? "normal" : "balance")}><span class="mini-avatar mode-avatar"><Timer size={14}/></span>Balance</button>
      </div>
    {/if}
  </div>
  <div class={["dashboard-top", { single: !!specialMode }]}>
    <section class="panel scale-panel">
      <h2 class="eyebrow">Scale</h2>
      <div class={["scale-display", { measuring: reading?.type === "live" }]}>
        <div class={["scale-weight", { "empty-weight": !reading }]}>{reading ? reading.weight.toFixed(1) : "--"}<span>kg</span></div>
        <p>{reading?.status || connection.message}</p>
      </div>
      {#if !["connected", "listening", "connecting", "waiting"].includes(connection.status)}
        <div class="scale-actions">
          <button class="primary icon-btn" onclick={onConnect}><Bluetooth size={16}/> Connect</button>
        </div>
      {/if}
      {#if isS400 && connection.status === "connected" && scaleStatus && ((scaleStatus.battery !== null && scaleStatus.battery > 0) || scaleStatus.unit || scaleStatus.heartRateDetection !== null)}
        <div class="scale-controls">
          <div class="scale-meta">
            {#if scaleStatus.battery !== null && scaleStatus.battery > 0}<span class="meta-chip" title="Scale battery"><Battery size={14}/> {scaleStatus.battery === 2 ? "Critical battery" : "Low battery"}</span>{/if}
            {#if scaleStatus.unit}
              <button class="link-button icon-btn" disabled={scaleBusy} title="Toggle unit" onclick={() => onSetUnit(scaleStatus?.unit === "kg" ? "lb" : "kg")}><Scale size={14}/> {scaleStatus.unit}</button>
            {/if}
            {#if scaleStatus.heartRateDetection !== null}
              <button class="link-button icon-btn" disabled={scaleBusy} title="Toggle heart rate detection" onclick={() => onSetHeartRate(!scaleStatus?.heartRateDetection)}><HeartPulse size={14}/> {scaleStatus.heartRateDetection ? "On" : "Off"}</button>
            {/if}
          </div>
        </div>
      {/if}
    </section>
    {#if !specialMode}
      <section class="panel latest-panel">
      <div class="section-heading"><h2 class="eyebrow">Latest measurement{#if latest} · {new Date(latest.receivedAt).toLocaleString()}{/if}</h2>{#if latest}<button class="link-button icon-btn" onclick={() => showAllMetrics = !showAllMetrics} title={showAllMetrics ? "Show fewer measurements" : "See all measurements"}>{#if showAllMetrics}<Minimize2 size={14}/> Show less{:else}<Maximize2 size={14}/> See all{/if}</button>{/if}</div>
      {#if latest}
        {const weightDelta = $derived(metricDelta(latest, previous, "weight"))}
        <div class="latest-grid">
          <div class="metric-card">
            <div class="metric-value-row">
              <strong>{latest.weight.toFixed(1)} kg</strong>
              {#if weightDelta}
                <span class={["metric-delta", weightDelta.tone, { same: weightDelta.direction === "same" }]} title={weightDelta.label} aria-label={weightDelta.label}>
                  {#if weightDelta.direction === "up"}
                    <svg class="delta-icon" viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,1.5 11.2,10.5 0.8,10.5"/></svg>
                  {:else if weightDelta.direction === "down"}
                    <svg class="delta-icon" viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,10.5 11.2,1.5 0.8,1.5"/></svg>
                  {:else}
                    <svg class="delta-icon" viewBox="0 0 12 12" aria-hidden="true"><rect x="1.2" y="3.1" width="9.6" height="2.2" rx="1"/><rect x="1.2" y="6.7" width="9.6" height="2.2" rx="1"/></svg>
                  {/if}
                </span>
              {/if}
            </div>
            <span>Weight</span>
          </div>
          {#each visibleLatestKeys as key}
            {const delta = $derived(metricDelta(latest, previous, key))}
            {const range = $derived(metricRange(key, recordMetric(latest, key), person?.sex ?? "male", latest.metrics?.bodyScorePenalties))}
            {const showBodyType = $derived(key === "bodyType" && !!latest.metrics?.bodyType)}
            <div class={["metric-card", { "has-gauge": range !== null || showBodyType }]}>
              <div class="metric-value-row">
                <strong>{formatMetric(recordMetric(latest, key), key)}</strong>
                {#if delta}
                  <span class={["metric-delta", delta.tone, { same: delta.direction === "same" }]} title={delta.label} aria-label={delta.label}>
                    {#if delta.direction === "up"}
                      <svg class="delta-icon" viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,1.5 11.2,10.5 0.8,10.5"/></svg>
                    {:else if delta.direction === "down"}
                      <svg class="delta-icon" viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,10.5 11.2,1.5 0.8,1.5"/></svg>
                    {:else}
                      <svg class="delta-icon" viewBox="0 0 12 12" aria-hidden="true"><rect x="1.2" y="3.1" width="9.6" height="2.2" rx="1"/><rect x="1.2" y="6.7" width="9.6" height="2.2" rx="1"/></svg>
                    {/if}
                  </span>
                {/if}
              </div>
              <span>{metrics[key][0]}</span>
              {#if showBodyType && latest.metrics?.bodyType}
                <BodyTypePopover bodyType={latest.metrics.bodyType} bmi={latest.metrics.bmi} bodyFat={latest.metrics.bodyFat} />
              {:else if range}
                <MetricGaugePopover {range} title={metrics[key][0]}/>
              {/if}
            </div>
          {/each}
        </div>
      {:else}<p class="empty">{person ? "No measurements yet." : "Add a person to see their measurements."}</p>{/if}
      </section>
    {/if}
  </div>
  {#if !specialMode}
    <TrendChart records={personRecords}/>
    <section class="panel history-panel">
    <div class="section-heading"><h2 class="eyebrow">{showUnassigned ? "Unassigned" : "History"}</h2>
      <div class="history-actions">
        {#if unassignedCount || showUnassigned}<button class="link-button" onclick={() => { showUnassigned = !showUnassigned; actionId = null; editingId = null; limit = 15; }}>{showUnassigned ? "Back to history" : `Unassigned (${unassignedCount})`}</button>{/if}
        {#if visible.length}<button class="button small icon-btn" onclick={() => onExportCsv(showUnassigned ? null : data.selectedId)} title="Export CSV" aria-label="Export CSV"><Download size={14}/></button>{/if}
      </div>
    </div>
    {#if visible.length}
      <div class="table-scroll"><table>
        <thead><tr><th>Date</th><th>Weight</th><th>Body fat</th><th>Muscle</th><th>Water</th><th>BMI</th><th><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {#each visible.slice(0, limit) as record (record.id)}
            <tr>
              <td><button class="table-date" onclick={() => onOpenRecord(record)}>{new Date(record.receivedAt).toLocaleString()}</button></td>
              <td><strong>{record.weight.toFixed(1)}</strong></td>
              {#each historyMetrics as key}<td>{formatMetric(recordMetric(record, key), key)}</td>{/each}
              <td><button class="icon-button" aria-label="Measurement actions" aria-expanded={actionId === record.id} onclick={() => { actionId = actionId === record.id ? null : record.id; editingId = null; }}><Ellipsis size={16}/></button></td>
            </tr>
            {#if actionId === record.id}
              <tr><td colspan="7">
                <div class="record-actions">
                  {#if editingId === record.id}
                    <form class="record-edit" onsubmit={(event) => { event.preventDefault(); if (onEditRecord(record.id, editWeight.trim() ? Number(editWeight) : NaN, ignoreImpedance)) { editingId = null; actionId = null; } }}>
                      <label>Weight (kg) <input type="text" inputmode="decimal" required bind:value={editWeight}></label>
                      <label class="checkbox"><input type="checkbox" bind:checked={ignoreImpedance}> Ignore impedance readings</label>
                      <button class="primary" type="submit">Save</button><button class="button" type="button" onclick={() => editingId = null}>Cancel</button>
                    </form>
                  {:else}
                    <button class="button small icon-btn" onclick={() => startEdit(record)} title="Edit" aria-label="Edit"><Pencil size={14}/></button>
                    <label class="move-record">Move to <select aria-label="Move measurement to" value={record.personId || ""} onchange={(event) => { if (onAssign(record.id, event.currentTarget.value)) actionId = null; else event.currentTarget.value = record.personId || ""; }}><option value="">Unassigned</option>{#each data.profiles as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
                    <button class="button small icon-btn" onclick={() => onDeleteRecord(record)} title="Delete" aria-label="Delete"><Trash2 size={14}/></button>
                  {/if}
                </div>
              </td></tr>
            {/if}
          {/each}
        </tbody>
      </table></div>
      {#if visible.length > limit}<button class="show-more" onclick={() => limit += 15}>Show more</button>{/if}
    {:else}<p class="empty">No measurements yet.</p>{/if}
    </section>
  {/if}
</div>
