/** Primitive value types allowed in event properties. */
export type PropValue = string | number | boolean;

/** Arbitrary key-value properties attached to events. */
export type Props = Record<string, PropValue>;

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
export type EventType =
    | 'pageview'
    | 'event'
    | 'engagement'
    | 'vitals'
    | 'identify'
    | 'consent_granted'
    | 'consent_revoked';

/** Common fields shared by all event types. */
interface BaseEvent {
    url: string;
    sessionId: string;
    /** Random id of the page load that sent the event, so the server can file it on its visit. */
    pageLoadId?: string;
    timestamp: number;
    eyesId?: string;
    /** Your own id for the signed-in user, on every event the tracker sends once it knows them. */
    userId?: string;
    /** On the first pageview, custom event or identify after `reset()`: a new visit starts here. */
    newVisit?: true;
    /** On the event `reset()` sends: the visit it is filed on ends here, for every page load. */
    endsVisit?: true;
}

export interface PageviewEvent extends BaseEvent {
    type: 'pageview';
    referrer?: string;
    props?: Props;
}

/** One line of a payment: a product, what one of it cost and how many were bought. */
export interface RevenueItem {
    /**
     * Your id for the product, such as its SKU: a string of 1 to 255 characters, or a whole number,
     * which is sent as its text. Give an id, a name or both.
     */
    id?: string | number;
    /** The product's name, as the Revenue report shows it: 1 to 255 characters. */
    name?: string;
    /** The price of one, in major units of the payment's currency: `1100.00` is 1,100 euros. */
    price: number;
    /** How many were bought: a whole number from 1. Defaults to 1. */
    quantity?: number;
}

/** Money a custom event brought in. */
export interface Revenue {
    /**
     * What was paid, in major units: `49.00` is 49 euros, not 49 cents. From 0 to 1,000,000,000.
     * Leave it out to report the sum of the items, price times quantity.
     */
    amount?: number;
    /** ISO 4217 currency code, such as `EUR`. Any case: it is stored in uppercase. */
    currency: string;
    /**
     * The products the payment was for, at most 100. The Revenue report splits the amount over
     * them in proportion to their price times quantity, so shipping and discounts are spread too.
     */
    items?: RevenueItem[];
}

/** What `track()` takes besides props, to report a payment or a checkout. */
export interface TrackOptions {
    /**
     * The amount paid, in major units: `{ amount: 49.00, currency: 'EUR' }` is 49 euros. Add `items`
     * to say which products it paid for.
     */
    revenue?: Revenue;
    /**
     * Your order or payment id: a string of 1 to 255 characters, or a whole number, which is sent
     * as its text. A payment with the same id counts once.
     */
    transactionId?: string | number;
    /**
     * The checkout id of your payment provider (a Stripe `cs_live_...` id or a Polar checkout id),
     * 1 to 255 characters, so a payment the provider reports later is credited to this visit.
     */
    checkoutId?: string;
}

export interface CustomEvent extends BaseEvent, Omit<TrackOptions, 'transactionId'> {
    type: 'event';
    name: string;
    referrer?: string;
    props?: Props;
    /** Always text on the wire: the tracker turns a whole number into its text. */
    transactionId?: string;
}

export interface EngagementEvent extends BaseEvent {
    type: 'engagement';
    scrollDepth?: number;
    activeTime?: number;
}

/** A single Core Web Vital measurement. */
export interface VitalMetric {
    name: string;
    value: number;
    rating: 'good' | 'needs-improvement' | 'poor';
}

export interface VitalsEvent extends BaseEvent {
    type: 'vitals';
    /** All metrics collected during the page lifecycle, sent as one event. */
    metrics: VitalMetric[];
}

export interface IdentifyEvent extends BaseEvent {
    type: 'identify';
    traits: IdentifyTraits;
}

export interface ConsentGrantedEvent extends BaseEvent {
    type: 'consent_granted';
}

export interface ConsentRevokedEvent extends BaseEvent {
    type: 'consent_revoked';
}

/** Discriminated union of all event types sent by the tracker. */
export type EyesEvent =
    | PageviewEvent
    | CustomEvent
    | EngagementEvent
    | VitalsEvent
    | IdentifyEvent
    | ConsentGrantedEvent
    | ConsentRevokedEvent;

/**
 * An event as the tracker sends it. `sentAt` is the browser clock (ms) at the moment its batch
 * goes out, so the server can measure the browser's clock skew and correct `timestamp`.
 */
