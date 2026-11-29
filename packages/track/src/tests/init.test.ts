import type { EyesEvent } from 'eyes-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEST_SITE_ID, testEyesConfig } from '~/tests/helpers';

// We need to reset the singleton between tests, so we import via dynamic import
// after resetting modules each time.

const noopPerformanceObserver = class {
    observe() {}
    disconnect() {}
};

describe('init (integration)', () => {
    let fetchSpy: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.resetModules();
        vi.useFakeTimers();

        fetchSpy = vi.fn().mockResolvedValue(new Response());
        vi.stubGlobal('fetch', fetchSpy);
        vi.stubGlobal('PerformanceObserver', noopPerformanceObserver);

        // Not a bot
        Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true });
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 Normal Browser');
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    const importModule = () => import('~/index.js');

    it('returns a working API with track, page, flush, shutdown', async () => {
        const { init } = await importModule();
        const api = init(testEyesConfig());

        expect(api).toHaveProperty('track');
        expect(api).toHaveProperty('page');
        expect(api).toHaveProperty('flush');
        expect(api).toHaveProperty('shutdown');
        expect(typeof api.track).toBe('function');
        expect(typeof api.flush).toBe('function');

        await api.shutdown();
    });

    it('track → flush sends events via fetch', async () => {
        const { init } = await importModule();
        const api = init(
            testEyesConfig({ endpoint: 'https://analytics.test', autoPageview: false }),
        );

        api.track('Signup', { plan: 'pro' });
        await api.flush();

        expect(fetchSpy).toHaveBeenCalled();
        const [url, options] = fetchSpy.mock.calls[0];
        expect(url).toBe(`https://analytics.test/v1/events?site_id=${TEST_SITE_ID}`);

        const body: EyesEvent[] = JSON.parse(options.body);
        const signupEvent = body.find(event => event.name === 'Signup');
        expect(signupEvent).toBeDefined();
        expect(signupEvent?.type).toBe('event');
        expect(signupEvent?.props).toEqual({ plan: 'pro' });

        await api.shutdown();
    });

    it('sends track() and page() props within the limits of the ingress', async () => {
        const { init } = await importModule();
        const api = init(testEyesConfig({ autoPageview: false }));
        const props = { plan: 'pro', tags: ['a', 'b'], note: 'x'.repeat(2000) } as never;

        api.track('Signup', props);
        api.page(props);
        await api.flush();

        const body: EyesEvent[] = fetchSpy.mock.calls.flatMap(([, options]) =>
            JSON.parse(options.body),
        );
        const cleaned = { plan: 'pro', note: 'x'.repeat(1024) };
        expect(body.find(event => event.type === 'event')?.props).toEqual(cleaned);
        expect(body.find(event => event.type === 'pageview')?.props).toEqual(cleaned);

        await api.shutdown();
    });

    it('sends the revenue, transaction id and checkout id of track() on the event', async () => {
        const { init } = await importModule();
        const api = init(testEyesConfig({ autoPageview: false }));

        api.track(
            'Purchase',
            { plan: 'pro' },
            {
                revenue: { amount: 49.99, currency: 'EUR' },
                transactionId: 'order-1',
                checkoutId: 'cs_live_a1B2c3D4e5F6g7',
            },
        );
        api.track('Signup');
        await api.flush();

        const body: EyesEvent[] = JSON.parse(fetchSpy.mock.calls[0][1].body);
        expect(body[0]).toMatchObject({
            type: 'event',
            name: 'Purchase',
            props: { plan: 'pro' },
            revenue: { amount: 49.99, currency: 'EUR' },
            transactionId: 'order-1',
            checkoutId: 'cs_live_a1B2c3D4e5F6g7',
        });
        // Without options the event carries none of the keys
        expect(Object.keys(body[1] ?? {})).not.toContain('revenue');
        expect(Object.keys(body[1] ?? {})).not.toContain('transactionId');
        expect(Object.keys(body[1] ?? {})).not.toContain('checkoutId');

        await api.shutdown();
    });

    it('drops an invalid revenue and still sends the event', async () => {
        const { init } = await importModule();
        const api = init(testEyesConfig({ autoPageview: false }));

        api.track('Purchase', undefined, {
            revenue: { amount: '49.00', currency: 'EUR' } as never,
            transactionId: 'order-1',
        });
        await api.flush();

        const body: EyesEvent[] = JSON.parse(fetchSpy.mock.calls[0][1].body);
        expect(body).toHaveLength(1);
        expect(body[0]).toMatchObject({ name: 'Purchase', transactionId: 'order-1' });
        expect(body[0]).not.toHaveProperty('revenue');

        await api.shutdown();
    });

    it('warns in debug mode about revenue passed as a prop, and sends the event as it is', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'groupCollapsed').mockImplementation(() => {});
        const { init } = await importModule();
        const api = init(testEyesConfig({ autoPageview: false, debug: true }));

        api.track('Purchase', { plan: 'pro', revenue: 49 });
        await api.flush();

        const body: EyesEvent[] = JSON.parse(fetchSpy.mock.calls[0][1].body);
        expect(body[0]).toMatchObject({ name: 'Purchase', props: { plan: 'pro', revenue: 49 } });
        expect(body[0]).not.toHaveProperty('revenue');
        expect(warn.mock.calls.flat().join(' ')).toContain('props.revenue counts as no revenue');

        await api.shutdown();
        vi.restoreAllMocks();
    });

    it('stamps every event of a page load with one page load id', async () => {
        const { init } = await importModule();
        const api = init(testEyesConfig({ endpoint: 'https://analytics.test' }));

        api.track('Signup');
        await api.flush();

        const body: EyesEvent[] = fetchSpy.mock.calls.flatMap(([, options]) =>
            JSON.parse(options.body),
        );
        expect(body.map(event => event.type)).toEqual(['pageview', 'event']);
        expect(body[0]?.pageLoadId).toMatch(/^[0-9a-f-]{36}$/);
        expect(body[1]?.pageLoadId).toBe(body[0]?.pageLoadId);
        expect(Object.values({ ...sessionStorage })).not.toContain(body[0]?.pageLoadId);

        await api.shutdown();
    });

    it('calling init twice returns the same instance', async () => {
        const { init } = await importModule();

        const first = init(testEyesConfig({ autoPageview: false }));
        const second = init(testEyesConfig({ autoPageview: false }));

        // They should behave as the same tracker (shared queue)
        first.track('event-from-first');
        second.track('event-from-second');
        await first.flush();

        expect(fetchSpy).toHaveBeenCalled();
        const body: EyesEvent[] = JSON.parse(fetchSpy.mock.calls[0][1].body);
        const names = body.map(e => e.name);
        expect(names).toContain('event-from-first');
        expect(names).toContain('event-from-second');

        await first.shutdown();
    });

    it('beforeSend can modify events', async () => {
        const { init } = await importModule();
        const api = init(
            testEyesConfig({
                autoPageview: false,
                beforeSend: event => ({
                    ...event,
                    props: { ...event.props, injected: true },
                }),
            }),
        );

        api.track('Test');
        await api.flush();

        const body: EyesEvent[] = JSON.parse(fetchSpy.mock.calls[0][1].body);
        expect(body[0].props?.injected).toBe(true);

        await api.shutdown();
    });

    it('beforeSend returning null drops events', async () => {
        const { init } = await importModule();
        const api = init(
            testEyesConfig({
                autoPageview: false,
                beforeSend: () => null,
            }),
        );

        api.track('Dropped');
        await api.flush();

        // fetch should not be called because the queue is empty
        expect(fetchSpy).not.toHaveBeenCalled();

        await api.shutdown();
    });

    it('drops an event whose beforeSend throws instead of throwing to the caller', async () => {
        const { init } = await importModule();
        const api = init(
            testEyesConfig({
                autoPageview: false,
                beforeSend: () => {
                    throw new Error('beforeSend failed');
                },
            }),
        );

        expect(() => api.track('Signup')).not.toThrow();
        expect(() => api.page()).not.toThrow();
        await api.flush();

        expect(fetchSpy).not.toHaveBeenCalled();

        await api.shutdown();
    });

    it('keeps the host navigation working when beforeSend throws', async () => {
        const { init } = await importModule();
        const originalHref = location.href;
        let api: ReturnType<typeof init> | undefined;

        expect(() => {
            api = init(
                testEyesConfig({
                    beforeSend: () => {
                        throw new Error('beforeSend failed');
                    },
                }),
            );
        }).not.toThrow();
        expect(() => history.pushState(null, '', '/next-page')).not.toThrow();
        expect(location.pathname).toBe('/next-page');

        await api?.shutdown();
        history.replaceState(null, '', originalHref);
    });

    it('sends automatic pageviews when autoPageview is passed as undefined', async () => {
        const { init } = await importModule();
        const api = init(testEyesConfig({ autoPageview: undefined }));
        await api.flush();

        const events: EyesEvent[] = fetchSpy.mock.calls.flatMap(call => JSON.parse(call[1].body));
        expect(events.map(e => e.type)).toEqual(['pageview']);

        await api.shutdown();
    });

    it('flushes on the default interval when flushInterval is passed as undefined', async () => {
        const { init } = await importModule();
        const api = init(testEyesConfig({ autoPageview: false, flushInterval: undefined }));

        api.track('Queued');
        await vi.advanceTimersByTimeAsync(4999);
        expect(fetchSpy).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        expect(fetchSpy).toHaveBeenCalledOnce();

        await api.shutdown();
    });

    it('sends at most 50 events per request when maxBatchSize is larger', async () => {
        const { init } = await importModule();
        const api = init(testEyesConfig({ autoPageview: false, maxBatchSize: 100 }));

        for (let i = 0; i < 100; i++) api.track(`Event ${i}`);
        await api.flush();

        const batches: EyesEvent[][] = fetchSpy.mock.calls.map(call => JSON.parse(call[1].body));
        expect(batches.map(batch => batch.length)).toEqual([50, 50]);

        await api.shutdown();
    });

    it('shutdown flushes remaining events', async () => {
        const { init } = await importModule();
        const api = init(testEyesConfig({ autoPageview: false }));

        api.track('BeforeShutdown');
        await api.shutdown();

        expect(fetchSpy).toHaveBeenCalled();
        const body: EyesEvent[] = JSON.parse(fetchSpy.mock.calls[0][1].body);
        expect(body.some(e => e.name === 'BeforeShutdown')).toBe(true);
    });

    it('module-level track/page/flush work after init', async () => {
        const { init, track, flush, shutdown } = await importModule();
        init(testEyesConfig({ autoPageview: false }));

        track('ModuleLevel', { source: 'convenience' }, { checkoutId: 'checkout-1' });
        await flush();

        expect(fetchSpy).toHaveBeenCalled();
        const body: EyesEvent[] = JSON.parse(fetchSpy.mock.calls[0][1].body);
        expect(body.find(e => e.name === 'ModuleLevel')).toMatchObject({
            checkoutId: 'checkout-1',
        });

        await shutdown();
    });

    it('module-level functions send nothing before init', async () => {
        const { track, flush } = await importModule();

        // These should not throw
        track('NoInit');
        await flush();

        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('module-level track/page before init are sent once init runs', async () => {
        const { init, track, page, flush, shutdown } = await importModule();

        track(
            'BeforeInit',
            { step: 'mount' },
            { revenue: { amount: 12, currency: 'USD' }, transactionId: 'order-2' },
        );
        page({ section: 'thanks' });
        init(testEyesConfig({ autoPageview: false }));
        await flush();

        expect(fetchSpy).toHaveBeenCalled();
        const body: EyesEvent[] = JSON.parse(fetchSpy.mock.calls[0][1].body);
        expect(body.map(e => e.type)).toEqual(['event', 'pageview']);
        expect(body[0]).toMatchObject({
            name: 'BeforeInit',
            props: { step: 'mount' },
            revenue: { amount: 12, currency: 'USD' },
            transactionId: 'order-2',
        });
        expect(body[1].props).toEqual({ section: 'thanks' });

        await shutdown();
    });

    it('module-level calls before init land after the initial pageview', async () => {
        const { init, track, flush, shutdown } = await importModule();

        track('BeforeInit');
        init(testEyesConfig());
        await flush();

        const events: EyesEvent[] = fetchSpy.mock.calls.flatMap(call => JSON.parse(call[1].body));
        expect(events.map(e => e.type)).toEqual(['pageview', 'event']);

        await shutdown();
    });

    it('drops a queued page() without props that the automatic pageview already recorded', async () => {
        const { init, page, flush, shutdown } = await importModule();

        page();
        page({ section: 'thanks' });
        init(testEyesConfig());
        await flush();

        const events: EyesEvent[] = fetchSpy.mock.calls.flatMap(call => JSON.parse(call[1].body));
        expect(events.map(e => e.type)).toEqual(['pageview', 'pageview']);
        expect(events[0].props).toBeUndefined();
        expect(events[1].props).toEqual({ section: 'thanks' });

        await shutdown();
    });

    it('keeps a queued page() without props when autoPageview is off', async () => {
        const { init, page, flush, shutdown } = await importModule();

        page();
        init(testEyesConfig({ autoPageview: false }));
        await flush();

        const events: EyesEvent[] = fetchSpy.mock.calls.flatMap(call => JSON.parse(call[1].body));
        expect(events.map(e => e.type)).toEqual(['pageview']);

        await shutdown();
    });

    it('caps the calls queued before init', async () => {
        const { init, track, flush, shutdown } = await importModule();

        for (let i = 0; i < 150; i++) track(`Queued ${i}`);
        init(testEyesConfig({ autoPageview: false }));
        await flush();

        const events: EyesEvent[] = fetchSpy.mock.calls.flatMap(call => JSON.parse(call[1].body));
        expect(events).toHaveLength(100);
        expect(events[0].name).toBe('Queued 0');
        expect(events.at(-1)?.name).toBe('Queued 99');

        await shutdown();
    });

    it('shutdown allows re-init', async () => {
        const mod = await importModule();
        const api1 = mod.init(testEyesConfig({ autoPageview: false }));
        await api1.shutdown();

        fetchSpy.mockClear();

        const api2 = mod.init(testEyesConfig({ autoPageview: false }));
        api2.track('AfterReInit');
        await api2.flush();

        expect(fetchSpy).toHaveBeenCalled();
        const body: EyesEvent[] = JSON.parse(fetchSpy.mock.calls[0][1].body);
        expect(body.some(e => e.name === 'AfterReInit')).toBe(true);

        await api2.shutdown();
    });
});
