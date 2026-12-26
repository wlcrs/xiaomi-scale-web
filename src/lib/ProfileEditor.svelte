<script lang="ts">
  import { untrack } from "svelte";
  import Save from "@lucide/svelte/icons/save";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import X from "@lucide/svelte/icons/x";
  import type { Profile, ProfileInput } from "./types.ts";
  let { person = null, profiles = [], onSave, onCancel, onDelete }: {
    person?: Profile | null;
    profiles?: Profile[];
    onSave: (value: ProfileInput) => void;
    onCancel: () => void;
    onDelete: (person: Profile) => void;
  } = $props();
  const initialPerson = untrack(() => person);
  let name = $state(initialPerson?.name ?? "");
  let sex = $state<string>(initialPerson?.sex ?? "");
  let birthday = $state(initialPerson?.birthday ?? "");
  let height = $state<number | string>(initialPerson?.height ?? "");
  let mode = $state(initialPerson?.mode ?? "xiaomi_home");
  let scaleProfileId = $state<number | string>(initialPerson?.scaleProfileId ?? "");

  function assignNextSlot() {
    const used = new Set(profiles.filter(p => p.id !== person?.id && p.scaleProfileId !== null).map(p => p.scaleProfileId!));
    let next = 1;
    while (used.has(next) && next <= 255) next++;
    if (next <= 255) scaleProfileId = next;
  }
</script>

<section class="panel form-panel">
  <div class="section-heading"><h2>{person ? "Edit profile" : "Add a person"}</h2><button class="icon-button" aria-label="Close" onclick={onCancel}><X size={18}/></button></div>
  <form onsubmit={(event) => { event.preventDefault(); onSave({ id: person?.id, name, sex, birthday, height, mode, scaleProfileId }); }}>
    <label>Name <input required maxlength="60" bind:value={name} autocomplete="off"></label>
    <label>Sex used by the formulas
      <select required bind:value={sex}><option value="">Select</option><option value="female">Female</option><option value="male">Male</option></select>
    </label>
    <div class="form-columns">
      <label>Date of birth <input required type="date" bind:value={birthday}></label>
      <label>Height (cm) <input required type="number" min="50" max="220" step="any" inputmode="decimal" bind:value={height}></label>
    </div>
    <label>Calculation method
      <select bind:value={mode}>
        <option value="xiaomi_home">Xiaomi Home S400 (dual frequency)</option>
        <option value="s400">S400 scientific (dual frequency)</option>
        <option value="xiaomi">Xiaomi / Zepp Life (single frequency)</option>
        <option value="science">Scientific (single frequency)</option>
      </select>
    </label>
    <label>Scale slot (optional)
      <div class="input-action">
        <input type="number" min="0" max="255" step="1" bind:value={scaleProfileId} placeholder="Unassigned">
        <button type="button" onclick={assignNextSlot}>Auto-assign</button>
      </div>
    </label>
    <p class="hint">Profiles with a scale slot are automatically synced to the S400 when connected, and matching measurements are assigned automatically.</p>
    <div class="actions"><button class="primary icon-btn" type="submit"><Save size={15}/> Save profile</button>{#if person}<button type="button" class="button icon-btn" onclick={() => onDelete(person)}><Trash2 size={15}/> Delete profile</button>{/if}</div>
  </form>
</section>
