import type { IdentifyTraits } from 'eyes-types';
import type { Logger } from '~/utils/logger';

// The limit of the ingress, which refuses every event that carries an id outside it
const MAX_ID_LENGTH = 255;

// What a missing user turns into when a page builds the id as text, as in String(user?.id). Such
// an id is the same for every visitor it is sent for, and would make one person of all of them.
const PLACEHOLDER_IDS: ReadonlySet<string> = new Set([
    'undefined',
    'null',
    'NaN',
    '[object Object]',
    'true',
    'false',
]);

/** The traits as the tracker keeps them: the id is text, whatever the site passed. */
type NamedTraits = Omit<IdentifyTraits, 'id'> & { id?: string };

/**
 * Check the traits of an identify call before they are kept. Anything that is not an object is
 * refused. The id rides on every event from then on, so it is brought within the limits of the
 * ingress here: trimmed, a number turned into a string, and left out when it is blank, too long
 * or a placeholder for a user who is not there. The other traits stay exactly as they are.
 */
const cleanTraits = (traits: unknown, logger: Logger): NamedTraits | null => {
    if (traits === null || typeof traits !== 'object' || Array.isArray(traits)) {
        logger.warn('identify() needs an object of traits, got', traits);
        return null;
    }

    const { id, ...rest } = traits as Record<string, unknown>;
    const text = typeof id === 'number' && Number.isFinite(id) ? String(id) : id;
    const clean = typeof text === 'string' ? text.trim() : '';

    if (PLACEHOLDER_IDS.has(clean)) {
        logger.warn('Dropped the identify id: it is a placeholder, not a user id', id);

        return rest as NamedTraits;
    }

    if (clean !== '' && clean.length <= MAX_ID_LENGTH) {
        return { ...rest, id: clean } as NamedTraits;
    }

    if (id !== undefined) {
        logger.warn(`Dropped the identify id: it must be 1 to ${MAX_ID_LENGTH} characters`, id);
    }

    return rest as NamedTraits;
};

export type { NamedTraits };
export { cleanTraits };
