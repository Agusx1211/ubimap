import { COUNTRIES } from '../data/countries';
import { escapeHtml } from './format';

export const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

export function sliderFill(input: HTMLInputElement): void {
  const progress = (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min));
  input.style.setProperty('--progress', (progress * 100).toFixed(2) + '%');
}

export function setupSearch(modeled: Set<string>, onChoose: (iso: string) => void) {
  const input = $<HTMLInputElement>('#search');
  const matches = $('#matches');
  const normalize = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
  const countries = COUNTRIES.filter((c) => modeled.has(c.iso3)).sort((a, b) => a.name.localeCompare(b.name));
  const options = () => Array.from(matches.querySelectorAll<HTMLElement>('[role="option"]'));
  const close = () => {
    matches.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  const highlight = (i: number) => {
    const list = options();
    if (!list.length) return;
    const index = (i + list.length) % list.length;
    list.forEach((item, n) => item.setAttribute('aria-selected', String(n === index)));
    input.setAttribute('aria-activedescendant', list[index]!.id);
    list[index]!.scrollIntoView({ block: 'nearest' });
  };
  const show = () => {
    const q = normalize(input.value);
    const candidates = countries.filter((c) => normalize(c.name + ' ' + c.iso3).includes(q));
    const rank = (name: string, iso: string) => normalize(iso) === q ? 2 : normalize(name).startsWith(q) ? 1 : 0;
    candidates.sort((a, b) => rank(b.name, b.iso3) - rank(a.name, a.iso3));
    matches.innerHTML = candidates.slice(0, 9).map((c) =>
      `<div id="match-${c.iso3}" role="option" data-country="${c.iso3}">${escapeHtml(c.name)}<span>${c.iso3}</span></div>`,
    ).join('') || '<p>No matching country in this sample</p>';
    matches.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
    highlight(0);
  };
  const choose = (item: HTMLElement | null) => {
    if (!item?.dataset.country) return;
    close();
    input.value = '';
    input.blur();
    onChoose(item.dataset.country);
  };
  input.oninput = input.onfocus = show;
  input.onblur = close;
  input.onkeydown = (ev) => {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      input.value = '';
      input.blur();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      choose(matches.querySelector('[aria-selected="true"]'));
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const index = options().findIndex((item) => item.getAttribute('aria-selected') === 'true');
      highlight(index + (ev.key === 'ArrowDown' ? 1 : -1));
    }
  };
  matches.onpointerdown = (ev) => ev.preventDefault();
  matches.onclick = (ev) => choose((ev.target as Element).closest<HTMLElement>('[data-country]'));
}
