import type { TrackOptions } from 'eyes-types';
import { describe, expect, it, vi } from 'vitest';
import { cleanTrackOptions } from '~/utils/clean-track-options';

const makeLogger = () => ({ info: vi.fn(), event: vi.fn(), warn: vi.fn() });

/** Options as plain JavaScript can pass them, past what the types allow. */
const untyped = (options: unknown): TrackOptions => options as TrackOptions;

describe('cleanTrackOptions', () => {
    it('keeps valid options exactly as they are', () => {
        const options: TrackOptions = {
            revenue: { amount: 49.99, currency: 'eur' },
            transactionId: ' order-1 ',
            checkoutId: `cs_live_${'a'.repeat(247)}`,
        };
        const logger = makeLogger();

        expect(cleanTrackOptions(options, logger)).toEqual(options);
        expect(logger.warn).not.toHaveBeenCalled();
    });

    it('keeps the bounds of the amount', () => {
        const logger = makeLogger();

        expect(cleanTrackOptions({ revenue: { amount: 0, currency: 'JPY' } }, logger)).toEqual({
            revenue: { amount: 0, currency: 'JPY' },
        });
        expect(
            cleanTrackOptions({ revenue: { amount: 1_000_000_000, currency: 'USD' } }, logger),
        ).toEqual({ revenue: { amount: 1_000_000_000, currency: 'USD' } });
        expect(logger.warn).not.toHaveBeenCalled();
    });

    it('passes no options through as none', () => {
        expect(cleanTrackOptions(undefined, makeLogger())).toEqual({});
    });

    it('drops a revenue the ingress does not accept and logs it', () => {
        const invalid = [
            { amount: '49.00', currency: 'EUR' },
            { amount: -1, currency: 'EUR' },
            { amount: 1_000_000_001, currency: 'EUR' },
            { amount: Number.NaN, currency: 'EUR' },
            { amount: Number.POSITIVE_INFINITY, currency: 'EUR' },
            { amount: 49, currency: 'EURO' },
            { amount: 49, currency: '€' },
            { amount: 49 },
            49,
            null,
        ];

        for (const revenue of invalid) {
            const logger = makeLogger();

            expect(cleanTrackOptions(untyped({ revenue }), logger)).toEqual({});
            expect(logger.warn).toHaveBeenCalledOnce();
        }
    });

    it('names the problem of a dropped revenue', () => {
        const logger = makeLogger();
        cleanTrackOptions(untyped({ revenue: { amount: 49, currency: 'EURO' } }), logger);
        cleanTrackOptions(untyped({ revenue: { amount: '49', currency: 'EUR' } }), logger);

        expect(logger.warn).toHaveBeenNthCalledWith(
            1,
            'Dropped revenue: currency must be a three-letter ISO 4217 code',
            { amount: 49, currency: 'EURO' },
        );
        expect(logger.warn).toHaveBeenNthCalledWith(
            2,
            'Dropped revenue: amount must be a number from 0 to 1000000000, in major units',
            { amount: '49', currency: 'EUR' },
        );
    });

    it('sends a whole number as a transaction id as its text', () => {
        const logger = makeLogger();

        expect(cleanTrackOptions(untyped({ transactionId: 1234 }), logger)).toEqual({
            transactionId: '1234',
        });
        expect(logger.warn).not.toHaveBeenCalled();
    });

    it('drops ids that are not strings of 1 to 255 characters, without cutting them', () => {
        const logger = makeLogger();
        const cleaned = cleanTrackOptions(
            untyped({
                revenue: { amount: 10, currency: 'EUR' },
                transactionId: 12.5,
                checkoutId: 'x'.repeat(256),
            }),
            logger,
        );

        expect(cleaned).toEqual({ revenue: { amount: 10, currency: 'EUR' } });
        expect(logger.warn).toHaveBeenCalledTimes(2);
        expect(logger.warn).toHaveBeenCalledWith(
            'Dropped transactionId: must be a string of 1 to 255 characters',
            12.5,
        );

        expect(cleanTrackOptions(untyped({ transactionId: '   ' }), makeLogger())).toEqual({});
        expect(
            cleanTrackOptions(untyped({ checkoutId: ` ${'x'.repeat(255)} ` }), makeLogger()),
        ).toEqual({ checkoutId: ` ${'x'.repeat(255)} ` });
    });

    it('drops options that are not an object', () => {
        const logger = makeLogger();

        expect(cleanTrackOptions(untyped('order-1'), logger)).toEqual({});
        expect(cleanTrackOptions(untyped(null), logger)).toEqual({});
        expect(logger.warn).toHaveBeenCalledTimes(2);
    });

    it('warns when revenue is among the props and not in the options', () => {
        for (const options of [undefined, {}, { transactionId: 'order-1' }]) {
            const logger = makeLogger();

            expect(cleanTrackOptions(options, logger, { plan: 'pro', revenue: 49 })).toEqual(
                options ?? {},
            );
            expect(logger.warn).toHaveBeenCalledTimes(1);
            expect(logger.warn).toHaveBeenCalledWith(
                expect.stringContaining('props.revenue counts as no revenue'),
            );
        }
    });

    it('does not warn about props when the options carry revenue or the props carry none', () => {
        const logger = makeLogger();
        const revenue = { amount: 49, currency: 'EUR' };

        cleanTrackOptions({ revenue }, logger, { plan: 'pro', revenue: 49 });
        cleanTrackOptions(undefined, logger, { plan: 'pro' });
        cleanTrackOptions({ revenue }, logger);
        cleanTrackOptions(undefined, logger);

        expect(logger.warn).not.toHaveBeenCalled();
    });

    it('ignores keys it does not know', () => {
        const logger = makeLogger();

        expect(cleanTrackOptions(untyped({ value: 49, transactionId: 'o-1' }), logger)).toEqual({
            transactionId: 'o-1',
        });
        expect(logger.warn).not.toHaveBeenCalled();
    });
});
