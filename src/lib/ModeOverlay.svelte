<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import Bluetooth from "@lucide/svelte/icons/bluetooth";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import X from "@lucide/svelte/icons/x";
  import ScaleRippleSvg from "./ScaleRippleSvg.svelte";
  import type { Connection, Reading, WorkMode } from "./types.ts";

  let {
    mode,
    connection,
    reading = null,
    finalWeight = null,
    finalHeartRate = null,
    balanceState = null,
    babyState = null,
    notice = "",
    onDismiss = () => {},
    onReconnect = () => {},
    onRetryMode = () => {},
    onClose
  }: {
    mode: Exclude<WorkMode, "normal">;
    connection: Connection;
    reading?: Reading | null;
    finalWeight?: number | null;
    finalHeartRate?: number | null;
    balanceState?: { status: number; time: number; updatedAt: number } | null;
    babyState?: { status: number; weight: number; adultWeight: number | null; combinedWeight: number | null; babyWeight: number | null } | null;
    notice?: string;
    onDismiss?: () => void;
    onReconnect?: () => void;
    onRetryMode?: () => void;
    onClose: () => void;
  } = $props();

  let dialog: HTMLDialogElement;
  let onceWeight = $state<number | null>(null);
  let lastReadingRef: Reading | null = null;
  let elapsedSec = $state(0);
  let timerHandle: ReturnType<typeof setInterval> | undefined;

  onMount(() => dialog.showModal());
  onDestroy(() => clearInterval(timerHandle));

  const META: Record<Exclude<WorkMode, "normal">, { title: string; subtitle: string; idle: string }> = {
    visitor: { title: "Visitor mode", subtitle: "Guest weigh-in · not saved to any profile", idle: "Step on the scale for a guest reading" },
    once: { title: "Once mode", subtitle: "Single measurement · no profile binding", idle: "Step on or place an item on the scale" },
    baby: { title: "Baby mode", subtitle: "Two-step difference weigh-in", idle: "Step 1: Step on the scale alone" },
    balance: { title: "Balance test", subtitle: "One-foot stability test", idle: "Stand on one foot in the center of the scale" }
  };

  function resetMode() {
    onceWeight = null;
    elapsedSec = 0;
    clearInterval(timerHandle);
  }

  $effect(() => {
    if (reading && reading !== lastReadingRef) {
      lastReadingRef = reading;
      const isStable = reading.type !== "broadcast" && reading.stable;
      if (mode === "once" && isStable && onceWeight === null && reading.weight > 0) {
        onceWeight = reading.weight;
      }
    }
  });

  $effect(() => {
    if (mode === "once" && finalWeight !== null && onceWeight === null) {
      onceWeight = finalWeight;
    }
  });

  const disconnected = $derived(connection.status !== "connected");
  const hasResult = $derived((mode === "visitor" && finalWeight !== null)
    || (mode === "once" && onceWeight !== null)
    || (mode === "baby" && babyState !== null && babyState.status === 4)
    || (mode === "balance" && balanceState !== null && balanceState.status !== 0));

  $effect(() => {
    if (disconnected) {
      clearInterval(timerHandle);
    } else if (mode === "balance" && balanceState) {
      clearInterval(timerHandle);
      if (balanceState.status === 0) {
        const started = balanceState.updatedAt - balanceState.time * 1000;
        elapsedSec = balanceState.time;
        timerHandle = setInterval(() => {
          elapsedSec = Math.max(0, (Date.now() - started) / 1000);
        }, 100);
      } else {
        elapsedSec = balanceState.time;
      }
    }
    return () => clearInterval(timerHandle);
  });

  const statusText = $derived.by(() => {
    if (disconnected && !hasResult) {
      if (connection.status === "connecting") return "Reconnecting to scale…";
      return "Scale went to sleep — step on it to wake up";
    }
    if (mode === "visitor") {
      if (finalWeight !== null) return finalHeartRate ? `Done · Heart rate ${finalHeartRate} bpm` : "Guest weigh-in complete";
      return reading?.status || META.visitor.idle;
    }
    if (mode === "once") {
      if (onceWeight !== null) return "Measurement captured";
      return reading?.status || META.once.idle;
    }
    if (mode === "baby") {
      if (!babyState) return META.baby.idle;
      if (babyState.status === 0) return "Step 1: Measuring your weight…";
      if (babyState.status === 1) return `Adult ${(babyState.adultWeight ?? babyState.weight).toFixed(1)} kg locked — step on holding baby`;
      if (babyState.status === 2) return "Step 2: Measuring adult + baby…";
      if (babyState.status === 3) return "Calculating baby weight…";
      const parts = [
        babyState.adultWeight !== null ? `Adult ${babyState.adultWeight.toFixed(1)} kg` : null,
        babyState.combinedWeight !== null ? `Together ${babyState.combinedWeight.toFixed(1)} kg` : null
      ].filter(Boolean);
      return parts.length ? `Baby weight · ${parts.join(" · ")}` : "Baby weigh-in complete";
    }
    if (!balanceState) return META.balance.idle;
    if (balanceState.status === 0) return "Hold steady on one foot…";
    if (balanceState.status === 1) return "Balance test complete";
    if (balanceState.status === 2) return "Balance test timed out";
    if (balanceState.status === 3) return "Over weight limit";
    return "Balance test complete";
  });

  const displayNumber = $derived.by(() => {
    if (mode === "balance") {
      if (!balanceState) return "--";
      return balanceState.status === 0 ? elapsedSec.toFixed(1) : String(balanceState.time);
    }
    if (mode === "baby") {
      if (!babyState) return "--";
      return (babyState.status === 4 && babyState.babyWeight !== null ? babyState.babyWeight : babyState.weight).toFixed(1);
    }
    if (mode === "once") {
      if (onceWeight !== null) return onceWeight.toFixed(1);
      return reading ? reading.weight.toFixed(1) : "--";
    }
    if (finalWeight !== null) return finalWeight.toFixed(1);
    return reading ? reading.weight.toFixed(1) : "--";
  });

  const displayUnit = $derived(mode === "balance" ? "sec" : "kg");
  const isLive = $derived(!disconnected && ((mode === "balance" && balanceState?.status === 0) || (mode === "baby" && (babyState?.status === 0 || babyState?.status === 2)) || (reading?.type === "live" && !reading.stable)));
  const isDone = $derived(disconnected || hasResult);
  const rippleState = $derived<"idle" | "measuring" | "stable">(isLive ? "measuring" : !disconnected && hasResult ? "stable" : "idle");
  const rippleWeight = $derived(mode === "balance" ? (balanceState ? Math.min(120, 40 + balanceState.time * 2) : null) : (reading?.weight ?? babyState?.weight ?? null));
