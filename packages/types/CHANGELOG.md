# eyes-types

## 0.9.0

### Minor Changes

- 82b13ff: `revenue` in the third argument of `track()` takes `items`, the products a payment was for: `track('Purchase Completed', undefined, { revenue: { amount: 2300, currency: 'EUR', items: [{ id: 'cw30-150', name: 'Pallet forks', price: 1100, quantity: 2 }] }, transactionId: 'order-1042' })`. Each item has an `id`, a `name` or both, the `price` of one in major units and a `quantity` (1 when left out), up to 100 items. The Revenue report splits the amount over them by price times quantity, so shipping and discounts are spread too. `amount` may be left out to report the sum of the items. `eyes-types` adds the `RevenueItem` type, and `Revenue.amount` is now optional.

## 0.8.1

## 0.8.0

### Minor Changes

- 148d52b: `EyesProvider` and `EyesNextProvider` take a `user` prop for the signed-in user, such as `user={{ id: user.id }}`. Pass it once: every event carries their id from then on, so `track()` never needs it. The provider identifies a user who signs in later, and when the prop is empty again it calls the new `reset()`, which stops naming them and ends their session. `useEyes()` returns `reset()` too.

  `identify()` with your user `id` no longer waits for the `eyes_id` cookie, so only identify visitors you may identify. Nothing is stored in the browser, and before consent only the `id` is sent: name, email and other traits follow after `consent()`. To identify only visitors who consented, pass `user` and call `identify()` after they accept. The tracker script brings this to sites on an earlier SDK version too.

  `id` in `IdentifyTraits` is now optional, and an `identify()` without one made before consent is sent after `consent()` instead of being lost. An `id` of `undefined`, `null`, `NaN`, `[object Object]`, `true` or `false` is ignored: that is what a missing user turns into in code like `String(user?.id)`.

## 0.7.0

### Minor Changes

- 4e7fa33: `track()` takes a third argument to report a payment: `track('Purchase Completed', props, { revenue: { amount: 49.00, currency: 'EUR' }, transactionId: 'order-1' })`. The amount is in major units, so `49.00` is 49 euros, not 49 cents. A payment with the same `transactionId` counts once, so a reload of the thank-you page is not counted twice. `checkoutId` takes the checkout id of your payment provider (Stripe or Polar), so a payment the provider reports later is credited to this visit. An invalid value is dropped and the event is still sent. The typed `track` of `createEyes()` and `useEyes()` take the same argument, and `eyes-types` adds the `Revenue` and `TrackOptions` types.

## 0.6.0

### Minor Changes

- 359c92b: `identify()` accepts a numeric user id, so `String(user.id)` is no longer needed

## 0.5.1

### Patch Changes

- b3aeeca: The source of the tracker and both SDKs is now public at [github.com/eyesanalytics/eyes](https://github.com/eyesanalytics/eyes), and the npm pages link to it. Every package also ships its MIT licence file, and `eyes-types` has a README.

## 0.5.0

## 0.4.1

### Patch Changes

- 13c3517: Add the `SentEvent` type: a tracker event as it goes over the wire, with the `sentAt` browser time the tracker stamps on every event when its batch is sent, so the server can correct event timestamps for a browser clock that runs wrong.

## 0.4.0

### Minor Changes

- 2417ede: Add `optOut()` and `optIn()`, so a visitor can object to tracking. `useEyes()` returns both. While a browser is opted out, the tracker sends nothing.

### Patch Changes

- 9d204f0: Add the `consent_granted` event type, which the tracker sends when a visitor gives consent, so a `beforeSend` hook can see it alongside `consent_revoked`.
- 69dacad: Add an optional `pageLoadId` to tracker events: a random id per page load, the same for every event the document sends. The server uses it to file engagement and vitals on the visit their pageview joined, now that sessions are derived on the server instead of per browser tab.

## 0.3.1

## 0.3.0

## 0.2.0

### Minor Changes

- e62f787: Add `siteId` support: `EyesConfig` (eyes-types) and the `EyesProvider` props (eyes-react) now accept a `siteId`, which seeds the tracker config. The provider no longer reinitializes the config ref on every render, and `endpoint` is applied only when explicitly set.

## 0.1.1

### Patch Changes

- 6ac5603: Default to Eyes ingress url
