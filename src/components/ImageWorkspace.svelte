<script lang="ts">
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
    meta: ImageProcessResult;
  }

  const modeCopy: Record<ImageMode, { title: string; desc: string }> = {
    compress: {
      title: 'Kompres gambar tanpa bikin teks blur',
      desc: 'Perkecil ukuran file sambil menjaga tepi teks tetap tajam. Cocok untuk screenshot, dokumen, dan foto.',
    },
    resize: {
      title: 'Ubah ukuran gambar',
      desc: 'Sesuaikan lebar dan tinggi gambar dalam piksel atau persentase secara rapi.',
    },
    convert: {
      title: 'Konversi format gambar',
      desc: 'Ubah format gambar ke WebP, PNG, atau JPG langsung di perangkat Anda.',
    },
  };

  const strategies: { id: ImageCompressStrategy; label: string; hint: string }[] = [
    { id: 'auto', label: 'Otomatis', hint: 'Otomatis pilih setelan terbaik: PNG untuk teks/screenshot, WebP untuk WebP, dan MozJPEG untuk foto.' },
    { id: 'sharp-png', label: 'PNG Tajam', hint: 'Ideal untuk screenshot, dokumen, dan tampilan aplikasi. Teks tetap tajam tanpa artefak JPG.' },
    { id: 'lossless-png', label: 'PNG Asli (Lossless)', hint: 'Piksel 100% identik dengan file asli tanpa penurunan kualitas sama sekali.' },
    { id: 'sharp-webp', label: 'WebP Tajam', hint: 'Ukuran file sangat hemat dengan pemrosesan warna rapi agar teks tidak meluber.' },
    { id: 'lossless-webp', label: 'WebP Asli (Lossless)', hint: '100% tanpa penurunan kualitas, biasanya lebih kecil daripada PNG.' },
    { id: 'mozjpeg', label: 'JPG (MozJPEG)', hint: 'Cocok untuk foto kamera. Aktifkan mode 4:4:4 di bawah jika ada teks berwarna.' },
  ];

  const targets = [
    { label: 'Manual', bytes: 0 },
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
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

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
    if (debounceTimer) clearTimeout(debounceTimer);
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
    statusText = 'Membaca gambar...';

    try {
      const buffer = await file.arrayBuffer();
      const url = URL.createObjectURL(file);
      const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => reject(new Error('Gambar tidak bisa dibuka. Coba JPG, PNG, atau WEBP.'));
        img.src = url;
      });

      cleanupSourceUrl();
      cleanupOutputUrl();
      output = null;
      source = { file, buffer, url, width: dims.width, height: dims.height };
      resizeWidth = dims.width;
      resizeHeight = dims.height;
      await runProcess();
    } catch (err) {
      statusError = true;
      statusText = err instanceof Error ? err.message : 'Gagal membaca gambar.';
    }
  }

  function scheduleProcess(delay = 140) {
    if (!source) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      runProcess();
    }, delay);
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

      const outBlob = new Blob([res.buffer], { type: res.mimeType });
      const outUrl = URL.createObjectURL(outBlob);
      cleanupOutputUrl();
      output = {
        url: outUrl,
        size: outBlob.size,
        fileName: `${stripExt(source.file.name)}-${mode}.${res.ext}`,
        meta: res,
      };

      if (mode === 'compress' && targetBytes && res.targetMissed) {
        statusText = `Target ${fmtBytes(targetBytes)} belum tercapai tanpa mengecilkan dimensi. Hasil paling tajam: ${fmtBytes(outBlob.size)}.`;
      } else if (mode === 'compress' && outBlob.size >= source.file.size) {
        statusText = 'File asli sudah sangat kecil. Coba pilihan WebP Tajam atau turunkan kualitas.';
      } else {
        statusText = 'Selesai. Cek ketajaman teks dengan tombol Zoom 2x di kiri, lalu unduh.';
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
    scheduleProcess(220);
  }

  function onHeightInput(val: number) {
    resizeHeight = val;
    if (lockAspect && source && val > 0) {
      resizeWidth = Math.max(1, Math.round((val * source.width) / source.height));
    }
    scheduleProcess(220);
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
    mode = next;
    if (source) scheduleProcess(20);
  }
</script>

<svelte:window onpaste={onPaste} />

<div class="intro">
  <h1>{modeCopy[mode].title}</h1>
  <p>{modeCopy[mode].desc}</p>
</div>

<div class="subtabs" role="tablist" aria-label="Mode gambar">
  <button type="button" class="subtab" class:active={mode === 'compress'} onclick={() => switchMode('compress')}>
    Kompres Anti-Blur
  </button>
  <button type="button" class="subtab" class:active={mode === 'resize'} onclick={() => switchMode('resize')}>
    Ubah Ukuran
  </button>
  <button type="button" class="subtab" class:active={mode === 'convert'} onclick={() => switchMode('convert')}>
    Konversi Format
  </button>
