const trim = (x: number, digits: number) => x.toFixed(digits).replace(/\.0+$/, '');

export function degrees(v: number): string {
  const amount = Math.abs(v);
  return (v < -0.0005 ? '−' : '') + trim(amount < 0.0005 ? 0 : amount, amount < 0.1 ? 3 : amount < 10 ? 2 : 1) + '°C';
}

export function money(v: number): string {
  const a = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (a < 1e-8) return '$0';
  if (a < 0.01) return `${sign}<$0.01`;
  if (a < 1) return `${sign}$${a.toFixed(2)}`;
  if (a < 10_000) return `${sign}$${Math.round(a).toLocaleString('en-US')}`;
  if (a < 1e6) return `${sign}$${trim(a / 1e3, a < 1e5 ? 1 : 0)}k`;
  if (a < 1e9) return `${sign}$${trim(a / 1e6, a < 1e7 ? 2 : 1)}M`;
  if (a < 1e12) return `${sign}$${trim(a / 1e9, a < 1e10 ? 2 : 1)}bn`;
  return `${sign}$${trim(a / 1e12, a < 1e13 ? 2 : 1)}tn`;
}

export function count(v: number): string {
  const a = Math.abs(v);
  if (a < 1e3) return v.toFixed(0);
  if (a < 1e6) return `${(v / 1e3).toFixed(a < 1e4 ? 1 : 0)}k`;
  if (a < 1e9) return `${(v / 1e6).toFixed(a < 1e7 ? 1 : 0)}M`;
  return `${(v / 1e9).toFixed(2)}bn`;
}

export function pct(v: number, digits = 0): string {
  const x = v * 100;
  if (digits === 0 && Math.abs(x) > 0 && Math.abs(x) < 0.5) return `${x < 0 ? '−' : ''}<1%`;
  return `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(digits)}%`;
}

export function times(v: number): string {
  return `×${v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US')}`;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);
}
