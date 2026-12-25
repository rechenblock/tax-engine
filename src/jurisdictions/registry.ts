import type { EngineSettings } from '../types.js';
import { germany } from './de/index.js';
import type { Jurisdiction } from './types.js';

/** All implemented jurisdictions, keyed by `EngineSettings.jurisdiction`. */
const JURISDICTIONS: Record<EngineSettings['jurisdiction'], Jurisdiction> = { DE: germany };

export function jurisdictionFor(settings: Pick<EngineSettings, 'jurisdiction'>): Jurisdiction {
  return JURISDICTIONS[settings.jurisdiction];
}