</div>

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
      <button type="button" class="drop-trigger" onclick={() => fileInputEl?.click()}>
        <div class="upload-inner">
          <div class="upload-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M12 16V4m0 0L7 9m5-5 5 5M4 16v4h16v-4" />
            </svg>
          </div>
          <h2>Tarik gambar ke sini, atau klik untuk memilih</h2>
          <p>Mendukung JPG, PNG, WebP, GIF (frame pertama), dan BMP hingga 50 MB.</p>
          <span class="btn">Pilih gambar</span>
          <div class="upload-note">Bisa juga langsung paste screenshot dengan Ctrl+V.</div>
        </div>
      </button>
    {:else}
      <ComparePreview
        beforeUrl={source.url}
        afterUrl={output?.url ?? null}
        fileName={source.file.name}
        dimensions={`${source.width} x ${source.height} px (${fmtBytes(source.file.size)})`}
        onReplace={() => fileInputEl?.click()}
      />
    {/if}
  </section>

  <aside class="side">
    {#if mode === 'compress'}
      <h3>Pengaturan kompresi</h3>

      <div class="field">
        <div class="field-label"><span>Mode kompresi</span></div>
        <div class="chips">
          {#each strategies as s}
            <button
              type="button"
              class="chip"
              class:active={strategy === s.id}
              onclick={() => {
                strategy = s.id;
                scheduleProcess(20);
              }}
            >
              {s.label}
            </button>
          {/each}
        </div>
        <div class="help">{activeStrategyInfo.hint}</div>
      </div>

      <div class="field">
        <div class="field-label"><span>Batas ukuran file</span></div>
        <div class="chips">
          {#each targets as t}
            <button
              type="button"
              class="chip"
              class:active={targetBytes === t.bytes}
              onclick={() => {
                targetBytes = t.bytes;
                scheduleProcess(20);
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
                  class:active={pngColors === c}
                  onclick={() => {
                    pngColors = c;
                    scheduleProcess(20);
                  }}
                >
                  {c} warna
                </button>
              {/each}
            </div>
            <div class="help">256 warna menjaga tepi teks dan ikon tetap bersih tanpa artefak JPG.</div>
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
            oninput={() => scheduleProcess(150)}
          />
        </div>
      {/if}

      {#if effectiveAutoUsesChroma}
        <div class="field">
          <label class="check">
            <input
              type="checkbox"
              bind:checked={sharpChroma}
              onchange={() => scheduleProcess(20)}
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
              onchange={() => scheduleProcess(20)}
            />
            <span>Izinkan mengecilkan resolusi jika target ukuran belum tercapai</span>
          </label>
        </div>
      {/if}
    {:else if mode === 'resize'}
      <h3>Dimensi gambar</h3>
      <div class="field">
        <label for="resize-kind">Ubah berdasarkan</label>
        <select id="resize-kind" bind:value={resizeKind} onchange={() => scheduleProcess(20)}>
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
            oninput={() => scheduleProcess(150)}
          />
        </div>
      {/if}

      <div class="field">
        <label for="r-fmt">Format keluaran</label>
        <select id="r-fmt" bind:value={resizeFormat} onchange={() => scheduleProcess(20)}>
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
            oninput={() => scheduleProcess(150)}
          />
        </div>
      {/if}
    {:else}
      <h3>Format keluaran</h3>
      <div class="field">
        <label for="c-fmt">Konversi ke</label>
        <select id="c-fmt" bind:value={convertFormat} onchange={() => scheduleProcess(20)}>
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
              onchange={() => scheduleProcess(20)}
            />
            <span>Mode Lossless 100% (piksel identik asli)</span>
          </label>
        </div>
      {/if}

      {#if !convertLossless && convertFormat !== 'image/png'}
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
            oninput={() => scheduleProcess(150)}
          />
        </div>
      {/if}

      {#if convertFormat === 'image/jpeg'}
        <div class="field">
          <label class="check">
            <input
              type="checkbox"
              bind:checked={convertSharpChroma}
              onchange={() => scheduleProcess(20)}
            />
            <span>Jaga ketajaman teks berwarna (mode JPG 4:4:4)</span>
          </label>
        </div>
      {/if}
    {/if}

    <div class="status" class:error={statusError}>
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
            <small>Hemat</small>
            <b class:saved={savings.saved}>{savings.pct}</b>
          </div>
        </div>
        <a class="download" href={output.url} download={output.fileName}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
            <path d="M12 4v12m0 0-5-5m5 5 5-5M4 18v2h16v-2" />
          </svg>
          <span>Unduh {output.fileName}</span>
        </a>
      </div>
    {/if}

    {#if source}
      <div style="margin-top:12px;">
        <button type="button" class="btn btn-full" disabled={busy} onclick={() => runProcess()}>
          {busy ? 'Memproses...' : 'Proses ulang'}
        </button>
      </div>
    {/if}
  </aside>
</div>
