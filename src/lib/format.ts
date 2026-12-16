export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}

export function fmtSavings(before: number, after: number) {
  const pct = before ? ((after - before) / before) * 100 : 0;
  return {
    pct: Math.abs(pct) < 0.05 ? '0%' : `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`,
    saved: after < before,
  };
}

export function stripExt(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

export function parseRangeGroups(text: string, total: number): number[][] {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('Masukkan rentang halaman, contoh: 1-3, 5');
  }
  return trimmed.split(',').map((part) => {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) {
      throw new Error('Format rentang halaman tidak valid. Contoh: 1-3, 5.');
    }
    const a = Number(match[1]);
    const b = Number(match[2] || a);
    if (a < 1 || b < a || b > total) {
      throw new Error(`Nomor halaman harus di antara 1 dan ${total}.`);
    }
    return Array.from({ length: b - a + 1 }, (_, i) => a + i - 1);
  });
}

export function parseUniquePages(text: string, total: number): number[] {
  return [...new Set(parseRangeGroups(text, total).flat())].sort((a, b) => a - b);
}
