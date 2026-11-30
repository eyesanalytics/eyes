import type {
    EyesConfig,
    EyesEvent,
    IdentifyTraits,
    Props,
    ResolvedConfig,
    TrackOptions,
} from 'eyes-types';
import { initActivity } from '~/activity';
import { initCapture } from '~/capture';
import { resolveConfig } from '~/config';
import { type ConsentManager, createConsentManager } from '~/consent';
import { buildContext, currentUrl } from '~/context';
import { initEngagement } from '~/engagement';
import { hasGlobalPrivacyControl, isOptedOut, optOutFromHash, setOptedOut } from '~/opt-out';
import { getPageLoadId, getSessionId, leaveVisit, sessionTimestamp, touchSession } from '~/session';
import { createTransport, type Transport } from '~/transport';
import { cleanProps } from '~/utils/clean-props';
import { cleanTrackOptions } from '~/utils/clean-track-options';
import { cleanTraits, type NamedTraits } from '~/utils/clean-traits';
import { createLogger, type Logger } from '~/utils/logger';
import { initVitals } from '~/vitals';

/** What a visitor does. The first of these after reset() starts a new visit. */
const ACTIVE_TYPES: ReadonlySet<EyesEvent['type']> = new Set(['pageview', 'event', 'identify']);

class EyesTracker {
    readonly config: ResolvedConfig;

    private transport: Transport;
    private logger: Logger;
    private consentManager: ConsentManager;
    private cleanups: Array<() => void> = [];
    private hadEyesId = false;
    // The visitor as identify() named them, kept in memory for this page load only
    private user: NamedTraits | null = null;
    // Whether the identify event for that visitor still has to go out
    private unannounced = false;
    // An identify() call that came before the cookie, sent once consent() sets it
    private heldIdentify: NamedTraits | null = null;
    // Whether the next pageview, custom event or identify tells the server that a new visit starts
    private startsVisit = false;

    constructor(options: EyesConfig) {
        this.config = resolveConfig(options);
        this.logger = createLogger(this.config.debug);
        this.transport = createTransport(this.config, this.logger);

        // A fragment excludes this browser or includes it again, before anything can be sent
        const choice = optOutFromHash();
        if (choice) setOptedOut(choice === 'out');

        this.consentManager = createConsentManager(
            this.config.consentRequired,
            this.config.cookieDomain,
        );

        // Set before the tracker loaded, or on another page: the cookie goes the same way as in optOut()
        if (isOptedOut()) this.revokeConsent();

        this.logger.info('Initialising', {
            siteId: this.config.siteId,
            endpoint: this.config.endpoint,
        });

        // Named before the first pageview, so that pageview already carries the id. The identify
        // event goes out with the page's first event: a prerendered page that is never shown
        // sends nothing.
        if (this.config.user && !isOptedOut()) {
            const user = cleanTraits(this.config.user, this.logger);
            if (user) this.identifyAs(user, false);
        }

        // Input keeps the session alive; 30 minutes without it starts a new one
        this.cleanups.push(initActivity());

        // Auto-capture: pageviews + outbound links
        this.cleanups.push(initCapture(this, this.config));

        // Engagement: scroll depth + active time
        this.cleanups.push(initEngagement(this, this.logger));

        // Core Web Vitals
        this.cleanups.push(initVitals(this, this.logger));

        // Start transport auto-flush last: listeners run in registration order, so on pagehide and
        // visibilitychange engagement and vitals enqueue their events before the transport flushes.
        this.transport.start();
    }

    /**
     * The eyes_id for an event, read before the event takes its session and page load id.
     * Engagement, vitals and consent() read it too. Once the id has gone since the last event,
     * because consent was withdrawn in another tab, the page leaves its visit first: that visit
     * holds the visitor's identity, and cookieless events with its ids would put it back within
     * reach of others on the same address. Nothing still pending can be filed on it then, for the
     * same reason.
     */
    eventEyesId = (): string | undefined => {
        const eyesId = this.consentManager.eyesId();
        if (this.hadEyesId && !eyesId) {
            leaveVisit(false);
            this.forgetUser();
        }
        this.hadEyesId = eyesId !== null;

        return eyesId ?? undefined;
    };

    /**
     * Queue an event, carrying the user id once the visitor is named. Returns false when
     * `beforeSend` dropped it.
     */
    private queue = (event: EyesEvent): boolean => {
        const named = this.user?.id ? { ...event, userId: this.user.id } : event;
        const starts = this.startsVisit && ACTIVE_TYPES.has(event.type);

        const result = this.config.beforeSend(starts ? { ...named, newVisit: true } : named);
        if (!result) return false;

        this.transport.enqueue(result);
        if (starts) this.startsVisit = false;

        return true;
    };

