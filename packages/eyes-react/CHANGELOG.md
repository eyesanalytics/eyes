# eyes-react

## 0.7.0

### Minor Changes

- 4e7fa33: `track()` takes a third argument to report a payment: `track('Purchase Completed', props, { revenue: { amount: 49.00, currency: 'EUR' }, transactionId: 'order-1' })`. The amount is in major units, so `49.00` is 49 euros, not 49 cents. A payment with the same `transactionId` counts once, so a reload of the thank-you page is not counted twice. `checkoutId` takes the checkout id of your payment provider (Stripe or Polar), so a payment the provider reports later is credited to this visit. An invalid value is dropped and the event is still sent. The typed `track` of `createEyes()` and `useEyes()` take the same argument, and `eyes-types` adds the `Revenue` and `TrackOptions` types.

### Patch Changes

- Updated dependencies [4e7fa33]
  - eyes-types@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [359c92b]
  - eyes-types@0.6.0

## 0.5.1

### Patch Changes

- b3aeeca: The source of the tracker and both SDKs is now public at [github.com/eyesanalytics/eyes](https://github.com/eyesanalytics/eyes), and the npm pages link to it. Every package also ships its MIT licence file, and `eyes-types` has a README.
- Updated dependencies [b3aeeca]
  - eyes-types@0.5.1

## 0.5.0

### Minor Changes

- 270cfe4: `useEyes()` and `createEyes()` now return `consent()`, `revokeConsent()` and `identify(traits)`, so a consent banner and a signed-in user can reach the tracker without `window.Eyes`. Calls made before the tracker script has loaded are queued and sent in order once it has, so a `consent()` followed by `identify()` is never dropped. `EyesProvider` and `EyesNextProvider` also take a `cookieDomain` prop, such as `.example.com`, to share the `eyes_id` cookie with your subdomains.

### Patch Changes

- ea266f5: Both packages now ship a README with install steps and a minimal example, and their `package.json` has a `homepage`, a `bugs` address and wider `keywords`, so the npm page explains the package and links to eyes.dev.
  - eyes-types@0.5.0

## 0.4.1

### Patch Changes

- Updated dependencies [13c3517]
  - eyes-types@0.4.1

## 0.4.0

### Minor Changes

- 2417ede: Add `optOut()` and `optIn()`, so a visitor can object to tracking. `useEyes()` returns both. While a browser is opted out, the tracker sends nothing.

### Patch Changes

- Updated dependencies [9d204f0]
- Updated dependencies [69dacad]
- Updated dependencies [2417ede]
  - eyes-types@0.4.0

## 0.3.1

### Patch Changes

- 99d7ccb: Queue `track()` and `page()` calls made before the tracker script has loaded and send them once `EyesProvider` has initialised it. A call from a page's mount effect on a full page load, such as a `Signup Completed` event on a thank-you page, used to be dropped without a warning, because React runs the page's effects before the provider adds the script tag. The queue keeps at most 100 calls, so a page where the script never loads (ad blocker) does not grow it forever.
  - eyes-types@0.3.1

## 0.3.0

### Patch Changes

- eyes-types@0.3.0

## 0.2.0

### Minor Changes

- e62f787: Add `siteId` support: `EyesConfig` (eyes-types) and the `EyesProvider` props (eyes-react) now accept a `siteId`, which seeds the tracker config. The provider no longer reinitializes the config ref on every render, and `endpoint` is applied only when explicitly set.

### Patch Changes

- Updated dependencies [e62f787]
  - eyes-types@0.2.0

## 0.1.1

### Patch Changes

- 6ac5603: Default to Eyes ingress url
- Updated dependencies [6ac5603]
  - eyes-types@0.1.1
