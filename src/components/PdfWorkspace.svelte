<script lang="ts">
  import { onDestroy } from 'svelte';
  import {
    compressPdfInWorker,
    mergePdfsInWorker,
    removePdfPagesInWorker,
    renderPdfInWorker,
    splitPdfInWorker,
    watermarkPdfInWorker,
  } from '../lib/pdfClient';
  import { fmtBytes, fmtSavings } from '../lib/format';
  import type { PdfCompressPreset, PdfTool } from '../lib/types';

  interface SelectedPdf {
    id: number;
    file: File;
  }

  interface OutputItem {
    name: string;
    url: string;
    size: number;
    mimeType: string;
  }

  const toolOrder: PdfTool[] = ['compress', 'merge', 'split', 'remove', 'watermark', 'render'];

  const toolMeta: Record<PdfTool, { label: string; title: string; desc: string; cta: string }> = {
    compress: {
      label: 'Kompres',
      title: 'Kompres PDF tanpa bikin teks blur',
      desc: 'Teks dan garis tetap asli (bisa diseleksi dan tetap tajam saat diperbesar). Hanya gambar di dalam PDF dan font yang dioptimalkan.',
      cta: 'Kompres PDF',
    },
    merge: {
      label: 'Gabungkan',
      title: 'Gabungkan beberapa PDF',
      desc: 'Satukan beberapa dokumen PDF sekaligus dan atur urutannya sebelum digabung.',
      cta: 'Gabungkan PDF',
    },
    split: {
      label: 'Pisahkan',
      title: 'Pisahkan halaman PDF',
      desc: 'Ambil rentang halaman tertentu dan simpan sebagai file PDF terpisah.',
      cta: 'Pisahkan PDF',
    },
    remove: {
      label: 'Hapus halaman',
      title: 'Hapus halaman PDF',
      desc: 'Buang halaman yang tidak diperlukan dan simpan sisa dokumennya.',
      cta: 'Hapus halaman',
    },
    watermark: {
      label: 'Watermark',
      title: 'Tambahkan watermark teks',
      desc: 'Beri cap teks pada setiap halaman PDF dengan warna, posisi, dan transparansi pilihan Anda.',
      cta: 'Terapkan watermark',
    },
    render: {
      label: 'PDF ke Gambar',
      title: 'Ubah halaman PDF ke gambar',
      desc: 'Ekspor halaman PDF menjadi gambar PNG atau JPG yang tajam hingga 300 DPI.',
      cta: 'Ekspor ke gambar',
    },
  };

  const compressPresets: {
    id: PdfCompressPreset;
    title: string;
    badge?: string;
    desc: string;
  }[] = [
    {
      id: 'balanced',
      title: 'Seimbang',
      badge: 'Rekomendasi',
      desc: 'Foto 150 DPI, hasil scan teks 300 DPI. Teks asli tetap tajam dan ukuran turun jauh.',
    },
    {
      id: 'sharp',
      title: 'Tajam (Siap cetak)',
      desc: 'Foto 250 DPI, hasil scan teks 300 DPI. Kualitas nyaris identik dengan dokumen asli.',
    },
    {
      id: 'extreme',
      title: 'Ekstrem (Ukuran terkecil)',
      desc: 'Foto 100 DPI, hasil scan 200 DPI. Teks asli tetap tajam dan bisa disalin.',
    },
    {
      id: 'structure',
      title: 'Optimasi struktur saja',
      desc: 'Cepat dan tanpa mengubah gambar sama sekali, hanya merapikan struktur file PDF.',
    },
  ];

  let activeTool = $state<PdfTool>('compress');
  let dragOver = $state(false);
  let busy = $state(false);
  let statusText = $state('Pilih file PDF untuk mulai.');
  let statusError = $state(false);
  let fileInputEl: HTMLInputElement | undefined = $state();

  let selected = $state<SelectedPdf[]>([]);
  let outputs = $state<OutputItem[]>([]);
  let engineUsed = $state('');
  let inputTotalBytes = $state(0);

  // Tool-specific settings
  let compressPreset = $state<PdfCompressPreset>('balanced');
  let pdfPassword = $state('');
  let splitRanges = $state('1-3, 5');
  let removeRanges = $state('');
  let wmText = $state('RAHASIA');
  let wmPosition = $state<'center' | 'top' | 'bottom'>('center');
  let wmColor = $state('#173b2b');
  let wmOpacity = $state(25);
  let wmDiagonal = $state(true);
  let renderFormat = $state<'png' | 'jpg'>('png');
  let renderDpi = $state(200);
  let renderFirstPage = $state('');
  let renderLastPage = $state('');

  let fileSeq = 0;
  let jobSeq = 0;

  const singleSavings = $derived(
    activeTool === 'compress' && outputs.length === 1 && inputTotalBytes > 0
      ? fmtSavings(inputTotalBytes, outputs[0].size)
      : null
  );

  function clearOutputs() {
    for (const item of outputs) URL.revokeObjectURL(item.url);
    outputs = [];
    engineUsed = '';
  }

  onDestroy(() => {
    clearOutputs();
  });

  function switchTool(next: PdfTool) {
    activeTool = next;
    jobSeq++;
    clearOutputs();
    statusError = false;
    if (next !== 'merge' && selected.length > 1) {
      selected = selected.slice(0, 1);
    }
    statusText = selected.length
      ? `${selected.length} PDF dipilih. Siap diproses.`
      : 'Pilih file PDF untuk mulai.';
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const pdfs = [...list].filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (!pdfs.length) {
      statusError = true;
      statusText = 'Pilih file PDF yang valid (.pdf).';
      return;
    }
    clearOutputs();
    statusError = false;
    if (activeTool === 'merge') {
      selected = [...selected, ...pdfs.map((file) => ({ id: ++fileSeq, file }))];
      statusText =
        selected.length < 2
          ? '1 PDF dipilih. Tambahkan minimal 1 PDF lagi.'
          : `${selected.length} PDF dipilih. Siap digabung.`;
    } else {
      selected = [{ id: ++fileSeq, file: pdfs[0] }];
      statusText = 'PDF dipilih. Siap diproses.';
    }
  }

  function moveFile(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= selected.length) return;
    const next = [...selected];
    [next[index], next[target]] = [next[target], next[index]];
    selected = next;
    clearOutputs();
  }

  function removeFile(id: number) {
    selected = selected.filter((item) => item.id !== id);
    clearOutputs();
    statusText = selected.length ? `${selected.length} PDF dipilih.` : 'Pilih file PDF untuk mulai.';
  }

  function onFileInput(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    addFiles(input.files);
    input.value = '';
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragOver = false;
    addFiles(e.dataTransfer?.files ?? null);
  }

  async function runTool() {
    if (!selected.length) {
      statusError = true;
      statusText = 'Pilih file PDF terlebih dahulu.';
      return;
    }

    const myJob = ++jobSeq;
    busy = true;
    statusError = false;
    clearOutputs();
    statusText = 'Menyiapkan dokumen...';

    try {
      const onProgress = (msg: string) => {
        if (myJob === jobSeq) statusText = msg;
      };

      inputTotalBytes = selected.reduce((sum, s) => sum + s.file.size, 0);
      let res;

      if (activeTool === 'compress') {
        const f = selected[0].file;
        res = await compressPdfInWorker(
          f.name,
          {
            buffer: await f.arrayBuffer(),
            preset: compressPreset,
            password: pdfPassword || undefined,
          },
          onProgress
        );
      } else if (activeTool === 'merge') {
        const items = await Promise.all(
          selected.map(async (s) => ({ name: s.file.name, buffer: await s.file.arrayBuffer() }))
        );
        res = await mergePdfsInWorker(items, onProgress);
      } else if (activeTool === 'split') {
        const f = selected[0].file;
        res = await splitPdfInWorker(f.name, await f.arrayBuffer(), splitRanges, onProgress);
      } else if (activeTool === 'remove') {
        const f = selected[0].file;
        res = await removePdfPagesInWorker(f.name, await f.arrayBuffer(), removeRanges, onProgress);
      } else if (activeTool === 'watermark') {
        const f = selected[0].file;
        res = await watermarkPdfInWorker(
          f.name,
          {
            buffer: await f.arrayBuffer(),
            text: wmText,
            position: wmPosition,
            color: wmColor,
            opacity: wmOpacity,
            diagonal: wmDiagonal,
          },
          onProgress
        );
      } else {
        const f = selected[0].file;
        res = await renderPdfInWorker(
          f.name,
          {
            buffer: await f.arrayBuffer(),
            format: renderFormat,
            dpi: renderDpi,
            firstPage: renderFirstPage ? Number(renderFirstPage) : undefined,
            lastPage: renderLastPage ? Number(renderLastPage) : undefined,
            password: pdfPassword || undefined,
          },
          onProgress
        );
      }

      if (myJob !== jobSeq) return;

      outputs = res.files.map((item) => {
        const blob = new Blob([item.bytes as BlobPart], { type: item.mimeType });
        return {
          name: item.name,
          url: URL.createObjectURL(blob),
          size: blob.size,
          mimeType: item.mimeType,
        };
      });
      engineUsed = res.engineUsed;

      if (activeTool === 'compress' && outputs.length === 1 && outputs[0].size >= inputTotalBytes) {
        statusText = 'Selesai. File asli sudah sangat ringkas; coba preset Ekstrem jika ingin ukuran lebih kecil.';
      } else {
        statusText = `Selesai. ${outputs.length} file hasil siap diunduh.`;
      }
    } catch (err) {
      if (myJob !== jobSeq) return;
      statusError = true;
      statusText = err instanceof Error ? err.message : 'Gagal memproses PDF.';
    } finally {
      if (myJob === jobSeq) busy = false;
    }
  }
