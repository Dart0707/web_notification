# Push Lab

A small Next.js web push app for testing notifications on a phone. After you
enable notifications, the server saves this device's subscription and sends a
test push. The service worker displays notifications even when the web app is
closed.

## What you need

- Node.js 20+
- A Vercel project using this repository
- An Upstash Redis database connected to the Vercel project
- A phone browser that supports web push

The app does not keep subscriptions in server memory: Vercel functions can stop
between requests, so subscriptions are stored in Upstash Redis.

## Configure

1. Install the dependencies with `npm install`.
2. Generate a VAPID key pair:

   ```bash
   npx web-push generate-vapid-keys
   ```

3. Create an Upstash Redis database, then copy its REST URL and token.
4. Copy `.env.example` to `.env.local` for local testing, and set:
   - `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` from the generated key pair.
   - `VAPID_SUBJECT` to a contact URI such as `mailto:you@example.com`.
   - `PUSH_API_KEY` to a long, random secret used to authorize later sends.
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from Upstash.
5. Add the same variables to the Vercel project's Environment Variables and
   redeploy. Keep the private VAPID key, Redis token, and API key secret; never
   add them to browser code or commit them.

## Test on your phone

1. Open the deployed HTTPS URL on your phone.
2. On iPhone/iPad, use Safari's **Share → Add to Home Screen**, then launch the
   installed app. Web push on iOS/iPadOS requires version 16.4 or later and
   permission requested from a Home Screen web app.
3. Tap **Enable notifications** and allow the permission prompt. The app saves
   the device subscription and sends an initial test notification.
4. Close the app. To send another notification later, enter `PUSH_API_KEY` in
   the page's **Remote test** section and click **Send test notification**.
   The second form lets you enter a custom message and choose one device or all
   devices; opening its recipient dropdown fetches the subscribed devices. The
   key is kept only in the page's memory and sent over HTTPS to the protected
   API. You can also call the API from a trusted server or terminal:

   ```bash
   curl -X POST "https://YOUR-DEPLOYMENT.vercel.app/api/push/send" \
     -H "Authorization: Bearer YOUR_PUSH_API_KEY" \
     -H "Content-Type: application/json" \
     -d '{"title":"Hello from the API","body":"This arrives while the app is closed.","url":"/"}'
   ```

   A successful response includes the number of devices sent to. The API key
   is intentionally server-side only; do not put it in the app's JavaScript.

## API

- `GET /api/push/public-key` — returns the public VAPID key for the browser.
- `POST /api/push/subscribe` — stores a browser subscription and sends its
  initial test push. Called by the app after the user grants permission.
- `POST /api/push/send` — sends a notification to saved devices. Requires
  `Authorization: Bearer <PUSH_API_KEY>`. JSON body:

  ```json
  {
    "title": "A notification",
    "body": "Sent by the API, even when the app is closed.",
    "url": "/",
    "targetId": "optional-device-id-from-the-targets-endpoint"
  }
  ```

  The `url` must be a same-site path beginning with `/`. Omit `targetId` to
  notify all saved devices.
- `GET /api/push/targets` — returns stable, non-sensitive device IDs and labels
  for subscribed devices. Requires `Authorization: Bearer <PUSH_API_KEY>`.
  Pass one returned ID as `targetId` to `POST /api/push/send` to send to only
  that device; omit it to send to all devices.

Web push delivery is handled by the browser's push service and the operating
system. The phone must be online, notifications must remain allowed, and the
subscription can expire; visit the app again to register a renewed subscription.
