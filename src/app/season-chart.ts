import { escapeHtml } from './format';

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function seasonChart(
  first: string, second: string,
  month: (index: number) => [number, number, string],
) {
  const bars = months.map((name, i) => {
    const [left, right, detail] = month(i);
    const label = name + ' · ' + escapeHtml(detail);
    return `<span tabindex="0" role="img" aria-label="${label}" title="${label}"><b>
      <i style="height:${100 * left}%"></i><i style="height:${100 * right}%"></i>
      </b>${name[0]}<em>${label}</em></span>`;
  }).join('');
  return `<div class="season-key"><span>${escapeHtml(first)}</span><span>${escapeHtml(second)}</span></div>
    <div class="season-profile">${bars}</div>`;
}