</script>

<div class="intro">
  <h1>{toolMeta[activeTool].title}</h1>
  <p>{toolMeta[activeTool].desc}</p>
</div>

<div class="subtabs" role="tablist" aria-label="Mode PDF">
  {#each toolOrder as id}
    <button
      type="button"
      class="subtab"
      class:active={activeTool === id}
      onclick={() => switchTool(id)}
    >
      {toolMeta[id].label}
    </button>
  {/each}
</div>

<div class="workspace">
  <section
    class="drop"
    class:clickable={selected.length === 0}
    class:filled={selected.length > 0}
    class:drag={dragOver}
    ondragover={(e) => {
      e.preventDefault();
      dragOver = true;
    }}
    ondragleave={() => (dragOver = false)}
    ondrop={onDrop}
    aria-label="Area unggah PDF"
  >
    <input
      bind:this={fileInputEl}
      type="file"
      accept="application/pdf,.pdf"
      multiple={activeTool === 'merge'}
      hidden
      onchange={onFileInput}
    />

    {#if selected.length === 0}
      <button type="button" class="drop-trigger" onclick={() => fileInputEl?.click()}>
        <div class="upload-inner">
          <div class="upload-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path d="M14 2v6h6M12 18v-6m-3 3 3-3 3 3" />
            </svg>
          </div>
          <h2>{activeTool === 'merge' ? 'Pilih beberapa file PDF' : 'Tarik file PDF ke sini, atau klik untuk memilih'}</h2>
          <p>
            {activeTool === 'merge'
              ? 'Tambahkan file sekaligus atau satu per satu. Urutan bisa diatur sebelum digabung.'
              : 'Dokumen diproses langsung di browser Anda, aman untuk KTP, kontrak, slip gaji, atau laporan.'}
          </p>
          <span class="btn">Pilih PDF</span>
          <div class="upload-note">
            Mesin kompresi (sekitar 16 MB) hanya dimuat sekali saat pertama dipakai lalu disimpan di cache browser.
          </div>
        </div>
      </button>
    {:else}
      <div class="pdf-queue">
        <div class="queue-bar">
          <div class="queue-summary num">
            {selected.length} file, total {fmtBytes(selected.reduce((s, x) => s + x.file.size, 0))}
          </div>
          <div class="queue-actions">
            <button type="button" class="btn-ghost" onclick={() => fileInputEl?.click()}>
              {activeTool === 'merge' ? 'Tambah PDF' : 'Ganti PDF'}
            </button>
            {#if activeTool === 'merge'}
              <button
                type="button"
                class="btn-ghost"
                onclick={() => {
                  selected = [];
                  clearOutputs();
                  statusText = 'Pilih file PDF untuk mulai.';
                }}
              >
                Kosongkan
              </button>
            {/if}
          </div>
        </div>

        <ul class="file-items">
          {#each selected as item, idx (item.id)}
            <li class="file-item">
              <span class="file-idx num">{idx + 1}.</span>
              <div class="file-info">
                <div class="file-name">{item.file.name}</div>
                <div class="file-size num">{fmtBytes(item.file.size)}</div>
              </div>
              <div class="file-controls">
                {#if activeTool === 'merge'}
                  <button
                    type="button"
                    class="icon-btn"
                    disabled={idx === 0}
                    onclick={() => moveFile(idx, -1)}
                    title="Naikkan urutan"
                    aria-label="Naikkan urutan"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                      <path d="M18 15l-6-6-6 6" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    class="icon-btn"
                    disabled={idx === selected.length - 1}
                    onclick={() => moveFile(idx, 1)}
                    title="Turunkan urutan"
                    aria-label="Turunkan urutan"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                {/if}
                <button
                  type="button"
                  class="icon-btn"
                  onclick={() => removeFile(item.id)}
                  title="Hapus dari daftar"
                  aria-label="Hapus dari daftar"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </li>
          {/each}
        </ul>

        {#if activeTool === 'render' && outputs.length > 0}
          <div class="render-grid">
            {#each outputs as img}
              <a class="render-card" href={img.url} download={img.name}>
                <img src={img.url} alt={img.name} />
                <span class="num">{img.name} ({fmtBytes(img.size)})</span>
              </a>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </section>

  <aside class="side">
    <h3>Pengaturan {toolMeta[activeTool].label.toLowerCase()}</h3>

    {#if activeTool === 'compress'}
      <div class="preset-list">
        {#each compressPresets as p}
          <button
            type="button"
            class="preset-card"
            class:active={compressPreset === p.id}
            onclick={() => (compressPreset = p.id)}
          >
            <div class="preset-head">
              <span>{p.title}</span>
              {#if p.badge}
                <span class="preset-badge">{p.badge}</span>
              {/if}
            </div>
            <div class="preset-desc">{p.desc}</div>
          </button>
        {/each}
      </div>

      {#if compressPreset !== 'structure'}
        <div class="field">
          <label for="pdf-pass">Password PDF (opsional)</label>
          <input id="pdf-pass" type="password" bind:value={pdfPassword} placeholder="Kosongkan jika file tidak dikunci" />
        </div>
      {/if}
    {:else if activeTool === 'merge'}
      <div class="help">
        Gunakan tombol panah atas atau bawah di daftar sebelah kiri untuk mengatur urutan penggabungan.
      </div>
    {:else if activeTool === 'split'}
      <div class="field">
        <label for="split-ranges">Rentang halaman</label>
        <input id="split-ranges" type="text" bind:value={splitRanges} placeholder="1-3, 5, 8-10" />
        <div class="help">Setiap bagian yang dipisahkan koma akan disimpan menjadi 1 file PDF tersendiri.</div>
      </div>
    {:else if activeTool === 'remove'}
      <div class="field">
        <label for="remove-ranges">Halaman yang dihapus</label>
        <input id="remove-ranges" type="text" bind:value={removeRanges} placeholder="2, 5-7" />
        <div class="help">Halaman di luar daftar ini akan tetap dipertahankan utuh.</div>
      </div>
    {:else if activeTool === 'watermark'}
      <div class="field">
        <label for="wm-text">Teks watermark</label>
        <input id="wm-text" type="text" maxlength="100" bind:value={wmText} placeholder="Tulis watermark" />
      </div>
      <div class="field">
        <label for="wm-pos">Posisi</label>
        <select id="wm-pos" bind:value={wmPosition}>
          <option value="center">Tengah</option>
          <option value="top">Atas</option>
          <option value="bottom">Bawah</option>
        </select>
      </div>
      <div class="row">
        <div class="field">
          <label for="wm-color">Warna</label>
          <input id="wm-color" type="color" bind:value={wmColor} />
        </div>
        <div class="field">
          <label for="wm-op">
            <span>Opasitas</span>
            <span class="field-value">{wmOpacity}%</span>
          </label>
          <input id="wm-op" type="range" min="5" max="90" bind:value={wmOpacity} />
        </div>
      </div>
      <label class="check">
        <input type="checkbox" bind:checked={wmDiagonal} />
        <span>Miring diagonal</span>
      </label>
    {:else}
      <div class="row">
        <div class="field">
          <label for="rd-fmt">Format</label>
          <select id="rd-fmt" bind:value={renderFormat}>
            <option value="png">PNG (Tajam)</option>
            <option value="jpg">JPG (Hemat)</option>
          </select>
        </div>
        <div class="field">
          <label for="rd-dpi">Resolusi</label>
          <select id="rd-dpi" bind:value={renderDpi}>
            <option value={150}>150 DPI</option>
            <option value={200}>200 DPI</option>
            <option value={300}>300 DPI (Cetak)</option>
          </select>
        </div>
      </div>
      <div class="row">
        <div class="field">
          <label for="rd-first">Dari halaman</label>
          <input id="rd-first" type="number" min="1" bind:value={renderFirstPage} placeholder="1" />
        </div>
        <div class="field">
          <label for="rd-last">Sampai halaman</label>
          <input id="rd-last" type="number" min="1" bind:value={renderLastPage} placeholder="Akhir" />
        </div>
      </div>
      <div class="field">
        <label for="rd-pass">Password PDF (opsional)</label>
        <input id="rd-pass" type="password" bind:value={pdfPassword} placeholder="Kosongkan jika file tidak dikunci" />
      </div>
    {/if}

    <div style="margin-top:18px;">
      <button type="button" class="btn btn-full" disabled={busy || selected.length === 0} onclick={runTool}>
        {busy ? 'Memproses...' : toolMeta[activeTool].cta}
      </button>
    </div>

    <div class="status" class:error={statusError}>
      {#if busy}
        <span class="spinner" aria-hidden="true"></span>
      {/if}
      <span>{statusText}</span>
    </div>

    {#if outputs.length > 0}
      <div class="result-box">
        <div class="result-head">
          <h4>Hasil ({outputs.length} file)</h4>
          {#if engineUsed}
            <span class="engine-tag">{engineUsed}</span>
          {/if}
        </div>

        {#if singleSavings}
          <div class="stats">
            <div class="stat">
              <small>Asli</small>
              <b>{fmtBytes(inputTotalBytes)}</b>
            </div>
            <div class="stat">
              <small>Hasil</small>
              <b>{fmtBytes(outputs[0].size)}</b>
            </div>
            <div class="stat">
              <small>Hemat</small>
              <b class:saved={singleSavings.saved}>{singleSavings.pct}</b>
            </div>
          </div>
        {/if}

        <div class="download-list">
          {#each outputs as item}
            <a class="download" href={item.url} download={item.name}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
                <path d="M12 4v12m0 0-5-5m5 5 5-5M4 18v2h16v-2" />
              </svg>
              <span>Unduh {item.name} ({fmtBytes(item.size)})</span>
            </a>
          {/each}
        </div>
      </div>
    {/if}
  </aside>
</div>

<style>
  .pdf-queue {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 14px;
    text-align: left;
  }
  .queue-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--border);
  }
  .queue-summary {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-secondary);
  }
  .queue-actions {
    display: flex;
    gap: 8px;
  }
  .file-items {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .file-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    background: var(--surface-soft);
    border: 1px solid var(--border);
    border-radius: 7px;
  }
  .file-idx {
    font-size: 13.5px;
    font-weight: 700;
    color: var(--ink-muted);
    min-width: 24px;
  }
  .file-info {
    flex: 1;
    min-width: 0;
  }
  .file-name {
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .file-size {
    font-size: 13px;
    color: var(--ink-secondary);
    margin-top: 2px;
  }
  .file-controls {
    display: flex;
    gap: 6px;
  }
  .icon-btn {
    width: 32px;
    height: 32px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--ink);
    border-radius: 6px;
    cursor: pointer;
    display: grid;
    place-items: center;
  }
  .icon-btn:hover:not(:disabled) {
    border-color: var(--primary);
    background: var(--accent-soft);
  }
  .icon-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  .render-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 12px;
    margin-top: 8px;
  }
  .render-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border: 1px solid var(--border);
    border-radius: 7px;
    background: var(--surface-soft);
    text-decoration: none;
    color: var(--ink);
    font-size: 13px;
    font-weight: 500;
  }
  .render-card img {
    width: 100%;
    height: 180px;
    object-fit: contain;
    background: #ffffff;
    border: 1px solid var(--border);
    border-radius: 4px;
  }
</style>