</script>

<dialog
  bind:this={dialog}
  class="mode-overlay mode-{mode}"
  aria-label={META[mode].title}
  oncancel={(event) => { event.preventDefault(); onClose(); }}
  onkeydown={(event) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }}
>
  <button class="result-close" aria-label="Close {META[mode].title}" onclick={onClose}><X size={20}/></button>
  {#if notice}<div class="notice overlay-notice" role="alert">{notice}<button class="icon-button" aria-label="Dismiss error" onclick={onDismiss}><X size={16}/></button></div>{/if}

  <div class="mode-center">
    <div class="mode-eyebrow">{META[mode].title}</div>

    <div class="mode-art" aria-hidden="true">
      {#if mode === "visitor"}
        <svg viewBox="0 0 120 72" class="mode-svg svg-visitor">
          <circle cx="60" cy="24" r="11" class="svg-fill svg-float"/>
          <path d="M38 56c2-11 11-17 22-17s20 6 22 17" class="svg-stroke svg-float" fill="none" stroke-width="3.5" stroke-linecap="round"/>
          <path d="M22 44c4-6 10-10 17-12M98 44c-4-6-10-10-17-12" class="svg-accent svg-pulse" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="3 5"/>
        </svg>
      {:else if mode === "once"}
        <svg viewBox="0 0 120 72" class="mode-svg svg-once">
          <path d="M24 54a36 36 0 0 1 72 0" class="svg-stroke" fill="none" stroke-width="3" stroke-linecap="round"/>
          <path d="M36 54a24 24 0 0 1 48 0" class="svg-accent" fill="none" stroke-width="2" stroke-dasharray="4 6"/>
          <g class="svg-needle">
            <line x1="60" y1="54" x2="60" y2="24" class="svg-stroke" stroke-width="3" stroke-linecap="round"/>
          </g>
          <circle cx="60" cy="54" r="5" class="svg-fill"/>
        </svg>
      {:else if mode === "baby"}
        <svg viewBox="0 0 120 72" class="mode-svg svg-baby">
          <g class="svg-rock">
            <circle cx="48" cy="34" r="14" class="svg-fill"/>
            <circle cx="72" cy="39" r="9.5" class="svg-accent-fill"/>
            <path d="M28 54c12 10 52 10 64 0" class="svg-stroke" fill="none" stroke-width="3.2" stroke-linecap="round"/>
          </g>
        </svg>
      {:else}
        <svg viewBox="0 0 120 72" class="mode-svg svg-balance">
          <polygon points="60,44 51,60 69,60" class="svg-fill"/>
          <g class="svg-tilt">
            <line x1="22" y1="40" x2="98" y2="40" class="svg-stroke" stroke-width="3.5" stroke-linecap="round"/>
            <circle cx="28" cy="31" r="6" class="svg-accent-fill"/>
            <circle cx="92" cy="31" r="6" class="svg-accent-fill"/>
          </g>
        </svg>
      {/if}
    </div>

    <div class={["mode-ring", { live: isLive, done: isDone }]}>
      <ScaleRippleSvg state={rippleState} weightKg={rippleWeight} color="var(--mode-ring)"/>
      <div class="mode-ring-inner" aria-live="polite">
        <strong>{displayNumber}</strong>
        <span>{displayUnit}</span>
      </div>
    </div>

    <p class="mode-status" aria-live="polite">{statusText}</p>
    <p class="mode-sub">{META[mode].subtitle}{#if disconnected && hasResult} · Scale is asleep{/if}</p>

    {#if disconnected && connection.status !== "connecting"}
      <button type="button" class="mode-action icon-btn" onclick={onReconnect}><Bluetooth size={14}/> Reconnect</button>
    {:else if mode === "balance" && balanceState && balanceState.status !== 0}
      <button type="button" class="mode-action icon-btn" onclick={() => { resetMode(); onRetryMode(); }}><RotateCcw size={14}/> Try again</button>
    {:else if mode === "baby" && babyState && babyState.status === 4}
      <button type="button" class="mode-action icon-btn" onclick={() => { resetMode(); onRetryMode(); }}><RotateCcw size={14}/> Weigh again</button>
    {:else if mode === "once" && onceWeight !== null}
      <button type="button" class="mode-action icon-btn" onclick={resetMode}><RotateCcw size={14}/> Weigh again</button>
    {/if}
  </div>
</dialog>
