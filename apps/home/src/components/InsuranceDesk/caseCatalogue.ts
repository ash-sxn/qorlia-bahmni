import { syntheticCases } from './__fixtures__/syntheticCases';
import { CaseListResult, InsuranceCase } from './types';
import { validateCases } from './validateCases';

/**
 * Development builds show the labelled synthetic cases so the screens can be
 * reviewed. Production builds have no cases until real data is approved, except a
 * demo build made with QORLIA_SAMPLE_CONTENT=true, which shows them labelled.
 */
export const usesSyntheticCases =
  process.env.NODE_ENV !== 'production' ||
  process.env.QORLIA_SAMPLE_CONTENT === 'true';

// The check must stay inline. The bundler only drops the fixtures from a real
// hospital's build when the condition is literal, not a variable like the one above.
const availableCases: InsuranceCase[] =
  process.env.NODE_ENV !== 'production' ||
  process.env.QORLIA_SAMPLE_CONTENT === 'true'
    ? syntheticCases
    : [];

export const loadCases = (): CaseListResult => validateCases(availableCases);

/** True when there is at least one valid case, so the Home tile is worth showing. */
export const hasCases = (result: CaseListResult): boolean =>
  result.ok && result.cases.length > 0;
