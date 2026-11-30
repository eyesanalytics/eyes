'use client';

import type { EyesConfig } from 'eyes-types';
import { type ReactElement, useCallback, useEffect, useMemo, useRef } from 'react';
import { EyesContext } from '~/context';
import { callEyes, drainQueue } from '~/queue';
import type { EyesContextValue, EyesProviderProps } from '~/types';

const DEFAULT_INGRESS_URL = 'https://ingress.eyes.dev';
const DEFAULT_SCRIPT_URL = 'https://cdn.eyes.dev/v1/eyes.js';
export const EyesProvider = ({
    endpoint = DEFAULT_INGRESS_URL,
    siteId,
    scriptUrl = DEFAULT_SCRIPT_URL,
    autoPageview,
    autoOutbound,
    hashRouting,
    debug,
    consentRequired,
    cookieDomain,
    user,
    beforeSend,
    children,
}: EyesProviderProps): ReactElement => {
    const initCalled = useRef(false);
    const configRef = useRef<EyesConfig>({ siteId });
    // The user the tracker was last told about, so a new object for the same user is not sent again
    const identifiedRef = useRef<string | undefined>(undefined);
    const userKey = user ? JSON.stringify(user) : undefined;

    if (endpoint !== undefined) configRef.current.endpoint = endpoint;
    if (autoPageview !== undefined) configRef.current.autoPageview = autoPageview;
    if (autoOutbound !== undefined) configRef.current.autoOutbound = autoOutbound;
    if (hashRouting !== undefined) configRef.current.hashRouting = hashRouting;
    if (debug !== undefined) configRef.current.debug = debug;
    if (consentRequired !== undefined) configRef.current.consentRequired = consentRequired;
    if (cookieDomain !== undefined) configRef.current.cookieDomain = cookieDomain;
    if (user) configRef.current.user = user;
    if (!user && configRef.current.user) configRef.current.user = undefined;
    if (beforeSend !== undefined) configRef.current.beforeSend = beforeSend;

    useEffect(() => {
        if (typeof window === 'undefined') return;

        const initEyes = () => {
            if (!initCalled.current && window.Eyes) {
                initCalled.current = true;
                // Known before the first pageview, so that pageview carries the user id
                identifiedRef.current = configRef.current.user
                    ? JSON.stringify(configRef.current.user)
                    : undefined;
                window.Eyes.init(configRef.current);
            }

            // Replay track/page calls made before the script had loaded
            drainQueue();
        };

        // If the script is already loaded, init immediately
        if (window.Eyes) {
            initEyes();
            return;
        }

        const existing = document.querySelector(`script[src="${scriptUrl}"]`);
        if (existing) {
            existing.addEventListener('load', initEyes);
            return () => existing.removeEventListener('load', initEyes);
        }

        const script = document.createElement('script');
        script.src = scriptUrl;
        script.async = true;
        script.addEventListener('load', initEyes);
        document.head.appendChild(script);

        return () => {
            script.removeEventListener('load', initEyes);
        };
    }, [scriptUrl]);

    // A user who signs in after the tracker started is identified then, and one who signs out is
    // no longer named
    useEffect(() => {
        if (!initCalled.current) return;

        const current = configRef.current.user;
        if (!userKey || !current) {
            if (identifiedRef.current === undefined) return;

            identifiedRef.current = undefined;
            window.Eyes?.reset?.();
            return;
        }

        if (identifiedRef.current === userKey) return;

        identifiedRef.current = userKey;
        window.Eyes?.identify(current);
    }, [userKey]);

    const track: EyesContextValue['track'] = useCallback((name, props, options) => {
        callEyes(eyes => eyes.track(name, props, options));
    }, []);

    const page: EyesContextValue['page'] = useCallback(props => {
        callEyes(eyes => eyes.page(props));
    }, []);

    const consent: EyesContextValue['consent'] = useCallback(() => {
        callEyes(eyes => eyes.consent());
    }, []);

    const revokeConsent: EyesContextValue['revokeConsent'] = useCallback(() => {
        callEyes(eyes => eyes.revokeConsent());
    }, []);

    const identify: EyesContextValue['identify'] = useCallback(traits => {
        callEyes(eyes => eyes.identify(traits));
    }, []);

    const reset: EyesContextValue['reset'] = useCallback(() => {
        callEyes(eyes => eyes.reset?.());
    }, []);

    const optOut: EyesContextValue['optOut'] = useCallback(() => {
        callEyes(eyes => eyes.optOut());
    }, []);

    const optIn: EyesContextValue['optIn'] = useCallback(() => {
        callEyes(eyes => eyes.optIn());
    }, []);

    const flush: EyesContextValue['flush'] = useCallback(async () => {
        await window.Eyes?.flush();
    }, []);

    const shutdown: EyesContextValue['shutdown'] = useCallback(async () => {
        await window.Eyes?.shutdown();
    }, []);

    const value = useMemo<EyesContextValue>(
        () => ({
            track,
            page,
            consent,
            revokeConsent,
            identify,
            reset,
            optOut,
            optIn,
            flush,
            shutdown,
        }),
        [track, page, consent, revokeConsent, identify, reset, optOut, optIn, flush, shutdown],
    );

    return <EyesContext.Provider value={value}>{children}</EyesContext.Provider>;
};
