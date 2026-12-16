<script lang="ts">
  import Picker from './Picker.svelte';
  import Tools from './Tools.svelte';
  import { onDestroy } from 'svelte';
  import { processImageInWorker } from '../lib/imageClient';
  import { fmtBytes, fmtSavings, stripExt } from '../lib/format';
  import type {
    ImageCompressStrategy,
    ImageMode,
    ImageOutputFormat,
    ImageProcessResult,
  } from '../lib/types';
  import ComparePreview from './ComparePreview.svelte';

  interface LoadedImage {
    file: File;
    buffer: ArrayBuffer;
    url: string;
    width: number;
    height: number;
  }

  interface ProcessedOutput {
    url: string;
    size: number;
    fileName: string;
    original: boolean;
    meta: Pick<ImageProcessResult, 'width' | 'height' | 'engineUsed' | 'qualityUsed' | 'downscaled'> & {ext:string};
  }

  const modes: {id:ImageMode; label:string}[] = [
    {id:'compress', label:'Kompres'}, {id:'resize', label:'Ubah ukuran'}, {id:'convert', label:'Konversi'}
  ];
  const modeCopy: Record<ImageMode, { title: string; desc: string }> = {
    compress: {
      title: 'Kompres gambar',
      desc: 'Perkecil foto atau tangkapan layar dengan tetap menjaga resolusi asli.',
    },
    resize: {
      title: 'Ubah ukuran gambar',
      desc: 'Sesuaikan lebar dan tinggi gambar dalam piksel atau persentase.',
    },
    convert: {
      title: 'Konversi gambar',
      desc: 'Ubah format gambar ke WebP, PNG, atau JPG.',
    },
  };

  const strategies: { id: ImageCompressStrategy; label: string; hint: string }[] = [
    { id: 'auto', label: 'Otomatis', hint: 'Format dipilih berdasarkan jenis file asal.' },
    { id: 'sharp-png', label: 'PNG Tajam', hint: 'Ideal untuk screenshot, dokumen, dan tampilan aplikasi. Teks tetap tajam tanpa artefak JPG.' },
    { id: 'lossless-png', label: 'PNG Asli (Lossless)', hint: 'Pertahankan detail tanpa mengurangi jumlah warna.' },
    { id: 'sharp-webp', label: 'WebP Tajam', hint: 'Ukuran lebih kecil, dengan prioritas pada detail warna.' },
    { id: 'lossless-webp', label: 'WebP Asli (Lossless)', hint: 'Kompres tanpa mengurangi detail gambar.' },
    { id: 'mozjpeg', label: 'JPG (MozJPEG)', hint: 'Cocok untuk foto kamera. Aktifkan mode 4:4:4 di bawah jika ada teks berwarna.' },
  ];

  const targets = [
    { label: 'Tanpa batas', bytes: 0 },
    { label: 'Maks. 100 KB', bytes: 102400 },
    { label: 'Maks. 200 KB', bytes: 204800 },
    { label: 'Maks. 500 KB', bytes: 512000 },
  ];

  let mode = $state<ImageMode>('compress');
  let dragOver = $state(false);
  let busy = $state(false);
  let statusText = $state('Pilih gambar untuk mulai.');
  let statusError = $state(false);
  let fileInputEl: HTMLInputElement | undefined = $state();

  let source = $state<LoadedImage | null>(null);
  let output = $state<ProcessedOutput | null>(null);

  // Compress settings
  let strategy = $state<ImageCompressStrategy>('auto');
  let targetBytes = $state(0);
  let quality = $state(82);
  let sharpChroma = $state(true);
  let pngColors = $state(256);
  let allowDownscale = $state(false);

  // Resize settings
  let resizeKind = $state<'pixels' | 'percent'>('pixels');
  let resizeWidth = $state(1200);
  let resizeHeight = $state(800);
  let resizePercent = $state(50);
  let lockAspect = $state(true);
  let resizeFormat = $state<ImageOutputFormat | 'original'>('original');
  let resizeQuality = $state(85);

  // Convert settings
  let convertFormat = $state<ImageOutputFormat>('image/webp');
  let convertQuality = $state(85);
  let convertLossless = $state(false);
  let convertSharpChroma = $state(true);

  let jobCounter = 0;
  let loadId = 0;

  const activeStrategyInfo = $derived(strategies.find((s) => s.id === strategy) ?? strategies[0]);
  const savings = $derived(
    source && output ? fmtSavings(source.file.size, output.size) : null
  );
  const effectiveAutoUsesQuality = $derived(
    strategy === 'mozjpeg' ||
      strategy === 'sharp-webp' ||
      (strategy === 'auto' && source?.file.type !== 'image/png' && source?.file.type !== 'image/gif')
  );
  const effectiveAutoUsesChroma = $derived(
    strategy === 'mozjpeg' ||
      (strategy === 'auto' && source?.file.type === 'image/jpeg')
  );

  function cleanupOutputUrl() {
    if (output?.url) URL.revokeObjectURL(output.url);
  }

  function cleanupSourceUrl() {
    if (source?.url) URL.revokeObjectURL(source.url);
  }

  onDestroy(() => {
    jobCounter++;
    loadId++;
    cleanupOutputUrl();
    cleanupSourceUrl();
  });

  async function loadFile(file: File) {
    if (!file.type.startsWith('image/')) {
      statusText = 'File ini bukan gambar yang didukung.';
      statusError = true;
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      statusText = 'Maksimal ukuran gambar 50 MB.';
      statusError = true;
      return;
    }

    statusError = false;
    const id = ++loadId;
    invalidate();
    statusText = 'Membaca gambar...';
    const url = URL.createObjectURL(file);

    try {
      const buffer = await file.arrayBuffer();

      const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => reject(new Error('Gambar tidak bisa dibuka. Coba JPG, PNG, atau WEBP.'));
        img.src = url;
      });

      if (id !== loadId) return URL.revokeObjectURL(url);
      cleanupSourceUrl();
      cleanupOutputUrl();
      output = null;
      source = { file, buffer, url, width: dims.width, height: dims.height };
      resizeWidth = dims.width;
      resizeHeight = dims.height;
      statusText = '';
    } catch (err) {
      URL.revokeObjectURL(url);
      if (id !== loadId) return;
      statusError = true;
      statusText = err instanceof Error ? err.message : 'Gagal membaca gambar.';
    }
  }

  function invalidate() {
    jobCounter++;
    busy = false;
    cleanupOutputUrl();
    output = null;
    statusText = '';
    statusError = false;
  }

  function resetImage() {
    loadId++;
    invalidate();
    cleanupSourceUrl();
    source = null;
  }

  async function runProcess() {
    if (!source) return;
    const myJob = ++jobCounter;
    busy = true;
    statusError = false;
    statusText = 'Memproses gambar...';

    try {
      let width = source.width;
      let height = source.height;
      if (mode === 'resize') {
        if (resizeKind === 'percent') {
          const p = Math.max(1, resizePercent || 100) / 100;
          width = Math.max(1, Math.round(source.width * p));
          height = Math.max(1, Math.round(source.height * p));
        } else {
          width = Math.max(1, Math.round(resizeWidth || source.width));
          height = Math.max(1, Math.round(resizeHeight || source.height));
        }
      }

      const res = await processImageInWorker(
        {
          buffer: source.buffer,
          mimeType: source.file.type,
          mode,
          strategy,
          quality: mode === 'compress' ? quality : mode === 'resize' ? resizeQuality : convertQuality,
          sharpChroma: mode === 'convert' ? convertSharpChroma : sharpChroma,
          pngColors,
          targetBytes,
          allowDownscale,
          width,
          height,
          outputFormat: mode === 'resize' ? resizeFormat : convertFormat,
          lossless: convertLossless,
        },
        (msg) => {
          if (myJob === jobCounter) statusText = msg;
        }
      );

      if (myJob !== jobCounter) return;

      const original = mode === 'compress' && strategy === 'auto' && res.buffer.byteLength >= source.file.size;
      const outBlob = original ? source.file : new Blob([res.buffer], { type: res.mimeType });
      const outUrl = URL.createObjectURL(outBlob);
      cleanupOutputUrl();
      output = {
        url: outUrl,
        size: outBlob.size,
        original,
        fileName: original ? source.file.name : `${stripExt(source.file.name)}-${mode}.${res.ext}`,
        meta: original ? {
          width: source.width, height: source.height, engineUsed: 'File asli',
          ext: source.file.type.split('/')[1] || 'gambar'
        } : res,
      };

      if (original) {
        statusText = targetBytes && source.file.size > targetBytes
          ? 'Target belum tercapai. Hasil kompresi tidak lebih kecil, jadi file asli dipertahankan.'
          : 'Hasil kompresi tidak lebih kecil. File asli dipertahankan.';
      } else if (mode === 'compress' && targetBytes && res.targetMissed) {
        statusText = `Target ${fmtBytes(targetBytes)} belum tercapai. Ukuran hasil: ${fmtBytes(outBlob.size)}.`;
      } else if (mode === 'compress' && outBlob.size >= source.file.size) {
        statusText = 'Hasil tidak lebih kecil dari file asli. Coba mode kompresi lain.';
      } else {
        statusText = 'Selesai. Periksa hasil dengan Zoom 2x.';
      }
    } catch (err) {
      if (myJob !== jobCounter) return;
      statusError = true;
      statusText = err instanceof Error ? err.message : 'Gagal memproses gambar.';
    } finally {
      if (myJob === jobCounter) busy = false;
    }
  }

  function onWidthInput(val: number) {
    resizeWidth = val;
    if (lockAspect && source && val > 0) {
      resizeHeight = Math.max(1, Math.round((val * source.height) / source.width));
    }
    invalidate();
  }

  function onHeightInput(val: number) {
    resizeHeight = val;
    if (lockAspect && source && val > 0) {
      resizeWidth = Math.max(1, Math.round((val * source.width) / source.height));
    }
    invalidate();
  }

  function onFileInput(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (f) loadFile(f);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragOver = false;
    const f = e.dataTransfer?.files?.[0];
    if (f) loadFile(f);
  }

  function onPaste(e: ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          loadFile(file);
          break;
        }
      }
    }
  }

  function switchMode(next: ImageMode) {
    if (mode === next) return;
    mode = next;
    if (source) invalidate();
  }