    /**
     * Whether a user id may name a visitor who has no cookie: the visitor has not withdrawn
     * consent, and the browser sends no Global Privacy Control signal.
     */
    private identifiesWithoutCookie = (): boolean =>
        this.consentManager.state() === 'pending' && !hasGlobalPrivacyControl();

    /**
     * Name the visitor. With the cookie the identify links it to the user and carries their
     * details. Without it only a user id can name them: the site knows who signed in, and nothing
     * is stored in the browser. Their details stay in memory until consent() sets the cookie on
     * this page. A call without a user id is kept the same way, unless consent was withdrawn.
     */
    private identifyAs = (user: NamedTraits, send: boolean): void => {
        const eyesId = this.consentManager.eyesId();

        if (!eyesId && !(user.id && this.identifiesWithoutCookie())) {
            const waits = this.consentManager.state() === 'pending';
            this.heldIdentify = waits ? user : null;
            this.logger.info(
                waits ? 'identify() held until consent()' : 'identify() dropped: no eyes_id',
            );
            return;
        }

        this.user = user;
        this.heldIdentify = null;
        // A user known as the tracker starts has nothing to tell without a cookie to link them
        // to: every event already carries the id, and the details wait for the cookie.
        this.unannounced = send || Boolean(eyesId);
        if (send) this.announceUser();
    };

    /** Send the identify event for the visitor the page's events carry, once. */
    private announceUser = (): void => {
        if (!this.user || !this.unannounced) return;
        this.unannounced = false;

        const eyesId = this.consentManager.eyesId() ?? undefined;
        const event: EyesEvent = {
            type: 'identify',
            url: currentUrl(),
            eyesId,
            sessionId: touchSession(),
            pageLoadId: getPageLoadId(),
            timestamp: Date.now(),
            // Without the cookie only the user id goes out. Anyone can send an event that claims a
            // user id, so the server takes a name or an email from a cookie or the Events API only,
            // and the browser does not send what would be thrown away.
            traits: eyesId ? this.user : { id: this.user.id },
        };

        if (this.queue(event)) this.logger.info('Identified', { eyesId, userId: this.user.id });
    };

    /** Stop naming the visitor: the events to come carry no user id. */
    private forgetUser = (): void => {
        this.user = null;
        this.unannounced = false;
        this.heldIdentify = null;
    };

    /** Send a named custom event, with the revenue (major units) and ids of `options` if any. */
    track = (name: string, props?: Props, options?: TrackOptions): void => {
        if (isOptedOut()) return;

        const context = buildContext();
        const event: EyesEvent = {
            type: 'event',
            name,
            url: context.url,
            referrer: context.referrer,
            eyesId: this.eventEyesId(),
            sessionId: touchSession(),
            pageLoadId: getPageLoadId(),
            timestamp: Date.now(),
            props: cleanProps(props, this.logger),
            ...cleanTrackOptions(options, this.logger, props),
        };

        if (!this.queue(event)) return;

        this.announceUser();
    };

    /** Send a pageview event. */
    page = (props?: Props): void => {
        if (isOptedOut()) return;

        const context = buildContext();
        const event: EyesEvent = {
            type: 'pageview',
            url: context.url,
            referrer: context.referrer,
            eyesId: this.eventEyesId(),
            sessionId: touchSession(),
            pageLoadId: getPageLoadId(),
            timestamp: Date.now(),
            props: cleanProps(props, this.logger),
        };

        if (!this.queue(event)) return;

        this.announceUser();
        // Send pageviews at once: a visitor who leaves within the flush interval would otherwise
        // depend on the unload request, which WebKit drops when the page has not finished loading.
        this.transport.flush();
    };

    /** Grant consent: sets eyes_id cookie, enables cross-session tracking, sends consent_granted. */
    consent = (): void => {
        // An objection outranks consent. A consent banner replaying its choice on every page load
        // must not undo it, so only optIn() does.
        if (isOptedOut()) {
            this.logger.info('consent() dropped: opted out');
            return;
        }

        // Read first: when a withdrawal in another tab took the eyes_id, the page leaves the visit
        // that held it before consent is given again. A granted state without its cookie is no
        // consent, so this is a change: a new eyes_id is set and announced on the new visit.
        const changed = this.eventEyesId() === undefined;
        this.consentManager.grant();
        const eyesId = this.consentManager.eyesId();
        this.hadEyesId = eyesId !== null;

        // Only a change is sent, so the server records when consent was given
        if (changed && eyesId) {
            const event: EyesEvent = {
                type: 'consent_granted',
                url: currentUrl(),
                eyesId,
                sessionId: getSessionId(),
                pageLoadId: getPageLoadId(),
                timestamp: Date.now(),
            };
            if (this.queue(event)) {
                // Send it at once: it moves the visit to the eyes_id, where the next page looks.
                this.transport.flush();
            }

            // The cookie is new, so the visitor is named again: that links the cookie to the user
            const user = this.heldIdentify ?? this.user;
            if (user) this.identifyAs(user, true);
        }

        this.logger.info('Consent granted', { eyesId });
    };

