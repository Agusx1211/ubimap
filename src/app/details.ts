/** A pending link can wait for an annual snapshot. After it opens, keep
 * its address without pulling the reader back on every year change. */
export type Target = { phase: 'overview' } | { phase: 'pending' | 'open'; key: string };
export type DetailEvent =
  | { type: 'request'; key: string | null }
  | { type: 'available'; sections: string[] }
  | { type: 'toggle'; key: string; opening: boolean }
  | { type: 'leave' };

export const overview: Target = { phase: 'overview' };

export function navigateDetails(state: Target, event: DetailEvent): Target {
  switch (event.type) {
    case 'request':
      return event.key && /^[a-z][a-z0-9-]{0,47}$/.test(event.key) ? { phase: 'pending', key: event.key } : overview;
    case 'available':
      return state.phase !== 'overview' && event.sections.includes(state.key) ? { phase: 'open', key: state.key } : overview;
    case 'toggle':
      if (event.opening) return { phase: 'open', key: event.key };
      return state.phase !== 'overview' && state.key === event.key ? overview : state;
    case 'leave': return overview;
  }
}

/** Build the menu from the sections present for this country and mode.
 * The native select also acts as a keyboard and mobile jump list. */
export function linkDetails(panel: HTMLElement, state: Target): Target {
  const marker = panel.querySelector<HTMLElement>('.panel-head .year-badge');
  if (!marker) return state;
  const items = Array.from(panel.querySelectorAll<HTMLDetailsElement>('details[data-section]'));
  const keys = items.map((item) => item.dataset.section!);
  const updated = navigateDetails(state, { type: 'available', sections: keys });
  const control = document.createElement('label');
  control.className = 'jump-to';
  control.title = 'Jump to a section';
  control.innerHTML = '<svg aria-hidden="true" viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6 4h10M6 9h10M6 14h10M2 4h.3M2 9h.3M2 14h.3"/></svg><span>Explore</span>';
  const select = document.createElement('select');
  select.id = 'jump-to';
  select.setAttribute('aria-label', control.title);
  select.add(new Option('Jump to a section', ''));
  select.options[0]!.disabled = true;
  items.forEach((item, i) => {
    const title = item.classList.contains('deposits') ? 'Annual deposits and fees' : item.querySelector('summary')?.textContent?.trim();
    if (title) select.add(new Option(title, keys[i]));
  });
  select.selectedIndex = 0;
  control.append(select);
  marker.before(control);
  if (state.phase === 'pending' && updated.phase === 'open') {
    const details = items[keys.indexOf(updated.key)]!;
    details.open = true;
    const heading = details.querySelector('summary')!;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start', inline: 'nearest' });
  }
  return updated;
}
