<script lang="ts">
  interface Props {
    beforeUrl: string;
    afterUrl: string | null;
    fileName: string;
    dimensions: string;
    onReplace: () => void;
  }

  let { beforeUrl, afterUrl, fileName, dimensions, onReplace }: Props = $props();
  let split = $state(50);
  let zoom = $state<1 | 2>(1);
  let compareMode = $state<'split' | 'after'>('split');
</script>

<div class="preview-shell">
  <div class="preview-bar">
    <div class="preview-meta">
      <strong class="preview-name">{fileName}</strong>
      <span class="preview-dims num">{dimensions}</span>
    </div>
    <div class="preview-actions">
      {#if afterUrl}
        <button
          type="button"
          class="btn-ghost"
          class:active={compareMode === 'split'}
          onclick={() => (compareMode = 'split')}
        >
          Bandingkan
        </button>
        <button
          type="button"
          class="btn-ghost"
          class:active={compareMode === 'after'}
          onclick={() => (compareMode = 'after')}
        >
          Lihat hasil
        </button>
      {/if}
      <button
        type="button"
        class="btn-ghost"
        class:active={zoom === 2}
        onclick={() => (zoom = zoom === 1 ? 2 : 1)}
        title="Perbesar 200% untuk cek ketajaman teks"
      >
        {zoom === 2 ? 'Zoom 2x (aktif)' : 'Zoom 2x'}
      </button>
      <button type="button" class="btn-ghost" onclick={onReplace}>Ganti gambar</button>
    </div>
  </div>

  <div class="stage" class:zoomed={zoom === 2}>
    {#if afterUrl && compareMode === 'split'}
      <div class="compare-box">
        <img
          src={afterUrl}
          alt="Hasil kompresi"
          class="img-layer"
          style:transform={zoom === 2 ? 'scale(2)' : 'none'}
        />
        <div class="before-clip" style:clip-path={`inset(0 ${100 - split}% 0 0)`}>
          <img
            src={beforeUrl}
            alt="Gambar asli"
            class="img-layer"
            style:transform={zoom === 2 ? 'scale(2)' : 'none'}
          />
        </div>
        <div class="divider" style:left={`${split}%`}>
          <span class="handle" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <path d="M9 6l-6 6 6 6M15 6l6 6-6 6" />
            </svg>
          </span>
        </div>
        <span class="pill pill-left">Asli</span>
        <span class="pill pill-right">Hasil</span>
        <input
          class="scrubber"
          type="range"
          min="0"
          max="100"
          bind:value={split}
          aria-label="Geser perbandingan sebelum dan sesudah"
        />
      </div>
    {:else}
      <img
        src={compareMode === 'after' && afterUrl ? afterUrl : beforeUrl}
        alt="Pratinjau gambar"
        class="img-single"
        style:transform={zoom === 2 ? 'scale(2)' : 'none'}
      />
    {/if}
  </div>
</div>

<style>
  .preview-shell {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .preview-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--border);
    text-align: left;
  }
  .preview-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .preview-name {
    font-size: 14px;
    font-weight: 700;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 320px;
  }
  .preview-dims {
    font-size: 13px;
    color: var(--ink-secondary);
  }
  .preview-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .stage {
    position: relative;
    width: 100%;
    min-height: min(360px,45vh);
    grid-template-columns: minmax(0,1fr);
    max-height: 480px;
    display: grid;
    place-items: center;
    overflow: hidden;
    background-image: linear-gradient(45deg, #ebeee7 25%, transparent 25%),
      linear-gradient(-45deg, #ebeee7 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, #ebeee7 75%),
      linear-gradient(-45deg, transparent 75%, #ebeee7 75%);
    background-size: 16px 16px;
    background-position: 0 0, 0 8px, 8px -8px, -8px 0;
    background-color: #f8f9f5;
    border-radius: 7px;
    border: 1px solid var(--border);
  }
  .stage.zoomed {
    overflow: auto;
  }
  .compare-box {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    height: min(380px,45vh);
  }
  .img-layer,
  .img-single {
    max-width: 100%;
    max-height: min(380px,45vh);
    object-fit: contain;
    transform-origin: center center;
    transition: transform 0.15s ease;
    user-select: none;
    pointer-events: none;
  }
  .before-clip {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
  }
  .divider {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--primary);
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.85);
    pointer-events: none;
  }
  .handle {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--surface);
    border: 1.5px solid var(--primary);
    color: var(--primary);
    display: grid;
    place-items: center;
    box-shadow: 0 2px 6px rgba(22, 33, 28, 0.18);
  }
  .pill {
    position: absolute;
    top: 12px;
    font-size: 14px;
    font-weight: 600;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--ink);
    color: #ffffff;
    pointer-events: none;
  }
  .pill-left {
    left: 12px;
  }
  .pill-right {
    right: 12px;
  }
  .scrubber {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: ew-resize;
  }
  .stage:focus-within {outline:3px solid var(--primary)}
</style>