export type SentEvent = EyesEvent & { sentAt: number };

/**
 * Traits passed to `identify()`. `id` is your own id for the user. A visitor with the `eyes_id`
 * cookie can be identified without one, and a visitor without the cookie needs one. Without the
 * cookie only the `id` is sent: the other traits follow once the visitor has consented.
 */
export interface IdentifyTraits {
    /**
     * Your own id for the user, such as the id in your database. A number is sent as a string.
     */
    id?: string | number;
    email?: string;
    name?: string;
    avatar?: string;
    [key: string]: PropValue | undefined;
}

/**
 * Middleware to inspect or modify events before they are queued.
 * Return the event to allow it, or `null` to drop it.
 */
export type BeforeSendHook = (event: EyesEvent) => EyesEvent | null;

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
export interface EyesConfig {
    /** Public site tracking ID (9-digit numeric string). Only required field. */
    siteId: string;

    /**
     * Ingress base URL. You almost never need to set this.
     * Override only for self-hosting or if you really need to proxy to a different origin.
     * @default "https://ingress.eyes.dev"
     */
    endpoint?: string;

    /** Enable console debug logging. */
    debug?: boolean;

    /**
     * Whether consent is required before setting persistent identifiers.
     * - `true` (default): No cookies until `consent()` is called. Events are anonymous.
     * - `false`: Consent not required. `eyes_id` cookie set immediately on init.
     * @default true
     */
    consentRequired?: boolean;

    /** Cookie domain for `eyes_id` (e.g. `.example.com` for cross-subdomain). */
    cookieDomain?: string;

    /**
     * The signed-in user, when you know them as the tracker starts. Works like calling
     * `identify()` before the first pageview, so that pageview already carries their id. The id
     * is sent without the `eyes_id` cookie too, so only pass a user you may identify. Their other
     * traits are sent once they have the cookie.
     */
    user?: IdentifyTraits;

    /** Automatically track pageviews on init and SPA navigation. @default true */
    autoPageview?: boolean;

    /** Automatically track outbound link clicks. @default true */
    autoOutbound?: boolean;

    /** Use hash-based routing for SPA navigation detection. @default false */
    hashRouting?: boolean;

    /** Interval in ms between automatic queue flushes. @default 5000 */
    flushInterval?: number;

    /** Max events in queue before an automatic flush is triggered. @default 10 */
    maxBatchSize?: number;

    /** Middleware to inspect/modify/drop events before they are queued. */
    beforeSend?: BeforeSendHook;
}

/** Internal resolved config: all optional fields filled with defaults. */
export interface ResolvedConfig {
    endpoint: string;
    siteId: string;
    debug: boolean;
    consentRequired: boolean;
    cookieDomain?: string;
    user?: IdentifyTraits;
    autoPageview: boolean;
    autoOutbound: boolean;
    hashRouting: boolean;
    flushInterval: number;
    maxBatchSize: number;
    beforeSend: BeforeSendHook;
}

// ---------------------------------------------------------------------------
// Public API surface returned by init()
// ---------------------------------------------------------------------------
export interface EyesContract {
    /** Track a named custom event, with the revenue it brought in (major units) when it did. */
    track(name: string, props?: Props, options?: TrackOptions): void;
    /** Track a pageview. */
    page(props?: Props): void;
    /** Grant consent: sets persistent eyes_id cookie, enables cross-session tracking. */
    consent(): void;
    /** Revoke consent: removes eyes_id cookie, reverts to anonymous tracking. */
    revokeConsent(): void;
    /** Opt this browser out: nothing is sent until optIn(). */
    optOut(): void;
    /** Opt this browser back in. Tracking resumes cookieless: the cookie needs consent() again. */
    optIn(): void;
    /**
     * Identify the current visitor with user traits. A call with your user id is sent at once,
     * without storing anything in the browser. Without the `eyes_id` cookie only the id is sent,
     * and the other traits follow once the visitor has consented. A call without an id waits for
     * the cookie, unless the page already identified a user by id: then it is about that user.
     */
    identify(traits: IdentifyTraits): void;
    /**
     * Stop naming the visitor, for when they sign out: the events that follow carry no user id
     * and start a new session. The `eyes_id` cookie stays, because it belongs to the browser and
     * not to the user. Does nothing when no user is identified.
     */
    reset(): void;
    /** Flush all queued events to the server. */
    flush(): Promise<void>;
    /** Stop tracking, flush remaining events, tear down plugins. */
    shutdown(): Promise<void>;
}
