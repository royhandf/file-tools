<script lang="ts" generics="T extends string">
  let { items, current, select, title }: {
    items: {id:T; label:string}[]; current:T; select:(id:T)=>void; title:string;
  } = $props();
</script>
<svelte:head><title>{title} | Lipat</title></svelte:head>
<nav class="tools" aria-label="Pilih alat">
  {#each items as item}
    <button aria-pressed={current === item.id} onclick={() => select(item.id)}>{item.label}</button>
  {/each}
  <label>Alat
    <select value={current} onchange={(e) => select(e.currentTarget.value as T)}>
      {#each items as item}<option value={item.id}>{item.label}</option>{/each}
    </select>
  </label>
</nav>
