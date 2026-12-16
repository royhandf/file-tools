<script lang="ts">
  import type { Section } from './lib/types';
  import ImageWorkspace from './components/ImageWorkspace.svelte';
  import PdfWorkspace from './components/PdfWorkspace.svelte';

  const initialHash = typeof window !== 'undefined' ? window.location.hash.replace('#', '') : '';
  let section = $state<Section>(initialHash === 'pdf' ? 'pdf' : 'image');

  function switchSection(next: Section) {
    section = next;
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', next === 'pdf' ? '#pdf' : '#gambar');
    }
  }
</script>

<header>
  <div class="mast">
    <button class="brand" onclick={() => switchSection('image')}><img src="/lipat.svg" alt="" width="40" height="40" />Lipat</button>
    <nav aria-label="Jenis file">
      <button aria-pressed={section === 'image'} onclick={() => switchSection('image')}>Gambar</button>
      <button aria-pressed={section === 'pdf'} onclick={() => switchSection('pdf')}>PDF</button>
    </nav>
    <span class="privacy">
      <svg width="18" height="19" viewBox="0 0 20 22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <rect x="3" y="9" width="14" height="11" rx="2"/><path d="M6 9V6a4 4 0 0 1 8 0v3"/>
      </svg>
      Diproses di perangkatmu
    </span>
  </div>
</header>
<main>
  {#if section === 'image'}
    <ImageWorkspace />
  {:else}
    <PdfWorkspace />
  {/if}
</main>
<footer>File diproses di browser tanpa diunggah ke server.</footer>
