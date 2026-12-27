<script>
  import { onMount } from "svelte";
  import { mountReport } from "./viewer.js";
  let { renderer } = $props();
  let frame;
  let failed = $state(false);
  onMount(() => mountReport(frame, () => { failed = true; }));
</script>

{#if failed}
  <p role="alert">Report unavailable. Check your access.</p>
{:else}
  <iframe bind:this={frame} data-renderer={renderer} title="Revenue" referrerpolicy="no-referrer" width="100%" height="600"></iframe>
{/if}