</script>

<svelte:window onpaste={onPaste} />

<Tools items={modes} current={mode} select={switchMode} title={modeCopy[mode].title} />
<div class="work" class:editing={Boolean(source)}>
  {#if source}<h1>{modeCopy[mode].title}</h1>{/if}
  <div class="workspace">
  <section
    class="drop"
    class:clickable={!source}
    class:filled={Boolean(source)}
    class:drag={dragOver}
    ondragover={(e) => {
      e.preventDefault();
      dragOver = true;
    }}
    ondragleave={() => (dragOver = false)}
    ondrop={onDrop}
    aria-label="Area unggah gambar"
  >
    <input bind:this={fileInputEl} type="file" accept="image/*" hidden onchange={onFileInput} />

    {#if !source}
      <Picker image={true} title={modeCopy[mode].title} desc={modeCopy[mode].desc}
        pick={() => fileInputEl?.click()} error={statusError} message={statusText} />
    {:else}
      <ComparePreview
        beforeUrl={source.url}
        afterUrl={output && !output.original ? output.url : null}
        fileName={source.file.name}
        dimensions={`${source.width} x ${source.height} px (${fmtBytes(source.file.size)})`}
        onReplace={() => fileInputEl?.click()}
      />
    {/if}
  </section>

  {#if source}
  <aside class="side">
    {#if !output}
    <fieldset disabled={busy}>
    {#if mode === 'compress'}
      <h3>Pengaturan kompresi</h3>

      <div class="field">
        <label for="strategy">Mode kompresi</label>
        <select id="strategy" bind:value={strategy} onchange={invalidate}>
          {#each strategies as s}<option value={s.id}>{s.label}</option>{/each}
        </select>
        <div class="help">{activeStrategyInfo.hint}</div>
      </div>

      <div class="field">
        <div class="field-label"><span>Batas ukuran file</span></div>
        <div class="chips">
          {#each targets as t}
            <button
              type="button"
              class="chip"
              aria-pressed={targetBytes === t.bytes} class:active={targetBytes === t.bytes}
              onclick={() => {
                targetBytes = t.bytes;
                invalidate();
              }}
            >
              {t.label}
            </button>
          {/each}
        </div>
      </div>

      {#if strategy === 'sharp-png' || (strategy === 'auto' && source?.file.type === 'image/png')}
        {#if targetBytes === 0}
          <div class="field">
            <div class="field-label">
              <span>Jumlah warna PNG</span>
              <span class="field-value">{pngColors} warna</span>
            </div>
            <div class="chips-row">
              {#each [256, 128, 64] as c}
                <button
                  type="button"
                  class="chip"
                  aria-pressed={pngColors === c} class:active={pngColors === c}
                  onclick={() => {
                    pngColors = c;
                    invalidate();
                  }}
                >
                  {c} warna
                </button>
              {/each}
            </div>
            <div class="help">Lebih sedikit warna bisa mengurangi detail.</div>
          </div>
        {/if}
      {/if}

      {#if effectiveAutoUsesQuality && targetBytes === 0}
        <div class="field">
          <label for="img-quality">
            <span>Kualitas</span>
            <span class="field-value">{quality}%</span>
          </label>
          <input
            id="img-quality"
            type="range"
            min="35"
            max="100"
            bind:value={quality}
            oninput={() => invalidate()}
          />
        </div>
      {/if}

      {#if effectiveAutoUsesChroma}
        <div class="field">
          <label class="check">
            <input
              type="checkbox"
              bind:checked={sharpChroma}
              onchange={() => invalidate()}
            />
            <span>Jaga ketajaman teks berwarna (mode JPG 4:4:4)</span>
          </label>
        </div>
      {/if}

      {#if targetBytes > 0}
        <div class="field">
          <label class="check">
            <input
              type="checkbox"
              bind:checked={allowDownscale}
              onchange={() => invalidate()}
            />
            <span>Izinkan mengecilkan resolusi jika target ukuran belum tercapai</span>
          </label>
        </div>
      {/if}
    {:else if mode === 'resize'}
      <h3>Dimensi gambar</h3>
      <div class="field">
        <label for="resize-kind">Ubah berdasarkan</label>
        <select id="resize-kind" bind:value={resizeKind} onchange={() => invalidate()}>
          <option value="pixels">Piksel</option>
          <option value="percent">Persentase</option>
        </select>
      </div>

      {#if resizeKind === 'pixels'}
        <div class="row">
          <div class="field">
            <label for="r-w">Lebar (px)</label>
            <input
              id="r-w"
              type="number"
              min="1"
              max="12000"
              value={resizeWidth}
              oninput={(e) => onWidthInput(Number(e.currentTarget.value))}
            />
          </div>
          <div class="field">
            <label for="r-h">Tinggi (px)</label>
            <input
              id="r-h"
              type="number"
              min="1"
              max="12000"
              value={resizeHeight}
              oninput={(e) => onHeightInput(Number(e.currentTarget.value))}
            />
          </div>
        </div>
        <label class="check">
          <input type="checkbox" bind:checked={lockAspect} />
          <span>Pertahankan rasio aspek</span>
        </label>
      {:else}
        <div class="field">
          <label for="r-pct">
            <span>Skala</span>
            <span class="field-value">{resizePercent}%</span>
          </label>
          <input
            id="r-pct"
            type="range"
            min="10"
            max="200"
            bind:value={resizePercent}
            oninput={() => invalidate()}
          />
        </div>
      {/if}

      <div class="field">
        <label for="r-fmt">Format keluaran</label>
        <select id="r-fmt" bind:value={resizeFormat} onchange={() => invalidate()}>
          <option value="original">Ikuti format asli</option>
          <option value="image/png">PNG (Lossless)</option>
          <option value="image/webp">WebP (Tajam)</option>
          <option value="image/jpeg">JPG (MozJPEG 4:4:4)</option>
        </select>
      </div>

      {#if resizeFormat !== 'image/png'}
        <div class="field">
          <label for="r-q">
            <span>Kualitas</span>
            <span class="field-value">{resizeQuality}%</span>
          </label>
          <input
            id="r-q"
            type="range"
            min="35"
            max="100"
            bind:value={resizeQuality}
            oninput={() => invalidate()}
          />
        </div>
      {/if}
    {:else}
      <h3>Format keluaran</h3>
      <div class="field">
        <label for="c-fmt">Konversi ke</label>
        <select id="c-fmt" bind:value={convertFormat} onchange={() => invalidate()}>
          <option value="image/webp">WebP (hemat dan tajam)</option>
          <option value="image/png">PNG (tajam untuk teks)</option>
          <option value="image/jpeg">JPG (cocok untuk foto)</option>
        </select>
        <div class="help">Area transparan pada JPG otomatis diisi warna putih.</div>
      </div>

      {#if convertFormat !== 'image/jpeg'}
        <div class="field">
          <label class="check">
            <input
              type="checkbox"
              bind:checked={convertLossless}
              onchange={() => invalidate()}
            />
            <span>Pertahankan detail (lossless)</span>
          </label>
        </div>
      {/if}

      {#if convertFormat === 'image/jpeg' || (!convertLossless && convertFormat !== 'image/png')}
        <div class="field">
          <label for="c-q">
            <span>Kualitas</span>
            <span class="field-value">{convertQuality}%</span>
          </label>
          <input
            id="c-q"
            type="range"
            min="35"
            max="100"
            bind:value={convertQuality}
            oninput={() => invalidate()}
          />
        </div>
      {/if}

      {#if convertFormat === 'image/jpeg'}
        <div class="field">
          <label class="check">
            <input
              type="checkbox"
              bind:checked={convertSharpChroma}
              onchange={() => invalidate()}
            />
            <span>Jaga ketajaman teks berwarna (mode JPG 4:4:4)</span>
          </label>
        </div>
      {/if}
    {/if}

    </fieldset>
      <button class="btn btn-full" disabled={busy} onclick={runProcess}>{busy ? 'Memproses...' : modeCopy[mode].title}</button>
    {/if}
    <div class="status" aria-live="polite" class:error={statusError}>
      {#if busy}
        <span class="spinner" aria-hidden="true"></span>
      {/if}
      <span>{statusText}</span>
    </div>

    {#if output && source && savings}
      <div class="result-box">
        <div class="result-head">
          <h4>Hasil siap diunduh</h4>
          <span class="engine-tag">{output.meta.engineUsed}</span>
        </div>
        <div class="result-sub num">
          {output.meta.width} x {output.meta.height} px, {output.meta.ext.toUpperCase()}{#if output.meta.qualityUsed !== undefined}, kualitas {output.meta.qualityUsed}%{/if}{#if output.meta.downscaled} (dimensi diperkecil){/if}
        </div>
        <div class="stats">
          <div class="stat">
            <small>Asli</small>
            <b>{fmtBytes(source.file.size)}</b>
          </div>
          <div class="stat">
            <small>Hasil</small>
            <b>{fmtBytes(output.size)}</b>
          </div>
          <div class="stat">
            <small>Selisih</small>
            <b class:saved={savings.saved}>{savings.pct}</b>
          </div>
        </div>
        <a class="download" href={output.url} download={output.fileName}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
            <path d="M12 4v12m0 0-5-5m5 5 5-5M4 18v2h16v-2" />
          </svg>
          <span>Unduh {output.original ? 'file asli' : output.meta.ext.toUpperCase()}</span>
        </a>
      </div>
      <button class="back" onclick={invalidate}>Ubah pengaturan</button>
    {/if}

    <button class="back" onclick={resetImage}>Mulai lagi</button>
  </aside>
  {/if}
  </div>
</div>
