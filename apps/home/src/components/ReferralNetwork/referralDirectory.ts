import { syntheticReferrals } from './__fixtures__/syntheticReferrals';
import publishedDirectory from './directory/referrals.json';
import { DirectoryResult } from './types';
import { validateDirectory } from './validateDirectory';

/**
 * Development builds show the labelled synthetic examples so the screens can
 * be reviewed. Production builds show only the verified, published directory, except a
 * demo build made with QORLIA_SAMPLE_CONTENT=true, which shows them labelled.
 */
export const usesSyntheticReferrals =
  process.env.NODE_ENV !== 'production' ||
  process.env.QORLIA_SAMPLE_CONTENT === 'true';

// The check must stay inline. The bundler only drops the fixtures from a real
// hospital's build when the condition is literal, not a variable like the one above.
const directorySource: unknown =
  process.env.NODE_ENV !== 'production' ||
  process.env.QORLIA_SAMPLE_CONTENT === 'true'
    ? syntheticReferrals
    : publishedDirectory;

export const loadDirectory = (): DirectoryResult =>
  validateDirectory(directorySource);

/** True when there is at least one valid entry, so the Home tile is worth showing. */
export const hasReferralEntries = (result: DirectoryResult): boolean =>
  result.ok && result.entries.length > 0;
