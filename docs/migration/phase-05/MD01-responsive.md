# MD-01-13 — Responsive layout and themes
Tested in isolated Chromium with actual HTTPS login and synthetic MySQL data.
- Light/dark and reload persistence: 360, 390, 768, 1024, 1440, 1920, 2560 px. No document-level horizontal overflow in those cases.
- Browser-local light/dark/system choice is independent of server appearance schema. Existing custom font, size and palette settings are retained. Static whitelisted bootstrap sets the HTML theme before hydration; only HTML attribute hydration differences are suppressed.
- Shared primitives inherit the dashboard theme instead of forcing light. No user-provided code or HTML is accepted.
- Restored desktop topbar visibility (pre-existing CSS hid it). Mobile drawer Escape/focus trapping and focus return, command dialog Ctrl/Meta+K, local widget controls, notification modal, sidebar collapse persistence tested.
- Reduced-motion CSS disables dashboard transitions/animation; browser runs use reduced motion.
- Screenshots: [light desktop](md01/screenshots/light-1440.png), [dark desktop](md01/screenshots/dark-1440.png), [light mobile](md01/screenshots/light-360.png), [dark mobile](md01/screenshots/dark-360.png).
- Full browser run: 35 PASS, 0 FAIL, no recorded console exceptions/errors or unexpected request failures. Five further notification-preference browser assertions pass; additional runtime/security tests are documented separately. One deliberate 503 fixture tests the error UI; no unexpected HTTP errors.
Provider values remain explicitly unavailable where no fresh collector exists. Synthetic screenshots do not establish production parity or host monitoring.
