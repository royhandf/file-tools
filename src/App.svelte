<script lang="ts">
  import { navigate } from './lib/motion';
  import type { Section } from './lib/types';
  import ImageWorkspace from './components/ImageWorkspace.svelte';
  import PdfWorkspace from './components/PdfWorkspace.svelte';

  function readSection(): Section {
    if (location.hash === '#pdf' || location.hash === '#gambar') {
      history.replaceState(history.state, '', '/' + location.hash.slice(1) + location.search);
    }
    return location.pathname.replace(/\/$/, '') === '/pdf' ? 'pdf' : 'image';
  }

  let section = $state<Section>(readSection());

  function switchSection(next: Section, push = true) {
    if (push && next === readSection()) return;
    if (push) history.pushState(null, '', (next === 'pdf' ? '/pdf' : '/gambar') + location.search);
    navigate(() => { section = readSection(); });
  }
</script>

<svelte:window onpopstate={() => switchSection(readSection(), false)} />

<header>
  <div class="mast">
    <button class="brand" onclick={() => switchSection('image')}><img src="/filepop.svg" alt="" width="40" height="40" /><span>File<b>Pop</b></span></button>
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
