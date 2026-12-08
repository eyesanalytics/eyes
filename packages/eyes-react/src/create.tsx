'use client';

import type { IdentifyTraits, TrackOptions } from 'eyes-types';
import { useContext } from 'react';
import { EyesContext } from '~/context';
import { callEyes } from '~/queue';

/**
 * Default event map: any string name with optional props.
 */
type DefaultEventMap = Record<string, Record<string, string | number | boolean> | undefined>;

/**
 * Typed track function constrained by an event map. The optional third argument reports revenue
 * in major units (`{ amount: 49.00, currency: 'EUR' }` is 49 euros), a transaction id or a
 * checkout id; an event without props passes `undefined` before it.
 */
export type TypedTrack<TEvents extends DefaultEventMap> = <K extends keyof TEvents & string>(
    ...args: TEvents[K] extends undefined
        ? [name: K, props?: undefined, options?: TrackOptions]
        : undefined extends TEvents[K]
          ? [name: K, props?: TEvents[K], options?: TrackOptions]
          : [name: K, props: TEvents[K], options?: TrackOptions]
) => void;

export interface TypedEyesContextValue<TEvents extends DefaultEventMap> {
    /** Track a typed custom event. */
    track: TypedTrack<TEvents>;
    /** Track a pageview. */
    page(props?: Record<string, string | number | boolean>): void;
    /** Grant consent: sets the `eyes_id` cookie, so the visitor is recognised across visits. */
    consent(): void;
    /** Withdraw consent: removes the `eyes_id` cookie and erases the identity behind it. */
    revokeConsent(): void;
    /**
     * Link the visitor to a user in your app. A call with your user id is sent at once, without
     * storing anything in the browser. One without waits for consent().
     */
    identify(traits: IdentifyTraits): void;
    /**
     * Stop naming the visitor, for when they sign out. The provider does this by itself when its
     * `user` prop goes back to empty.
     */
    reset(): void;
    /** Opt this browser out: nothing is sent until optIn(). */
    optOut(): void;
    /** Opt this browser back in. Tracking resumes cookieless: the cookie needs consent() again. */
    optIn(): void;
    /** Flush all queued events to the server. */
    flush(): Promise<void>;
    /** Stop tracking, flush remaining events, tear down. */
    shutdown(): Promise<void>;
}

export interface TypedEyes<TEvents extends DefaultEventMap> {
    /** Type-safe hook for accessing the Eyes tracker. */
    useEyes: () => TypedEyesContextValue<TEvents>;
    /** Type-safe standalone track function. */
    track: TypedTrack<TEvents>;
    /**
     * Grant consent: sets the `eyes_id` cookie, so the visitor is recognised across visits. Works
     * outside React, such as from a cookie banner, and is queued until the script has loaded.
     */
    consent: () => void;
    /**
     * Withdraw consent: removes the `eyes_id` cookie and erases the identity behind it. Queued
     * until the script has loaded.
     */
    revokeConsent: () => void;
    /**
     * Link the visitor to a user in your app. A call with your user id is sent at once, without
     * storing anything in the browser. Without the `eyes_id` cookie only the id is sent, and the
     * other traits follow once the visitor has consented. A call without an id waits for
     * consent(). Queued until the script has loaded.
     */
    identify: (traits: IdentifyTraits) => void;
    /**
     * Stop naming the visitor, for when they sign out, and start a new session for what follows.
     * Queued until the script has loaded.
     */
    reset: () => void;
    /** Opt this browser out: nothing is sent until optIn(). Queued until the script has loaded. */
    optOut: () => void;
    /**
     * Opt this browser back in. Tracking resumes cookieless: the cookie needs consent() again.
     * Queued until the script has loaded.
     */
    optIn: () => void;
}

/**
 * Create a typed Eyes hook and standalone `track`, `consent`, `revokeConsent`, `identify`,
 * `reset`, `optOut` and `optIn` functions. The standalone functions work outside React and share
 * one queue with the hook, so calls made before the script has loaded are replayed in order.
 * Define your event map in a central file for full type safety.
 *
 * @example
 * ```ts
 * // lib/eyes.ts
 * import { createEyes } from 'eyes-react';
 *
 * type Events = {
 *   'Signup Completed': { plan: 'pro' | 'free' };
 *   'Button Clicked': { id: string };
 *   'Page Viewed': undefined; // no props required
 * };
 *
 * export const { useEyes, track, consent } = createEyes<Events>();
 * ```
 *
 * ```tsx
 * // components/button.tsx
 * import { track } from '~/lib/eyes';
 *
 * track('Signup Completed', { plan: 'pro' }); // ✓ type-safe
 * track('Signup Completed', { plan: 'invalid' }); // ✗ type error
 * track('Unknown Event'); // ✗ type error
 * ```
 *
 * ```ts
 * // lib/cookie-banner.ts: plain code outside React, called before or after the script loads
 * import { consent, revokeConsent } from '~/lib/eyes';
 *
 * export const setConsent = (granted: boolean) => (granted ? consent() : revokeConsent());
 * ```
 */
export const createEyes = <
    TEvents extends DefaultEventMap = DefaultEventMap,
>(): TypedEyes<TEvents> => {
    /**
     * Type-safe hook for accessing the Eyes tracker.
     */
    // biome-ignore lint/correctness/noComponentHookFactories: createEyes() runs once at module scope, so the hook keeps one identity
    const useEyes = (): TypedEyesContextValue<TEvents> => {
        const ctx = useContext(EyesContext);
        return ctx as unknown as TypedEyesContextValue<TEvents>;
    };

    /**
     * Type-safe standalone track function.
     * Calls the global `window.Eyes.track()`, or queues the call until the script has loaded;
     * works without the hook.
     */
    const track: TypedTrack<TEvents> = (
        name: string,
        props?: Record<string, string | number | boolean>,
        options?: TrackOptions,
    ) => {
        callEyes(eyes => eyes.track(name, props, options));
    };

    /** Standalone consent functions, queued like `track` until the script has loaded. */
    const consent = (): void => callEyes(eyes => eyes.consent());
    const revokeConsent = (): void => callEyes(eyes => eyes.revokeConsent());
    const identify = (traits: IdentifyTraits): void => callEyes(eyes => eyes.identify(traits));
    const reset = (): void => callEyes(eyes => eyes.reset?.());
    const optOut = (): void => callEyes(eyes => eyes.optOut());
    const optIn = (): void => callEyes(eyes => eyes.optIn());

    return { useEyes, track, consent, revokeConsent, identify, reset, optOut, optIn };
};
