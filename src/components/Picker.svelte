<script lang="ts">
  let {title, desc, image = false, pick, error, message}: {
    title:string; desc:string; image?:boolean; pick:()=>void; error:boolean; message:string;
  } = $props();
</script>
<div class="welcome">
  <div class="invitation">
    <h1>{title}</h1>
    <p>{desc}</p>
    <button class="btn choose" onclick={pick}>
      <svg width="26" height="25" viewBox="0 0 28 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round" aria-hidden="true"><path d="M2 20V4h9l3 4h10v4M2 21l4-10h20l-4 10Z"/></svg>
      {image ? 'Pilih gambar' : 'Pilih file PDF'}
    </button>
    <div class="hint" aria-live="polite" class:error>{error ? message : image ? 'Seret gambar ke sini atau tempel dengan Ctrl+V' : 'atau jatuhkan PDF di sini'}</div>
    {#if image}<small>Maks. 50 MB. Untuk GIF, hanya gambar pertama.</small>{/if}
  </div>
  <img src="/lari.svg" width="380" height="300" alt="" />
</div>
