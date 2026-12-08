import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The queue is module state, so we reset modules and re-import per test.

const SITE_ID = '482910300';
const SCRIPT_URL = 'https://cdn.eyes.dev/v1/eyes.js';

const fakeEyes = () => ({
    init: vi.fn(),
    track: vi.fn(),
    page: vi.fn(),
    flush: vi.fn().mockResolvedValue(undefined),
    shutdown: vi.fn().mockResolvedValue(undefined),
    consent: vi.fn(),
    revokeConsent: vi.fn(),
    optOut: vi.fn(),
    optIn: vi.fn(),
    identify: vi.fn(),
    reset: vi.fn(),
});

const findScript = (): HTMLScriptElement | null =>
    document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_URL}"]`);

describe('EyesProvider', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.resetModules();
        Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        document.head.innerHTML = '';
        delete window.Eyes;
    });

    const importModule = () => import('~/index');

    it('sends a track() from a mount effect once the script has loaded', async () => {
        const { createEyes, EyesProvider } = await importModule();
        const { track } = createEyes();

        // biome-ignore lint/correctness/noComponentHookFactories: the module is re-imported per test, so the component closes over it
        const ThankYouPage = () => {
            useEffect(() => {
                track('Signup Completed', { plan: 'pro' });
            }, []);

            return null;
        };

        act(() => {
            root.render(
                <EyesProvider siteId={SITE_ID}>
                    <ThankYouPage />
                </EyesProvider>,
            );
        });

        // The child's effect ran before the provider appended the script tag
        expect(window.Eyes).toBeUndefined();
        const script = findScript();
        expect(script).not.toBeNull();

        const eyes = fakeEyes();
        window.Eyes = eyes;
        script?.dispatchEvent(new Event('load'));

        expect(eyes.init).toHaveBeenCalledWith(expect.objectContaining({ siteId: SITE_ID }));
        expect(eyes.track).toHaveBeenCalledExactlyOnceWith(
            'Signup Completed',
            { plan: 'pro' },
            undefined,
        );
        expect(eyes.init.mock.invocationCallOrder[0]).toBeLessThan(
            eyes.track.mock.invocationCallOrder[0],
        );
    });

    it('replays useEyes track and page calls in order', async () => {
        const { EyesProvider, useEyes } = await importModule();

        // biome-ignore lint/correctness/noComponentHookFactories: the module is re-imported per test, so the component closes over it
        const Page = () => {
            const { track, page } = useEyes();

            useEffect(() => {
                page({ section: 'thanks' });
                track('Payment Completed');
            }, [page, track]);

            return null;
        };

        act(() => {
            root.render(
                <EyesProvider siteId={SITE_ID}>
                    <Page />
                </EyesProvider>,
            );
        });

        const eyes = fakeEyes();
        window.Eyes = eyes;
        findScript()?.dispatchEvent(new Event('load'));

        expect(eyes.page).toHaveBeenCalledExactlyOnceWith({ section: 'thanks' });
        expect(eyes.track).toHaveBeenCalledExactlyOnceWith(
            'Payment Completed',
            undefined,
            undefined,
        );
        expect(eyes.page.mock.invocationCallOrder[0]).toBeLessThan(
            eyes.track.mock.invocationCallOrder[0],
        );
    });

    it('replays consent before identify, so the identify is not dropped', async () => {
        const { EyesProvider, useEyes } = await importModule();

        // biome-ignore lint/correctness/noComponentHookFactories: the module is re-imported per test, so the component closes over it
        const Page = () => {
            const { consent, identify } = useEyes();

            useEffect(() => {
                consent();
                identify({ id: 'usr_42', email: 'ada@example.com' });
            }, [consent, identify]);

            return null;
        };

        act(() => {
            root.render(
                <EyesProvider siteId={SITE_ID}>
                    <Page />
                </EyesProvider>,
            );
        });

        const eyes = fakeEyes();
        window.Eyes = eyes;
        findScript()?.dispatchEvent(new Event('load'));

        expect(eyes.consent).toHaveBeenCalledOnce();
        expect(eyes.identify).toHaveBeenCalledExactlyOnceWith({
            id: 'usr_42',
            email: 'ada@example.com',
        });
        expect(eyes.init.mock.invocationCallOrder[0]).toBeLessThan(
            eyes.consent.mock.invocationCallOrder[0],
        );
        expect(eyes.consent.mock.invocationCallOrder[0]).toBeLessThan(
            eyes.identify.mock.invocationCallOrder[0],
        );
    });

    it('revokes consent through the hook', async () => {
        const { EyesProvider, useEyes } = await importModule();
        const eyes = fakeEyes();
        window.Eyes = eyes;
        let revoke: () => void = () => {};

        // biome-ignore lint/correctness/noComponentHookFactories: the module is re-imported per test, so the component closes over it
        const Page = () => {
            revoke = useEyes().revokeConsent;

            return null;
        };

        act(() => {
            root.render(
                <EyesProvider siteId={SITE_ID}>
                    <Page />
                </EyesProvider>,
            );
        });
        revoke();

        expect(eyes.revokeConsent).toHaveBeenCalledOnce();
    });

    it('passes cookieDomain to init', async () => {
        const { EyesProvider } = await importModule();
        const eyes = fakeEyes();
        window.Eyes = eyes;

        act(() => {
            root.render(
                <EyesProvider siteId={SITE_ID} cookieDomain=".example.com">
                    {null}
                </EyesProvider>,
            );
        });

        expect(eyes.init).toHaveBeenCalledWith(
            expect.objectContaining({ siteId: SITE_ID, cookieDomain: '.example.com' }),
        );
    });

    it('leaves cookieDomain out of init when it is not set', async () => {
        const { EyesProvider } = await importModule();
        const eyes = fakeEyes();
        window.Eyes = eyes;

        act(() => {
            root.render(<EyesProvider siteId={SITE_ID}>{null}</EyesProvider>);
        });

        expect(eyes.init.mock.calls[0]?.[0]).not.toHaveProperty('cookieDomain');
    });

    it('passes the user to init', async () => {
        const { EyesProvider } = await importModule();
        const eyes = fakeEyes();
        window.Eyes = eyes;

        act(() => {
            root.render(
                <EyesProvider siteId={SITE_ID} user={{ id: 'usr_42' }}>
                    {null}
                </EyesProvider>,
            );
        });

        expect(eyes.init).toHaveBeenCalledWith(expect.objectContaining({ user: { id: 'usr_42' } }));
        expect(eyes.identify).not.toHaveBeenCalled();
    });

    it('leaves the user out of init when nobody is signed in', async () => {
        const { EyesProvider } = await importModule();
        const eyes = fakeEyes();
        window.Eyes = eyes;

        act(() => {
            root.render(
                <EyesProvider siteId={SITE_ID} user={null}>
                    {null}
                </EyesProvider>,
            );
        });

        expect(eyes.init.mock.calls[0]?.[0]).not.toHaveProperty('user');
    });

    it('identifies a user who signs in after the tracker started, once', async () => {
        const { EyesProvider } = await importModule();
        const eyes = fakeEyes();
        window.Eyes = eyes;

        const render = (user: { id: string; name?: string } | null) =>
            act(() => {
                root.render(
                    <EyesProvider siteId={SITE_ID} user={user}>
                        {null}
                    </EyesProvider>,
                );
            });

        render(null);
        expect(eyes.identify).not.toHaveBeenCalled();

        render({ id: 'usr_42' });
        render({ id: 'usr_42' });
        expect(eyes.identify).toHaveBeenCalledExactlyOnceWith({ id: 'usr_42' });

        render({ id: 'usr_42', name: 'Ada' });
        expect(eyes.identify).toHaveBeenLastCalledWith({ id: 'usr_42', name: 'Ada' });
        expect(eyes.identify).toHaveBeenCalledTimes(2);
    });

    it('stops naming a user who signs out, once', async () => {
        const { EyesProvider } = await importModule();
        const eyes = fakeEyes();
        window.Eyes = eyes;

        const render = (user: { id: string } | null) =>
            act(() => {
                root.render(
                    <EyesProvider siteId={SITE_ID} user={user}>
                        {null}
                    </EyesProvider>,
                );
            });

        render({ id: 'usr_42' });
        expect(eyes.reset).not.toHaveBeenCalled();

        render(null);
        render(null);
        expect(eyes.reset).toHaveBeenCalledOnce();

        render({ id: 'usr_42' });
        expect(eyes.identify).toHaveBeenCalledExactlyOnceWith({ id: 'usr_42' });
    });

    it('leaves a visitor alone that it never named', async () => {
        const { EyesProvider } = await importModule();
        const eyes = fakeEyes();
        window.Eyes = eyes;

        const render = (user: { id: string } | null | undefined) =>
            act(() => {
                root.render(
                    <EyesProvider siteId={SITE_ID} user={user}>
                        {null}
                    </EyesProvider>,
                );
            });

        render(undefined);
        render(null);

        expect(eyes.reset).not.toHaveBeenCalled();
    });

    it('survives a tracker script from before reset() when a user signs out', async () => {
        const { EyesProvider } = await importModule();
        const { reset: _reset, ...eyes } = fakeEyes();
        window.Eyes = eyes;

        const render = (user: { id: string } | null) =>
            act(() => {
                root.render(
                    <EyesProvider siteId={SITE_ID} user={user}>
                        {null}
                    </EyesProvider>,
                );
            });

        render({ id: 'usr_42' });

        expect(() => render(null)).not.toThrow();
    });

    it('resets through the hook', async () => {
        const { EyesProvider, useEyes } = await importModule();
        const eyes = fakeEyes();
        window.Eyes = eyes;

        // biome-ignore lint/correctness/noComponentHookFactories: the module is re-imported per test, so the component closes over it
        const SignOut = () => {
            const { reset } = useEyes();

            useEffect(() => {
                reset();
            }, [reset]);

            return null;
        };

        act(() => {
            root.render(
                <EyesProvider siteId={SITE_ID}>
                    <SignOut />
                </EyesProvider>,
            );
        });

        expect(eyes.reset).toHaveBeenCalledOnce();
    });

    it('waits for the script before it names a user who signed in early', async () => {
        const { EyesProvider } = await importModule();

        const render = (user: { id: string } | null) =>
            act(() => {
                root.render(
                    <EyesProvider siteId={SITE_ID} user={user}>
                        {null}
                    </EyesProvider>,
                );
            });

        render(null);
        render({ id: 'usr_42' });

        const eyes = fakeEyes();
        window.Eyes = eyes;
        act(() => {
            findScript()?.dispatchEvent(new Event('load'));
        });

        expect(eyes.init).toHaveBeenCalledWith(expect.objectContaining({ user: { id: 'usr_42' } }));
        expect(eyes.identify).not.toHaveBeenCalled();
    });

    it('calls the tracker directly when the script is already loaded', async () => {
        const { createEyes, EyesProvider } = await importModule();
        const { track } = createEyes();
        const eyes = fakeEyes();
        window.Eyes = eyes;

        act(() => {
            root.render(<EyesProvider siteId={SITE_ID}>{null}</EyesProvider>);
        });
        track('Button Clicked', { id: 'cta' });

        expect(eyes.init).toHaveBeenCalledOnce();
        expect(eyes.track).toHaveBeenCalledExactlyOnceWith(
            'Button Clicked',
            { id: 'cta' },
            undefined,
        );
        expect(findScript()).toBeNull();
    });

    it('replays the revenue of a useEyes track call made before the script loaded', async () => {
        const { EyesProvider, useEyes } = await importModule();
        const options = {
            revenue: { amount: 49, currency: 'EUR' },
            transactionId: 'order-1',
            checkoutId: 'cs_test_a1B2c3D4e5F6g7',
        };

        // biome-ignore lint/correctness/noComponentHookFactories: the module is re-imported per test, so the component closes over it
        const ThankYouPage = () => {
            const { track } = useEyes();

            useEffect(() => {
                track('Purchase Completed', { plan: 'pro' }, options);
            }, [track]);

            return null;
        };

        act(() => {
            root.render(
                <EyesProvider siteId={SITE_ID}>
                    <ThankYouPage />
                </EyesProvider>,
            );
        });

        const eyes = fakeEyes();
        window.Eyes = eyes;
        findScript()?.dispatchEvent(new Event('load'));

        expect(eyes.track).toHaveBeenCalledExactlyOnceWith(
            'Purchase Completed',
            { plan: 'pro' },
            options,
        );
    });

    it('passes the revenue of a typed track call to the tracker', async () => {
        const { createEyes, EyesProvider } = await importModule();
        const { track } = createEyes<{
            'Purchase Completed': { plan: string };
            'Donation Received': undefined;
        }>();
        const eyes = fakeEyes();
        window.Eyes = eyes;

        act(() => {
            root.render(<EyesProvider siteId={SITE_ID}>{null}</EyesProvider>);
        });
        track('Purchase Completed', { plan: 'pro' }, { revenue: { amount: 49, currency: 'EUR' } });
        track('Donation Received', undefined, { revenue: { amount: 5, currency: 'USD' } });

        expect(eyes.track.mock.calls).toEqual([
            ['Purchase Completed', { plan: 'pro' }, { revenue: { amount: 49, currency: 'EUR' } }],
            ['Donation Received', undefined, { revenue: { amount: 5, currency: 'USD' } }],
        ]);
    });
    it('replays a standalone optIn() and a hook consent() through one queue, in order', async () => {
        const { createEyes, EyesProvider, useEyes } = await importModule();
        const { optIn } = createEyes();

        // biome-ignore lint/correctness/noComponentHookFactories: the module is re-imported per test, so the component closes over it
        const Banner = () => {
            const { consent } = useEyes();

            useEffect(() => {
                optIn();
                consent();
            }, [consent]);

            return null;
        };

        act(() => {
            root.render(
                <EyesProvider siteId={SITE_ID}>
                    <Banner />
                </EyesProvider>,
            );
        });

        const eyes = fakeEyes();
        window.Eyes = eyes;
        findScript()?.dispatchEvent(new Event('load'));

        expect(eyes.optIn).toHaveBeenCalledOnce();
        expect(eyes.consent).toHaveBeenCalledOnce();
        expect(eyes.init.mock.invocationCallOrder[0]).toBeLessThan(
            eyes.optIn.mock.invocationCallOrder[0],
        );
        expect(eyes.optIn.mock.invocationCallOrder[0]).toBeLessThan(
            eyes.consent.mock.invocationCallOrder[0],
        );
    });
});

