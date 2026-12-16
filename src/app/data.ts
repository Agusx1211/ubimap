import datasetUrl from '../../data/build/dataset.json?url';
import type { Dataset } from '../data/validate';
import type { GeoPoint } from '../model/inputs';

export type MapDataset = Dataset & { geo: Record<string, GeoPoint>; mapIds: Record<string, string> };

/** Serve the immutable data as assets so the worker and viewer can share the HTTP cache. */
export async function readData<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load map data (HTTP ${response.status}).`);
  return response.json();
}

export const loadDataset = () => readData<MapDataset>(datasetUrl);
