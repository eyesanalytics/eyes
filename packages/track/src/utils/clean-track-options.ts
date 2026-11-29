import type { CustomEvent, Props, TrackOptions } from 'eyes-types';
import type { Logger } from '~/utils/logger';

// The limits of the ingress, which drops a value outside them and keeps the event
const MAX_AMOUNT = 1_000_000_000;
const MAX_ID_LENGTH = 255;
const CURRENCY = /^[A-Za-z]{3}$/;

const ID_FIELDS = ['transactionId', 'checkoutId'] as const;

/** The options as an event carries them. */
type CleanTrackOptions = Pick<CustomEvent, 'revenue' | 'transactionId' | 'checkoutId'>;

/** Why the ingress would drop a revenue value, or an empty string when it would keep it. */
const revenueProblem = (revenue: unknown): string => {
    const { amount, currency } =
        typeof revenue === 'object' && revenue !== null
            ? (revenue as Record<string, unknown>)
            : { amount: undefined, currency: undefined };

    if (
        typeof amount !== 'number' ||
        !Number.isFinite(amount) ||
        amount < 0 ||
        amount > MAX_AMOUNT
    ) {
        return `amount must be a number from 0 to ${MAX_AMOUNT}, in major units`;
    }

    if (typeof currency !== 'string' || !CURRENCY.test(currency.trim())) {
        return 'currency must be a three-letter ISO 4217 code';
    }

    return '';
};

/**
 * Bring the options of `track()` within the limits of the ingress before the event is queued. A
 * revenue without a finite amount from 0 to 1,000,000,000 or a three-letter currency is dropped,
 * and so is an id that is not a string of 1 to 255 characters (an id is never cut, since a cut id
 * names another payment). A whole number as `transactionId` is sent as its text. The event is sent either way. Valid values stay exactly as they are, and
 * each dropped value is logged in debug mode.
 *
 * A `revenue` among the props while the options carry none is logged too: a prop is stored as a
 * label and counts as no revenue, which is easy to miss coming from a tracker that reads it there.
 */
const cleanTrackOptions = (
    options: TrackOptions | undefined,
    logger: Logger,
    props?: Props,
): CleanTrackOptions => {
    if (props && 'revenue' in props && options?.revenue === undefined) {
        logger.warn(
            'props.revenue counts as no revenue. Pass track(name, props, { revenue: { amount, currency } })',
        );
    }

    if (options === undefined) return {};

    if (typeof options !== 'object' || options === null) {
        logger.warn('Dropped track() options: not an object', options);
        return {};
    }

    const clean: CleanTrackOptions = {};

    if (options.revenue !== undefined) {
        const problem = revenueProblem(options.revenue);
        if (problem) logger.warn(`Dropped revenue: ${problem}`, options.revenue);
        if (!problem) clean.revenue = options.revenue;
    }

    for (const field of ID_FIELDS) {
        const value: unknown = options[field];
        if (value === undefined) continue;

        // An order id is often a whole number: it is sent as its text
        const id = field === 'transactionId' && Number.isSafeInteger(value) ? String(value) : value;

        // The ingress trims an id before it measures it
        const length = typeof id === 'string' ? id.trim().length : 0;
        if (length < 1 || length > MAX_ID_LENGTH) {
            logger.warn(
                `Dropped ${field}: must be a string of 1 to ${MAX_ID_LENGTH} characters`,
                value,
            );
            continue;
        }

        clean[field] = id as string;
    }

    return clean;
};

export { cleanTrackOptions };