    /**
     * Revoke consent: removes the cookie and sends consent_revoked. The page leaves its visit at
     * once, because that visit holds the visitor's identity and the cookieless events to come would
     * put it back within reach of others on the same address. The visitor is no longer named
     * either: identify() is dropped for the rest of this page load, until consent() is given again.
     */
    revokeConsent = (): void => {
        const eyesId = this.consentManager.eyesId();

        if (eyesId) {
            // The revocation carries the visit's ids, which the server finds the visit by
            const sessionId = getSessionId();
            const pageLoadId = getPageLoadId();

            // The page's engagement and vitals are filed on the visit before the page leaves it
            leaveVisit(true);
            this.hadEyesId = false;
            this.forgetUser();

            const event: EyesEvent = {
                type: 'consent_revoked',
                url: currentUrl(),
                eyesId,
                sessionId,
                pageLoadId,
                timestamp: Date.now(),
            };
            this.queue(event);
        }

        this.forgetUser();
        this.consentManager.revoke();
        this.logger.info('Consent revoked');
    };

    /**
     * Opt this browser out: nothing is sent from now on. A visitor with an eyes_id still goes
     * through revokeConsent(), so the server gets the one event that erases their identity. The
     * opt-out comes first, so the engagement and vitals it files on the visit are dropped.
     */
    optOut = (): void => {
        this.transport.clear();
        setOptedOut(true);
        this.revokeConsent();
        this.transport.flush();
        this.logger.info('Opted out');
    };

    /** Opt this browser back in. Tracking resumes cookieless: the cookie needs consent() again. */
    optIn = (): void => {
        setOptedOut(false);
        this.logger.info('Opted in');
    };

    /**
     * Identify the current visitor. Their id rides on every event the page sends from then on.
     * A call without a user id waits for the cookie that consent() sets, unless the page already
     * names a user: then it is about that user and carries their id, so a call that only adds a
     * name does not stop naming them. A different user id than the one named so far is someone
     * else signing in, so the first user is signed out first.
     */
    identify = (traits: IdentifyTraits): void => {
        if (isOptedOut()) return;

        const details = cleanTraits(traits, this.logger);
        if (!details) return;

        const user = !details.id && this.user?.id ? { ...details, id: this.user.id } : details;

        if (this.user?.id && user.id && user.id !== this.user.id) this.reset();
        this.identifyAs(user, true);
    };

    /**
     * Stop naming the visitor, for when they sign out. The events that follow carry no user id, and
     * an identify() that was still waiting for the cookie is dropped. The visit that named them
     * ends here: the page files its engagement and vitals on it and tells the server that it
     * ended, so the next pageview, custom event or identify starts a new visit, on this page or
     * after a page load, and whoever uses the browser next is not read as the user who left. The
     * cookie stays, because it belongs to the browser. With nobody named there is no visit to end,
     * so a site may call this on every signed-out page.
     */
    reset = (): void => {
        // Read first: once the eyes_id has gone, the page has left its visit and names nobody
        const eyesId = this.eventEyesId();

        if (this.user) {
            // The end carries the visit's ids, which the server finds the visit by
            const ended: EyesEvent = {
                type: 'engagement',
                url: currentUrl(),
                eyesId,
                sessionId: getSessionId(),
                pageLoadId: getPageLoadId(),
                timestamp: sessionTimestamp(),
                endsVisit: true,
            };

            // While the user is still named: what the page reports on their visit is theirs
            leaveVisit(true);
            // A page load forgets everything here, so the server has to know before the next one
            this.queue(ended);
            this.startsVisit = true;
        }

        this.forgetUser();
        this.logger.info('Visitor no longer named');
    };

    /**
     * Enqueue a pre-built event (used by internal modules). They take its eyes_id from
     * eventEyesId() before its session and page load id, like the active events do.
     */
    send = (event: EyesEvent): void => {
        if (isOptedOut()) return;

        this.queue(event);
    };

    /** Flush all queued events to the server. */
    flush = async (): Promise<void> => {
        await this.transport.flush();
    };

    /** Shut down the tracker, flush remaining events, tear down everything. */
    shutdown = async (): Promise<void> => {
        for (const cleanup of this.cleanups) cleanup();
        this.cleanups = [];
        this.transport.stop();
        await this.transport.flush();
        this.logger.info('Shut down');
    };

    /** Get the current page URL (used by engagement/vitals). */
    currentUrl = (): string => currentUrl();
}

export { EyesTracker };
