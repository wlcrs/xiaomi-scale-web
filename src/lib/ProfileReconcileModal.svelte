<script lang="ts">
  import { onMount, untrack } from "svelte";
  import ArrowRight from "@lucide/svelte/icons/arrow-right";
  import X from "@lucide/svelte/icons/x";
  import BodyComposition from "./core/body-composition.ts";
  import type { Profile, ProfileMismatch } from "./types.ts";

  let { mismatch, profiles, busy = false, onUseWebsite, onUseScale, onChangeSlot, onDismiss }: {
    mismatch: ProfileMismatch;
    profiles: Profile[];
    busy?: boolean;
    onUseWebsite: () => void;
    onUseScale: () => void;
    onChangeSlot: (slot: number) => void;
    onDismiss: () => void;
  } = $props();

  let dialog: HTMLDialogElement;
  onMount(() => dialog.showModal());

  function nextFreeSlot() {
    const used = new Set(profiles.filter(p => p.scaleProfileId !== null).map(p => p.scaleProfileId!));
    let n = 1;
    while (used.has(n) && n <= 255) n++;
    return n <= 255 ? n : 1;
  }

  let newSlot = $state<number | string>(untrack(() => nextFreeSlot()));
  const siteAge = $derived(BodyComposition.ageOn(mismatch.site.birthday));
  const siteHeight = $derived(Math.round(mismatch.site.height));
  const sexDiff = $derived(mismatch.site.sex !== mismatch.scale.sex);
  const ageDiff = $derived(siteAge !== mismatch.scale.age);
  const heightDiff = $derived(siteHeight !== mismatch.scale.height);
</script>

<dialog bind:this={dialog} class="reconcile-dialog" aria-labelledby="reconcile-title" oncancel={(e) => { e.preventDefault(); onDismiss(); }}>
  <div class="section-heading">
    <h2 id="reconcile-title">Profile mismatch in Slot {mismatch.slot}</h2>
    <button class="icon-button" aria-label="Close" onclick={onDismiss}><X size={18}/></button>
  </div>
  <p class="hint">The profile stored on the scale in slot {mismatch.slot} differs from <strong>{mismatch.site.name}</strong> on this website. Choose how to reconcile them:</p>

  <div class="reconcile-compare">
    <div class="reconcile-col">
      <h3>On the scale (Slot {mismatch.slot})</h3>
      <dl>
        <div><dt>Sex</dt><dd class={{ diff: sexDiff }}>{mismatch.scale.sex}</dd></div>
        <div><dt>Age</dt><dd class={{ diff: ageDiff }}>{mismatch.scale.age} yrs</dd></div>
        <div><dt>Height</dt><dd class={{ diff: heightDiff }}>{mismatch.scale.height} cm</dd></div>
      </dl>
    </div>
    <div class="reconcile-col">
      <h3>On website ({mismatch.site.name})</h3>
      <dl>
        <div><dt>Sex</dt><dd class={{ diff: sexDiff }}>{mismatch.site.sex}</dd></div>
        <div><dt>Age</dt><dd class={{ diff: ageDiff }}>{siteAge} yrs</dd></div>
        <div><dt>Height</dt><dd class={{ diff: heightDiff }}>{siteHeight} cm</dd></div>
      </dl>
    </div>
  </div>

  <div class="reconcile-actions">
    <button class="primary icon-btn" disabled={busy} onclick={onUseWebsite}>Website <ArrowRight size={14}/> Scale (overwrite slot {mismatch.slot})</button>
    <button class="button icon-btn" disabled={busy} onclick={onUseScale}>Scale <ArrowRight size={14}/> Website (update {mismatch.site.name})</button>
  </div>

  <form class="reconcile-slot-form" onsubmit={(e) => { e.preventDefault(); onChangeSlot(Number(newSlot)); }}>
    <label>Or move <strong>{mismatch.site.name}</strong> to another slot:
      <div class="input-action">
        <input type="number" min="0" max="255" step="1" required bind:value={newSlot} />
        <button type="submit" disabled={busy}>Move to slot</button>
      </div>
    </label>
  </form>
</dialog>
