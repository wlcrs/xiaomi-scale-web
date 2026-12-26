<script lang="ts">
  let { sex = "" }: { sex?: string } = $props();
</script>

<svg viewBox="0 0 64 64" aria-hidden="true">
  {#if sex === "female"}
    <path d="M17 28C17 14 23 8 32 8s15 6 15 20v17H17z" fill="#315448"/>
    <circle cx="32" cy="27" r="12" fill="#f3d9bd"/>
    <path d="M20 25c-1-10 4-15 12-15 7 0 12 5 12 15-3-2-5-5-6-9-5 5-11 7-18 7z" fill="#315448"/>
  {:else if sex === "male"}
    <circle cx="32" cy="27" r="13" fill="#f3d9bd"/>
    <path d="M19 26c-2-12 5-18 13-18s15 6 13 18c-2-3-3-7-3-10-6 4-14 5-21 4z" fill="#315448"/>
  {:else}
    <circle cx="32" cy="27" r="13" fill="#b9d1c2"/>
  {/if}
  <path d="M9 65c1-14 10-21 23-21s22 7 23 21" fill="#d9ede2"/>
</svg>
