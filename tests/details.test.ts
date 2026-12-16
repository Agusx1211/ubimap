import { describe, expect, it } from 'vitest';
import { navigateDetails, overview } from '../src/app/details';
import { locationFor, readLocation } from '../src/app/navigation';
import { metals } from '../src/data/metals';

describe('Opening and sharing report sections', () => {
  const request = navigateDetails(overview, { type: 'request', key: 'mine-output' });
  const here = { type: 'available', sections: ['mine-output', 'batteries'] } as const;
  const opened = navigateDetails(request, { ...here, sections: [...here.sections] });
  it('resolves a valid destination once the annual data are available', () => {
    expect(request).toEqual({ phase: 'pending', key: 'mine-output' });
    expect(opened).toEqual({ phase: 'open', key: 'mine-output' });
    expect(navigateDetails(opened, { ...here, sections: [...here.sections] })).toEqual(opened);
    expect(navigateDetails(opened, { type: 'leave' })).toEqual(overview);
    expect(navigateDetails(request, { type: 'available', sections: ['batteries'] })).toEqual(overview);
  });
  it('tracks the last section the reader opened and handles closing another', () => {
    const b = navigateDetails(opened, { type: 'toggle', key: 'batteries', opening: true });
    expect(b).toEqual({ phase: 'open', key: 'batteries' });
    expect(navigateDetails(b, { type: 'toggle', key: 'mine-output', opening: false })).toEqual(b);
    expect(navigateDetails(b, { type: 'toggle', key: 'batteries', opening: false })).toEqual(overview);
  });
  it('accepts a metal and section from a link and rejects unknown input', () => {
    const countries = new Set(['CHL']);
    const state = readLocation('#c=CHL&y=2036&detail=mine-output&metal=nickel', countries);
    expect(state.target).toEqual(request);
    expect(metals[state.metal]).toBe('Nickel');
    expect(readLocation(locationFor({ ...state, target: opened }), countries)).toEqual(state);
    const invalid = readLocation('#detail=%3Cscript%3E&metal=gold', countries);
    expect(invalid.target).toEqual(overview);
    expect(metals[invalid.metal]).toBe('Copper');
    expect(locationFor(invalid)).not.toMatch(/metal=|detail=/);
  });
});

