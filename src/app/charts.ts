/** Small hand-built SVG/HTML charts. Each returns markup plus a function that wires hover behaviour. */
import { escapeHtml, pct } from './format';

export interface Rendered {
  html: string;
  wire: (root: HTMLElement) => void;
}

export interface Part {
  label: string;
  value: number;
  color: string;
  /** Text shown in the value column. */
  display: string;
}

/** One 100% stacked bar with a legend that doubles as the table view. Non-positive parts are listed, not drawn. */
export function stackedBar(parts: Part[], shareLabel = true): string {
  const positive = parts.filter((p) => p.value > 0);
  const total = positive.reduce((s, p) => s + p.value, 0);
  if (!(total > 0)) return '<p class="muted small">Nothing to show yet.</p>';
  const segments = positive
    .map((p) => `<i style="flex:${(p.value / total).toFixed(5)} 1 0;background:${p.color}" title="${escapeHtml(p.label)}: ${escapeHtml(p.display)}"></i>`)
    .join('');
  const rows = parts
    .filter((p) => p.value !== 0)
    .sort((a, b) => b.value - a.value)
    .map(
      (p) =>
        `<tr><td><span class="sw" style="background:${p.value > 0 ? p.color : 'transparent'};${p.value > 0 ? '' : 'outline:1px solid var(--axis)'}"></span>${escapeHtml(p.label)}</td>` +
        `<td class="n">${escapeHtml(p.display)}</td>${shareLabel ? `<td class="n muted">${p.value > 0 ? escapeHtml(pct(p.value / total)) : ''}</td>` : ''}</tr>`,
    )
    .join('');
  return `<div class="stack" role="img" aria-label="Composition bar">${segments}</div><table class="legend">${rows}</table>`;
}

/** Magnitudes on one shared scale: a labelled row and a bar per item, largest first. Zero items are left out. */
export function barList(items: Array<{ label: string; value: number; display: string }>): string {
  const shown = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  if (shown.length === 0) return '<p class="muted small">Nothing to show yet.</p>';
  const max = Math.max(...shown.map((i) => i.value));
  return (
    `<div class="bars plain">` +
    shown
      .map((i) => `<span>${escapeHtml(i.label)}</span><span class="track"><span class="bar" style="width:${((i.value / max) * 100).toFixed(2)}%" title="${escapeHtml(i.label)}: ${escapeHtml(i.display)}"></span></span><span class="n">${escapeHtml(i.display)}</span>`)
      .join('') +
    `</div>`
  );
}

/** Diverging bars around zero: positive to the right, negative to the left, one shared scale. */
export function divergingBars(items: Array<{ label: string; value: number; display: string }>): string {
  const max = Math.max(...items.map((i) => Math.abs(i.value)), 1e-12);
  return (
    `<div class="bars">` +
    items
      .map((i) => {
        const w = (Math.abs(i.value) / max) * 50;
        const bar = i.value === 0 ? '' : `<span class="bar ${i.value > 0 ? 'pos' : 'neg'}" style="width:${w.toFixed(2)}%" title="${escapeHtml(i.label)}: ${escapeHtml(i.display)}"></span>`;
        return `<span>${escapeHtml(i.label)}</span><span class="track">${bar}</span><span class="n">${escapeHtml(i.display)}</span>`;
      })
      .join('') +
    `</div>`
  );
}
