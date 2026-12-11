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

<svelte:head>
  <title>{section === 'pdf' ? 'Alat PDF' : 'Alat Gambar'} - Berkas</title>
</svelte:head>

<header class="site-header">
  <div class="header-inner">
    <button class="brand" type="button" onclick={() => switchSection('image')}>
      <i class="mark" aria-hidden="true"></i>
      <span>Berkas</span>
    </button>

    <nav class="section-nav" aria-label="Kategori alat">
      <button
        type="button"
        class="section-tab"
        class:active={section === 'image'}
        onclick={() => switchSection('image')}
      >
        Gambar
      </button>
      <button
        type="button"
        class="section-tab"
        class:active={section === 'pdf'}
        onclick={() => switchSection('pdf')}
      >
        PDF
      </button>
    </nav>

    <div class="privacy-pill" title="Semua file diproses di perangkat Anda tanpa diunggah ke server">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
      <span>Diproses lokal di browser</span>
    </div>
  </div>
</header>

<main class="wrap">
  {#if section === 'image'}
    <ImageWorkspace />
  {:else}
    <PdfWorkspace />
  {/if}
</main>

<footer class="site-footer">
  <div class="footer-inner">
    <span>Semua pemrosesan berjalan langsung di browser Anda, tanpa upload ke server.</span>
    <span>Mendukung paste gambar (Ctrl+V) dan drag-and-drop.</span>
  </div>
</footer>
