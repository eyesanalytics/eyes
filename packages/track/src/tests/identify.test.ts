import type { EyesEvent, IdentifyEvent } from 'eyes-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testEyesConfig } from '~/tests/helpers';

const readEyesId = (): string | null => {
    const match = document.cookie.match(/(?:^|; )eyes_id=([^;]+)/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
};

const noopPerformanceObserver = class {
    observe() {}
    disconnect() {}
};

type FetchCall = [string, { body: string }];

describe('identify', () => {
    let fetchSpy: ReturnType<typeof vi.fn>;

    const sentEvents = (): EyesEvent[] =>
        (fetchSpy.mock.calls as FetchCall[]).flatMap(
            ([, { body }]) => JSON.parse(body) as EyesEvent[],
        );

    const sentIdentifies = (): IdentifyEvent[] =>
        sentEvents().filter((event): event is IdentifyEvent => event.type === 'identify');

    const clearCookie = () => {
        // biome-ignore lint/suspicious/noDocumentCookie: We need to manipulate cookies in this test.
        document.cookie = 'eyes_id=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    };

    const setGlobalPrivacyControl = (value: boolean | undefined) => {
        Object.defineProperty(navigator, 'globalPrivacyControl', { value, configurable: true });
    };

    const setPrerendering = (value: boolean) => {
        Object.defineProperty(document, 'prerendering', { value, configurable: true });
    };

    beforeEach(() => {
        vi.resetModules();
        vi.useFakeTimers();

        fetchSpy = vi.fn().mockResolvedValue(new Response());
        vi.stubGlobal('fetch', fetchSpy);
        vi.stubGlobal('PerformanceObserver', noopPerformanceObserver);

        Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true });
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 Normal Browser');

        clearCookie();
        localStorage.clear();
        setGlobalPrivacyControl(undefined);
        setPrerendering(false);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        clearCookie();
        localStorage.clear();
        setGlobalPrivacyControl(undefined);
        setPrerendering(false);
    });

    const importModule = () => import('~/index.js');

    describe('with the cookie', () => {
        it('sends the user id and the eyes_id together', async () => {
            const { init, consent, identify, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            consent();
            identify({ id: 'u_1', email: 'ada@example.com' });
            await flush();

            expect(sentIdentifies()).toEqual([
                expect.objectContaining({
                    eyesId: readEyesId(),
                    userId: 'u_1',
                    traits: { id: 'u_1', email: 'ada@example.com' },
                }),
            ]);
        });

        it('puts the user id on every event that follows', async () => {
            const { init, consent, identify, track, page, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            consent();
            track('before');
            identify({ id: 'u_1' });
            track('after');
            page();
            await flush();

            const events = sentEvents();
            const named = (name: string) =>
                events.find(event => event.type === 'event' && event.name === name);

            expect(named('before')?.userId).toBeUndefined();
            expect(named('after')?.userId).toBe('u_1');
            expect(events.find(event => event.type === 'pageview')?.userId).toBe('u_1');
        });

        it('identifies without a user id', async () => {
            const { init, consent, identify, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            consent();
            identify({ email: 'ada@example.com' });
            track('after');
            await flush();

            const [identified] = sentIdentifies();
            expect(identified.eyesId).toBe(readEyesId());
            expect(identified.userId).toBeUndefined();
            expect(sentEvents().find(event => event.type === 'event')?.userId).toBeUndefined();
        });

        it('keeps the user id when a later call only adds details', async () => {
            const { init, consent, identify, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            consent();
            identify({ id: 'u_1' });
            identify({ name: 'Ada' });
            track('after');
            await flush();

            expect(sentIdentifies().at(-1)).toEqual(
                expect.objectContaining({
                    eyesId: readEyesId(),
                    userId: 'u_1',
                    traits: { id: 'u_1', name: 'Ada' },
                }),
            );
            expect(sentEvents().find(event => event.type === 'event')?.userId).toBe('u_1');
        });

        it('turns a numeric id into a string and trims it', async () => {
            const { init, consent, identify, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            consent();
            identify({ id: 42 as unknown as string });
            identify({ id: '  u_2  ' });
            await flush();

            expect(sentIdentifies().map(event => event.userId)).toEqual(['42', 'u_2']);
        });

        it('leaves out an id the ingress would refuse', async () => {
            const { init, consent, identify, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            consent();
            identify({ id: 'x'.repeat(256), name: 'Ada' });
            track('after');
            await flush();

            expect(sentIdentifies()[0].traits).toEqual({ name: 'Ada' });
            expect(sentEvents().find(event => event.type === 'event')?.userId).toBeUndefined();
        });

        it.each(['undefined', 'null', 'NaN', '[object Object]', 'true', 'false', ' undefined '])(
            'leaves out the placeholder id %j, which would make one visitor of everyone',
            async id => {
                const { init, consent, identify, track, flush } = await importModule();
                init(testEyesConfig({ autoPageview: false }));

                consent();
                identify({ id, name: 'Ada' });
                track('after');
                await flush();

                expect(sentIdentifies()[0].traits).toEqual({ name: 'Ada' });
                expect(sentEvents().every(event => event.userId === undefined)).toBe(true);
            },
        );

        it('sends nothing for a placeholder id without the cookie', async () => {
            const { init, identify, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: String(undefined) });
            track('after');
            await flush();

            expect(sentIdentifies()).toHaveLength(0);
            expect(sentEvents().find(event => event.type === 'event')?.userId).toBeUndefined();
        });

        it('keeps an id that only looks like a placeholder', async () => {
            const { init, identify, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'Null' });
            identify({ id: 0 as unknown as string });
            await flush();

            expect(sentIdentifies().map(event => event.userId)).toEqual(['Null', '0']);
        });

        it('ignores a call without an object of traits', async () => {
            const { init, consent, identify, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            consent();
            identify('u_1' as unknown as { id: string });
            identify(null as unknown as { id: string });
            await flush();

            expect(sentIdentifies()).toHaveLength(0);
        });
    });

    describe('without a user id, before consent', () => {
        it('sends nothing', async () => {
            const { init, identify, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ email: 'ada@example.com' });
            track('anonymous');
            await flush();

            expect(sentIdentifies()).toHaveLength(0);
            expect(sentEvents().map(event => event.type)).toEqual(['event']);
        });

        it('sends the held call once consent() sets the cookie', async () => {
            const { init, consent, identify, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ email: 'ada@example.com', name: 'Ada' });
            consent();
            track('after');
            await flush();

            const events = sentEvents();
            expect(events.map(event => event.type)).toEqual([
                'consent_granted',
                'identify',
                'event',
            ]);
            expect(sentIdentifies()[0]).toEqual(
                expect.objectContaining({
                    eyesId: readEyesId(),
                    traits: { email: 'ada@example.com', name: 'Ada' },
                }),
            );
            expect(events.every(event => event.userId === undefined)).toBe(true);
        });

        it('holds only the latest call', async () => {
            const { init, consent, identify, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ email: 'ada@example.com' });
            identify({ email: 'grace@example.com' });
            consent();
            await flush();

            expect(sentIdentifies().map(event => event.traits.email)).toEqual([
                'grace@example.com',
            ]);
        });
    });

    describe('with a user id, without the cookie', () => {
        it('sends the user id without a cookie, and none of the details', async () => {
            const { init, identify, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1', email: 'ada@example.com', name: 'Ada', plan: 'pro' });
            await flush();

            expect(readEyesId()).toBeNull();
            const [identified] = sentIdentifies();
            expect(identified.userId).toBe('u_1');
            expect(identified.eyesId).toBeUndefined();
            expect(identified.traits).toEqual({ id: 'u_1' });
            expect(JSON.stringify(sentEvents())).not.toContain('ada@example.com');
        });

        it('stores nothing in the browser', async () => {
            const { init, identify, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            await flush();

            expect(document.cookie).toBe('');
            expect(localStorage.length).toBe(0);
            expect(sessionStorage.length).toBe(0);
        });

        it('puts the user id on every event that follows', async () => {
            const { init, identify, track, page, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            track('after');
            page();
            await flush();

            const others = sentEvents().filter(event => event.type !== 'identify');
            expect(others).toHaveLength(2);
            expect(others.every(event => event.userId === 'u_1')).toBe(true);
            expect(others.every(event => event.eyesId === undefined)).toBe(true);
        });

        it('names the visitor again with the cookie once consent() sets it', async () => {
            const { init, consent, identify, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1', name: 'Ada' });
            consent();
            await flush();

            const identifies = sentIdentifies();
            expect(identifies).toHaveLength(2);
            expect(identifies[0].eyesId).toBeUndefined();
            expect(identifies[0].traits).toEqual({ id: 'u_1' });
            expect(identifies[1]).toEqual(
                expect.objectContaining({
                    eyesId: readEyesId(),
                    userId: 'u_1',
                    traits: { id: 'u_1', name: 'Ada' },
                }),
            );
        });

        it('keeps naming the user after a later call that only adds details', async () => {
            const { init, identify, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            identify({ name: 'Ada' });
            track('after');
            await flush();

            expect(readEyesId()).toBeNull();
            expect(sentIdentifies().at(-1)).toEqual(
                expect.objectContaining({ userId: 'u_1', traits: { id: 'u_1' } }),
            );
            expect(sentEvents().find(event => event.type === 'event')?.userId).toBe('u_1');
        });

        it('links the cookie to the user when consent() follows a call that only adds details', async () => {
            const { init, consent, identify, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            identify({ name: 'Ada' });
            consent();
            track('after');
            await flush();

            expect(sentIdentifies().at(-1)).toEqual(
                expect.objectContaining({
                    eyesId: readEyesId(),
                    userId: 'u_1',
                    traits: { id: 'u_1', name: 'Ada' },
                }),
            );
            expect(sentEvents().find(event => event.type === 'event')?.userId).toBe('u_1');
        });

        it('does not give the details of a call after reset() to the user who left', async () => {
            const { init, identify, reset, consent, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            reset();
            identify({ name: 'Grace' });
            consent();
            await flush();

            expect(sentIdentifies().at(-1)?.traits).toEqual({ name: 'Grace' });
            expect(sentIdentifies().at(-1)?.userId).toBeUndefined();
        });

        it('is dropped for a browser that sends Global Privacy Control', async () => {
            setGlobalPrivacyControl(true);
            const { init, identify, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            track('with_gpc');
            await flush();

            expect(sentIdentifies()).toHaveLength(0);
            expect(sentEvents().find(event => event.type === 'event')?.userId).toBeUndefined();
        });

        it('is dropped for a browser that opted out', async () => {
            localStorage.setItem('eyes_optout', '1');
            const { init, identify, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            await flush();

            expect(sentEvents()).toHaveLength(0);
        });

        it('is dropped after revokeConsent(), and the events carry no user id', async () => {
            const { init, identify, revokeConsent, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            revokeConsent();
            await flush();
            fetchSpy.mockClear();

            identify({ id: 'u_1' });
            track('after_revoke');
            await flush();

            expect(sentIdentifies()).toHaveLength(0);
            expect(sentEvents().find(event => event.type === 'event')?.userId).toBeUndefined();
        });

        it('works again once consent() is given after a withdrawal', async () => {
            const { init, consent, identify, revokeConsent, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            revokeConsent();
            consent();
            identify({ id: 'u_1' });
            await flush();

            expect(sentIdentifies()[0]).toEqual(
                expect.objectContaining({ eyesId: readEyesId(), userId: 'u_1' }),
            );
        });

        it('stays dropped on a site without consent whose visitor withdrew', async () => {
            localStorage.setItem('eyes_consent_revoked', '1');
            const { init, identify, flush } = await importModule();
            init(
                testEyesConfig({
                    autoPageview: false,
                    consentRequired: false,
                }),
            );

            identify({ id: 'u_1' });
            await flush();

            expect(sentIdentifies()).toHaveLength(0);
        });
    });

    describe('revokeConsent()', () => {
        it('takes the user id off the events that follow', async () => {
            const { init, consent, identify, revokeConsent, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            consent();
            identify({ id: 'u_1' });
            revokeConsent();
            track('after_revoke');
            await flush();

            const events = sentEvents();
            expect(events.find(event => event.type === 'consent_revoked')?.userId).toBeUndefined();
            expect(events.find(event => event.type === 'event')?.userId).toBeUndefined();
        });
    });

    describe('reset()', () => {
        it('takes the user id off the events that follow', async () => {
            const { init, identify, reset, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            track('Signed in');
            reset();
            track('Signed out');
            await flush();

            const events = sentEvents().filter(event => event.type === 'event');
            expect(events.map(event => event.userId)).toEqual(['u_1', undefined]);
        });

        it('keeps the cookie and starts a new visit', async () => {
            const { init, consent, identify, reset, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            consent();
            identify({ id: 'u_1' });
            track('Signed in');
            reset();
            track('Signed out');
            track('Still signed out');
            await flush();

            const [before, after, later] = sentEvents().filter(event => event.type === 'event');
            expect(readEyesId()).not.toBeNull();
            expect(after.eyesId).toBe(before.eyesId);
            expect(after.userId).toBeUndefined();
            expect(after.sessionId).not.toBe(before.sessionId);
            expect(after.pageLoadId).not.toBe(before.pageLoadId);
            expect(before.newVisit).toBeUndefined();
            expect(after.newVisit).toBe(true);
            expect(later).toMatchObject({
                sessionId: after.sessionId,
                pageLoadId: after.pageLoadId,
            });
            expect(later.newVisit).toBeUndefined();
        });

        it('files what the page reports on the visit of the user who leaves', async () => {
            const { init, identify, reset, page, flush } = await importModule();
            init(testEyesConfig());

            identify({ id: 'u_1' });
            await vi.advanceTimersByTimeAsync(2000);
            await flush();
            const pageview = sentEvents().find(event => event.type === 'pageview');
            fetchSpy.mockClear();

            reset();
            page();
            await flush();

            const [engagement, end, next, ...rest] = sentEvents();
            expect(engagement).toMatchObject({
                type: 'engagement',
                userId: 'u_1',
                sessionId: pageview?.sessionId,
                pageLoadId: pageview?.pageLoadId,
            });
            expect(engagement?.activeTime).toBeGreaterThan(0);
            expect(engagement?.newVisit).toBeUndefined();
            expect(engagement?.endsVisit).toBeUndefined();
            expect(end).toMatchObject({ type: 'engagement', endsVisit: true });
            expect(next).toMatchObject({ type: 'pageview', newVisit: true });
            expect(next?.userId).toBeUndefined();
            expect(next?.sessionId).not.toBe(pageview?.sessionId);
            expect(rest).toEqual([]);
        });

        it('tells the server that the visit ended, for the page load that follows', async () => {
            const { init, consent, identify, reset, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            consent();
            identify({ id: 'u_1' });
            track('Signed in');
            reset();
            await flush();

            const signedIn = sentEvents().find(event => event.type === 'event');
            const ends = sentEvents().filter(event => event.endsVisit);
            expect(ends).toHaveLength(1);
            expect(ends[0]).toMatchObject({
                type: 'engagement',
                userId: 'u_1',
                eyesId: signedIn?.eyesId,
                sessionId: signedIn?.sessionId,
                pageLoadId: signedIn?.pageLoadId,
            });
            expect(ends[0]?.activeTime).toBeUndefined();
            expect(ends[0]?.newVisit).toBeUndefined();
        });

        it('ends the visit of a user who has no cookie', async () => {
            const { init, identify, reset, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            track('Signed in');
            reset();
            await flush();

            const signedIn = sentEvents().find(event => event.type === 'event');
            const [end] = sentEvents().filter(event => event.endsVisit);
            expect(end).toMatchObject({ userId: 'u_1', sessionId: signedIn?.sessionId });
            expect(end?.eyesId).toBeUndefined();
        });

        it('leaves the visit alone when nobody was named', async () => {
            const { init, identify, reset, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            track('First');
            reset();
            identify({ email: 'ada@example.com' });
            reset();
            track('Second');
            await flush();

            const [first, second] = sentEvents();
            expect(second?.sessionId).toBe(first?.sessionId);
            expect(second?.pageLoadId).toBe(first?.pageLoadId);
            expect(second?.newVisit).toBeUndefined();
            expect(sentEvents().some(event => event.endsVisit)).toBe(false);
        });

        it('starts the new visit with the event that is sent, not one beforeSend dropped', async () => {
            const { init, identify, reset, track, flush } = await importModule();
            init(
                testEyesConfig({
                    autoPageview: false,
                    beforeSend: event =>
                        event.type === 'event' && event.name === 'Dropped' ? null : event,
                }),
            );

            identify({ id: 'u_1' });
            reset();
            track('Dropped');
            track('Kept');
            track('Later');
            await flush();

            const events = sentEvents().filter(event => event.type === 'event');
            expect(events.map(event => event.newVisit)).toEqual([true, undefined]);
        });

        it('drops an identify that was waiting for the cookie', async () => {
            const { init, identify, reset, consent, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ email: 'ada@example.com' });
            reset();
            consent();
            await flush();

            expect(sentIdentifies()).toHaveLength(0);
        });

        it('does not name the visitor again when consent() follows', async () => {
            const { init, identify, reset, consent, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            reset();
            consent();
            await flush();

            expect(sentIdentifies()).toHaveLength(1);
            expect(
                sentEvents().find(event => event.type === 'consent_granted')?.userId,
            ).toBeUndefined();
        });

        it('lets the next user be identified', async () => {
            const { init, identify, reset, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            reset();
            identify({ id: 'u_2' });
            track('Signed in');
            await flush();

            expect(sentIdentifies().map(event => event.userId)).toEqual(['u_1', 'u_2']);
            expect(sentEvents().find(event => event.type === 'event')?.userId).toBe('u_2');
        });

        it('starts the visit of the next user with their identify', async () => {
            const { init, identify, reset, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            reset();
            identify({ id: 'u_2' });
            track('Signed in');
            await flush();

            const [first, second] = sentIdentifies();
            const event = sentEvents().find(sent => sent.type === 'event');
            expect(first?.newVisit).toBeUndefined();
            expect(second?.newVisit).toBe(true);
            expect(second?.sessionId).not.toBe(first?.sessionId);
            expect(event?.sessionId).toBe(second?.sessionId);
            expect(event?.newVisit).toBeUndefined();
        });
    });

    describe('another user is identified without a reset()', () => {
        it('signs the first user out, so the next one gets a visit of their own', async () => {
            const { init, identify, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            track('As the first');
            identify({ id: 'u_2' });
            track('As the second');
            await flush();

            const [first, second] = sentIdentifies();
            const events = sentEvents().filter(event => event.type === 'event');
            expect(events.map(event => event.userId)).toEqual(['u_1', 'u_2']);
            expect(second?.newVisit).toBe(true);
            expect(second?.sessionId).not.toBe(first?.sessionId);
            expect(events[1]?.sessionId).toBe(second?.sessionId);
            expect(sentEvents().filter(event => event.endsVisit)).toMatchObject([
                { userId: 'u_1', sessionId: first?.sessionId },
            ]);
        });

        it('keeps the visit when the same user is identified again', async () => {
            const { init, identify, track, flush } = await importModule();
            init(testEyesConfig({ autoPageview: false }));

            identify({ id: 'u_1' });
            track('Before');
            identify({ id: 'u_1', name: 'Ada' });
            identify({ name: 'Ada Lovelace' });
            track('After');
            await flush();

            const sent = sentEvents();
            expect(new Set(sent.map(event => event.sessionId)).size).toBe(1);
            expect(sent.every(event => event.newVisit === undefined)).toBe(true);
            expect(sent.every(event => event.endsVisit === undefined)).toBe(true);
        });
    });

    describe('user known as the tracker starts', () => {
        it('puts the user id on the first pageview and sends the identify with it', async () => {
            // biome-ignore lint/suspicious/noDocumentCookie: We need to manipulate cookies in this test.
            document.cookie = 'eyes_id=returning; path=/';
            const { init } = await importModule();
            init(testEyesConfig({ user: { id: 'u_1', name: 'Ada' } }));

            const [request] = fetchSpy.mock.calls as FetchCall[];
            const events = JSON.parse(request[1].body) as EyesEvent[];

            expect(events.map(event => event.type)).toEqual(['pageview', 'identify']);
            expect(events.every(event => event.userId === 'u_1')).toBe(true);
            expect(events.every(event => event.eyesId === 'returning')).toBe(true);
            expect(sentIdentifies()[0].traits).toEqual({ id: 'u_1', name: 'Ada' });
        });

        it('sends no identify without a cookie, and the details once consent() sets it', async () => {
            const { init, consent, flush } = await importModule();
            init(testEyesConfig({ user: { id: 'u_1', name: 'Ada' } }));
            await flush();

            const events = sentEvents();
            expect(events.map(event => event.type)).toEqual(['pageview']);
            expect(events[0].userId).toBe('u_1');
            expect(JSON.stringify(events)).not.toContain('Ada');

            consent();
            await flush();

            expect(sentIdentifies()).toEqual([
                expect.objectContaining({
                    eyesId: readEyesId(),
                    userId: 'u_1',
                    traits: { id: 'u_1', name: 'Ada' },
                }),
            ]);
        });

        it('links a returning visitor with the cookie', async () => {
            // biome-ignore lint/suspicious/noDocumentCookie: We need to manipulate cookies in this test.
            document.cookie = 'eyes_id=returning; path=/';
            const { init } = await importModule();
            init(testEyesConfig({ user: { id: 'u_1' } }));

            const events = sentEvents();
            expect(events.map(event => event.type)).toEqual(['pageview', 'identify']);
            expect(events.every(event => event.eyesId === 'returning')).toBe(true);
            expect(events.every(event => event.userId === 'u_1')).toBe(true);
        });

        it('waits for consent() in a browser that sends Global Privacy Control', async () => {
            setGlobalPrivacyControl(true);
            const { init, consent, flush } = await importModule();
            init(testEyesConfig({ user: { id: 'u_1' } }));
            await flush();

            expect(sentIdentifies()).toHaveLength(0);
            expect(sentEvents().find(event => event.type === 'pageview')?.userId).toBeUndefined();

            consent();
            await flush();

            expect(sentIdentifies()[0]).toEqual(
                expect.objectContaining({ eyesId: readEyesId(), userId: 'u_1' }),
            );
        });

        it('sends the identify with the first custom event when there is no pageview', async () => {
            // biome-ignore lint/suspicious/noDocumentCookie: We need to manipulate cookies in this test.
            document.cookie = 'eyes_id=returning; path=/';
            const { init, track, flush } = await importModule();
            init(
                testEyesConfig({
                    autoPageview: false,
                    user: { id: 'u_1', name: 'Ada' },
                }),
            );
            await flush();
            expect(sentEvents()).toHaveLength(0);

            track('first');
            track('second');
            await flush();

            expect(sentEvents().map(event => event.type)).toEqual(['event', 'identify', 'event']);
        });

        it('sends no identify for a bare id without a cookie, and still puts it on the events', async () => {
            const { init, track, flush } = await importModule();
            init(testEyesConfig({ user: { id: 'u_1' } }));
            track('after');
            await flush();

            const events = sentEvents();
            expect(events.map(event => event.type)).toEqual(['pageview', 'event']);
            expect(events.every(event => event.userId === 'u_1')).toBe(true);
        });

        it('links a bare id to the cookie once consent() sets it', async () => {
            const { init, consent, flush } = await importModule();
            init(testEyesConfig({ user: { id: 'u_1' } }));
            consent();
            await flush();

            expect(sentIdentifies()).toEqual([
                expect.objectContaining({ eyesId: readEyesId(), userId: 'u_1' }),
            ]);
        });

        it('sends nothing from a prerendered page until it is shown', async () => {
            // biome-ignore lint/suspicious/noDocumentCookie: We need to manipulate cookies in this test.
            document.cookie = 'eyes_id=returning; path=/';
            setPrerendering(true);
            const { init, flush } = await importModule();
            init(
                testEyesConfig({
                    user: { id: 'u_1', name: 'Ada' },
                }),
            );
            await vi.advanceTimersByTimeAsync(10_000);
            await flush();

            expect(sentEvents()).toHaveLength(0);

            setPrerendering(false);
            document.dispatchEvent(new Event('prerenderingchange'));
            await flush();

            const types = sentEvents().map(event => event.type);
            expect(types.filter(type => type !== 'engagement')).toEqual(['pageview', 'identify']);
        });

        it('sends nothing for a browser that opted out', async () => {
            localStorage.setItem('eyes_optout', '1');
            const { init, flush } = await importModule();
            init(testEyesConfig({ user: { id: 'u_1' } }));
            await flush();

            expect(sentEvents()).toHaveLength(0);
        });
    });
});
