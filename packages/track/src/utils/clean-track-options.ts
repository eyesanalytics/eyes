import type { CustomEvent, Props, Revenue, RevenueItem, TrackOptions } from 'eyes-types';
import type { Logger } from '~/utils/logger';

// The limits of the ingress, which drops a value outside them and keeps the event
const MAX_AMOUNT = 1_000_000_000;
const MAX_ID_LENGTH = 255;
const MAX_ITEMS = 100;
const MAX_QUANTITY = 1_000_000;
const CURRENCY = /^[A-Za-z]{3}$/;

const ID_FIELDS = ['transactionId', 'checkoutId'] as const;

const AMOUNT_PROBLEM = `amount must be a number from 0 to ${MAX_AMOUNT}, in major units`;

/** The options as an event carries them. */
type CleanTrackOptions = Pick<CustomEvent, 'revenue' | 'transactionId' | 'checkoutId'>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null;

const isAmount = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_AMOUNT;

/** Whether a value is a string the ingress keeps as an id or a name: 1 to 255 characters once trimmed. */
const isText = (value: unknown): value is string =>
    typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= MAX_ID_LENGTH;

/** Why the ingress would drop an item, or an empty string when it would keep it. */
const itemProblem = (item: unknown): string => {
    if (!isRecord(item)) return 'must be an object';

    const { id, name, price, quantity } = item;
    if (id === undefined && name === undefined) return 'needs an id or a name';
    if (id !== undefined && !isText(id) && !Number.isSafeInteger(id)) {
        return `id must be a string of 1 to ${MAX_ID_LENGTH} characters`;
    }
    if (name !== undefined && !isText(name)) {
        return `name must be a string of 1 to ${MAX_ID_LENGTH} characters`;
    }
    if (!isAmount(price)) return `price must be a number from 0 to ${MAX_AMOUNT}, in major units`;
    if (
        quantity !== undefined &&
        (!Number.isSafeInteger(quantity) ||
            (quantity as number) < 1 ||
            (quantity as number) > MAX_QUANTITY)
    ) {
        return `quantity must be a whole number from 1 to ${MAX_QUANTITY}`;
    }

    return '';
};

/** Why the ingress would drop a list of items, or an empty string when it would keep it. */
const itemsProblem = (items: unknown): string => {
    if (!Array.isArray(items) || items.length < 1 || items.length > MAX_ITEMS) {
        return `must be a list of 1 to ${MAX_ITEMS} items`;
    }

    for (const [index, item] of items.entries()) {
        const problem = itemProblem(item);
        if (problem) return `item ${index} ${problem}`;
    }

    return '';
};

/** An item as it is sent: a whole number as its id becomes its text. */
const cleanItem = (item: RevenueItem): RevenueItem =>
    typeof item.id === 'number' ? { ...item, id: String(item.id) } : item;

/** The sum of the items, price times quantity, in major units. */
const itemsTotal = (items: RevenueItem[]): number =>
    items.reduce((total, item) => total + item.price * (item.quantity ?? 1), 0);

/**
 * The revenue as the ingress keeps it, or a problem when it would drop it. Items it would drop are
 * left out with a problem of their own, and the payment is kept when it still has an amount.
 */
const cleanRevenue = (revenue: unknown): { revenue?: Revenue; problems: string[] } => {
    if (!isRecord(revenue)) return { problems: [`Dropped revenue: ${AMOUNT_PROBLEM}`] };

    const { amount, currency, items } = revenue;
    const problems: string[] = [];

    const itemProblems = items === undefined ? '' : itemsProblem(items);
    if (itemProblems) problems.push(`Dropped revenue items: ${itemProblems}`);
    const kept =
        items === undefined || itemProblems ? undefined : (items as RevenueItem[]).map(cleanItem);

    const total = amount ?? (kept ? itemsTotal(kept) : undefined);
    if (!isAmount(total)) return { problems: [...problems, `Dropped revenue: ${AMOUNT_PROBLEM}`] };

    if (typeof currency !== 'string' || !CURRENCY.test(currency.trim())) {
        return {
            problems: [
                ...problems,
                'Dropped revenue: currency must be a three-letter ISO 4217 code',
            ],
        };
    }

    // Valid values stay exactly as they are: only a missing amount is filled in and dropped items left out
    const { items: _items, ...rest } = revenue as unknown as Revenue;
    return {
        revenue: { ...rest, amount: total, ...(kept ? { items: kept } : {}) },
        problems,
    };
};

/**
 * Bring the options of `track()` within the limits of the ingress before the event is queued. A
 * revenue without a finite amount from 0 to 1,000,000,000 or a three-letter currency is dropped,
 * and so is an id that is not a string of 1 to 255 characters (an id is never cut, since a cut id
 * names another payment). A whole number as `transactionId` or as an item's id is sent as its text.
 * A revenue without an amount takes the sum of its items. A list of items with one item the
 * ingress would not take is left out whole, since a split over part of them would credit the wrong
 * products. The event is sent either way. Valid values stay exactly as they are, and each dropped
 * value is logged in debug mode.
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
        const { revenue, problems } = cleanRevenue(options.revenue);
        for (const problem of problems) logger.warn(problem, options.revenue);
        if (revenue) clean.revenue = revenue;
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
