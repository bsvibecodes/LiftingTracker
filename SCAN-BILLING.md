# LiftingTracker scan subscriptions

A signed-in account gets 3 successful meal-photo estimates per Eastern calendar day. A paid account gets 10 total. Upgrading does not reset usage. Manual logging and UPC lookup are separate. Non-food results and failed estimates release the reservation. A client timeout may still count if the server finishes successfully. The new counter starts fresh at cutover.

## Release setup

1. In Stripe test mode create a recurring USD 2.99 monthly price for 10 daily food scans. Use Stripe Tax with personal-use SaaS (txcd_10103000) and exclusive tax behavior. Complete business details and applicable registrations in Stripe Tax before launch. Verify address collection and tax calculations in test mode. Use per-unit licensed pricing without quantity transformations. Enable card payments and the customer portal with cancellation at period end and payment method updates. Do not enable arbitrary plan changes. Repeat in live mode before production.
2. Use Vercel's protected environment variable settings. Set STRIPE_SECRET_KEY and STRIPE_SCAN_PRICE_ID for each environment, using test values for previews and live values for production. Set FIREBASE_SERVICE_ACCOUNT_JSON to the private credential JSON for a dedicated server identity with Firestore data access in lifting-tracker-519202. Set GEMINI_API_KEY to the server-only Gemini API credential with access to gemini-3.1-flash-lite. Never place these in public assets, a commit, logs or chat. Restrict preview credentials to trusted code.
3. Deny client reads and writes to privateScanAccounts and privateScanAccountsTest in Firestore rules. Check overlapping allow rules. Server access uses IAM. Remove direct client access to the old Firebase AI Logic route at cutover so older builds cannot continue using the old quota. Test the chosen hosted domain with Firebase Authentication.
4. Run npm test. Redeploy with the environment configured. Verify test checkout, cancellation, renewal, portal access, declined payment and quota rollover with a dedicated account. Confirm new scans work after sign-in, including on a second device. Check the mobile camera and the return to Nutrition after Stripe. Promote only after these checks pass.

## How access works

The server verifies the Firebase ID token and loads a private customer mapping. It checks current Stripe subscription status on demand, including every scan. Only active subscriptions on the exact configured price qualify. A checkout redirect never grants access. No webhook endpoint or webhook signing secret is required. Stripe outages may temporarily prevent scans for accounts with billing records. A scheduled cancellation stays active through its paid term.

The server sends the image and optional meal weight to Gemini. Stripe receives an opaque account reference and checkout information, never the photo or nutrition history. Review privacy disclosures and service terms before launch. Firestore holds the usage counter, short-lived pending slots and Stripe customer ID. No provider keys are needed to run tests with doubles.