describe('useEyes without a provider', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.resetModules();
        Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    it('returns no-op consent, revokeConsent and identify', async () => {
        const { useEyes } = await import('~/index');

        // biome-ignore lint/correctness/noComponentHookFactories: the module is re-imported per test, so the component closes over it
        const Page = () => {
            const { consent, revokeConsent, identify } = useEyes();

            consent();
            revokeConsent();
            identify({ id: 'usr_42' });

            return null;
        };

        expect(() => act(() => root.render(<Page />))).not.toThrow();
    });
});

describe('createEyes track without a provider', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    afterEach(() => {
        delete window.Eyes;
    });

    it('keeps at most 100 calls until the script has loaded', async () => {
        const { createEyes } = await import('~/index');
        const { track } = createEyes();

        for (let i = 0; i < 150; i++) track(`Queued ${i}`);

        const eyes = fakeEyes();
        window.Eyes = eyes;
        track('Loaded');

        const names = eyes.track.mock.calls.map(([name]) => name);
        expect(names).toHaveLength(101);
        expect(names[0]).toBe('Queued 0');
        expect(names[99]).toBe('Queued 99');
        expect(names[100]).toBe('Loaded');
    });
});

describe('createEyes consent functions without a provider', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    afterEach(() => {
        delete window.Eyes;
    });

    it('queues consent calls made before the script has loaded and replays them in order', async () => {
        const { createEyes } = await import('~/index');
        const { consent, revokeConsent, identify, reset, optOut, optIn, track } = createEyes();

        optIn();
        consent();
        identify({ id: 'usr_42', email: 'ada@example.com' });
        reset();
        revokeConsent();
        optOut();

        const eyes = fakeEyes();
        window.Eyes = eyes;
        track('Loaded');

        expect(eyes.optIn).toHaveBeenCalledOnce();
        expect(eyes.consent).toHaveBeenCalledOnce();
        expect(eyes.identify).toHaveBeenCalledExactlyOnceWith({
            id: 'usr_42',
            email: 'ada@example.com',
        });
        expect(eyes.reset).toHaveBeenCalledOnce();
        expect(eyes.revokeConsent).toHaveBeenCalledOnce();
        expect(eyes.optOut).toHaveBeenCalledOnce();

        const order = [
            eyes.optIn,
            eyes.consent,
            eyes.identify,
            eyes.reset,
            eyes.revokeConsent,
            eyes.optOut,
            eyes.track,
        ].map(fn => fn.mock.invocationCallOrder[0]);
        expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it('calls the tracker directly once the script has loaded', async () => {
        const { createEyes } = await import('~/index');
        const { consent, revokeConsent, identify, reset, optOut, optIn } = createEyes();
        const eyes = fakeEyes();
        window.Eyes = eyes;

        consent();
        expect(eyes.consent).toHaveBeenCalledOnce();

        identify({ id: 'usr_42' });
        expect(eyes.identify).toHaveBeenCalledExactlyOnceWith({ id: 'usr_42' });

        reset();
        expect(eyes.reset).toHaveBeenCalledOnce();

        revokeConsent();
        expect(eyes.revokeConsent).toHaveBeenCalledOnce();

        optOut();
        expect(eyes.optOut).toHaveBeenCalledOnce();

        optIn();
        expect(eyes.optIn).toHaveBeenCalledOnce();
    });

    it('survives a tracker script from before reset()', async () => {
        const { createEyes } = await import('~/index');
        const { reset } = createEyes();
        const { reset: _reset, ...eyes } = fakeEyes();
        window.Eyes = eyes;

        expect(() => reset()).not.toThrow();
    });
});
