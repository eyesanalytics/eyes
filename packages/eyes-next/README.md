# eyes-next

The Next.js SDK for [Eyes](https://eyes.dev), a powerful, privacy-friendly web and product analytics suite. It is cookieless by default and tracks every route, in the App Router and the Pages Router.

`eyes-next` serves the tracker and its requests from your own domain, so your data still arrives when a visitor uses an ad blocker.

## Install

```bash
npm install eyes-next
```

It needs Next.js 14 or later and React 18 or later.

## Set up

Wrap your Next.js config with `withEyes`. It adds the rewrites that proxy the tracker under `/api/eyes`.

```ts
// next.config.ts
import { withEyes } from 'eyes-next/config';

const nextConfig = withEyes({
    // ...your existing config
});

export default nextConfig;
```

Add the provider to your root layout, with the 9-digit Site ID from your site's settings in Eyes.

```tsx
// app/layout.tsx
import { EyesNextProvider } from 'eyes-next';

export default function RootLayout({ children }) {
    return (
        <html lang="en">
            <body>
                <EyesNextProvider siteId="123456789">{children}</EyesNextProvider>
            </body>
        </html>
    );
}
```

Deploy and open your site. Eyes records pageviews, outbound link clicks, engagement and Core Web Vitals without extra code.

## Track custom events

List your events once, and every `track()` call is checked against them.

```ts
// lib/eyes.ts
import { createEyes } from 'eyes-next';

type Events = {
    'Signup Completed': { plan: 'free' | 'pro' };
    'Purchase Completed': { plan: 'free' | 'pro' };
    'Docs Opened': undefined;
};

export const { track, useEyes } = createEyes<Events>();
```

```tsx
'use client';

import { track } from '@/lib/eyes';

export function SignupButton() {
    return <button onClick={() => track('Signup Completed', { plan: 'pro' })}>Sign up</button>;
}
```

`useEyes()` also returns `consent()`, `revokeConsent()`, `identify()`, `reset()`, `optOut()` and `optIn()` for a consent banner or a signed-in user.

`createEyes()` returns the same six functions next to `track`, so code outside React, such as the callback of a cookie banner, can call them without `window.Eyes`:

```ts
import { consent, revokeConsent } from '@/lib/eyes';

export const setConsent = (granted: boolean) => (granted ? consent() : revokeConsent());
```

Calls made before the tracker script has loaded are queued and sent in order once it has. The standalone functions and the ones from `useEyes()` share that queue, so an `optIn()` followed by a `consent()` arrives in that order.

## Identify signed-in users

Pass the signed-in user to the provider. The first pageview then carries their id, a user who signs in later is identified when the prop changes, and one who signs out is no longer named once the prop is `null` again.

```tsx
<EyesNextProvider siteId="123456789" user={user ? { id: user.id, email: user.email, name: user.name } : null}>
    {children}
</EyesNextProvider>
```

Your user id is sent with or without the `eyes_id` cookie, and nothing is stored in the browser. Without the cookie only the id is sent: the name and email follow once the visitor consents, or your backend sends them through the Events API. You decide which visitors you may identify: to identify only visitors who consented, pass `user` after they accept. An `identify()` call without an `id` waits for `consent()`. See [Identifying visitors](https://docs.eyes.dev/docs/tracking/identifying-visitors).

If you call `identify()` yourself instead of passing `user`, call `reset()` from `useEyes()` when the user signs out. The tracker keeps the id in memory until the page reloads, so without it the pages they visit next still carry it. `reset()` also ends the user's session, so what happens next on the site starts a new one and is not counted toward the user who left.

## Track revenue

Pass the payment as the third argument of `track()`, and Eyes credits the revenue to the source of the visit. The amount is in major units: `49.00` is 49 euros, not 49 cents.

```ts
track(
    'Purchase Completed',
    { plan: 'pro' },
    { revenue: { amount: 49.0, currency: 'EUR' }, transactionId: order.id },
);
```

- `transactionId` is your order or payment id. A payment with the same id counts once, so a reload of the thank-you page is not counted twice.
- `checkoutId` takes the checkout id of Stripe (`cs_live_...`) or Polar, so a payment your provider reports later is credited to this visit.

An invalid value is dropped and the event is still sent. Turn on `debug` to see why.

## Links

- [Next.js integration guide](https://eyes.dev/integrations/nextjs)
- [Documentation](https://docs.eyes.dev)
- [Custom events](https://docs.eyes.dev/docs/tracking/custom-events)
- [Consent and cookies](https://docs.eyes.dev/docs/tracking/consent-and-cookies)
- [eyes.dev](https://eyes.dev)

Questions or a bug to report? Email [support@eyes.dev](mailto:support@eyes.dev).

## License

MIT
