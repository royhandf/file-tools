<script lang="ts" generics="T extends string">
  import { navigate } from '../lib/motion';
  let { items, current, select, title }: {
    items: {id:T; label:string}[]; current:T; select:(id:T)=>void; title:string;
  } = $props();

  function switchTo(id: T) {
    if (id !== current) navigate(() => select(id));
  }
</script>
<svelte:head><title>{title} | FilePop</title></svelte:head>
<nav class="tools" aria-label="Pilih alat">
  {#each items as item}
    <button aria-pressed={current === item.id} onclick={() => switchTo(item.id)}>{item.label}</button>
  {/each}
  <label>Alat
    <select value={current} onchange={(e) => switchTo(e.currentTarget.value as T)}>
      {#each items as item}<option value={item.id}>{item.label}</option>{/each}
    </select>
  </label>
</nav>
