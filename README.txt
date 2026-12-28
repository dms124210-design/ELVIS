SONIC PRO — DEPLOYMENT-READY SOURCE
==================================

PUBLIC FOLDER
-------------
All browser-facing HTML, CSS, JavaScript, images, fonts, icons, service-worker files, and safe public JSON assets are now under public/. The Express server serves public/ and keeps private backend files (site/, lib/, local database, bot-sessions/, and environment files) outside the public web root.

RECOMMENDED: FULL APP DEPLOYMENT
-------------------------------
Use Render or Railway for the complete application. This project includes render.yaml and railway.json.
  1. Push this folder to a Git repository.
  2. Create a Web Service on Render (or a service on Railway) from that repository.
  3. Build command: npm install
  4. Start command: npm start
  5. Configure environment variables from .env.example in the host dashboard.
  6. Set SITE_URL to the deployed HTTPS URL.
  7. Configure TURSO_URL and TURSO_TOKEN for persistent database storage.
  8. Add any provider credentials you actually use.

VERCEL AND NETLIFY
------------------
vercel.json and netlify.toml publish the public/ frontend as a static site. This serves the HTML/assets, but DOES NOT run the Express API, authentication, database, file uploads, or persistent WhatsApp pairing engine. Those features require the Node backend to run separately on Render/Railway (or another persistent Node host), plus a frontend API-base/proxy configuration. Do not treat a successful static deployment as a fully working app.

IMPORTANT HOSTING LIMITS
------------------------
- Vercel/Netlify serverless functions are not suitable as the only host for the current long-lived Baileys pairing sockets and local session folders.
- Do not use the local SQLite file as production storage on ephemeral/serverless hosts. Use Turso (or another supported persistent database).
- User uploads and bot session files need persistent storage. Configure persistent disks/object storage as appropriate for the chosen backend host.
- Keep .env and all secret keys out of Git and out of public/.

LOCAL RUN
---------
  npm install
  cp .env.example .env
  npm start
Then open http://localhost:3000

WHAT EACH .env KEY DOES
-----------------------
PORT                  port the server listens on (default 3000)
SITE_URL              public URL of your site (used for OAuth redirects / payment return)
SESSION_SECRET        random long string (signing / hardening)
TOKEN_TTL_DAYS        how long login tokens live (default 30)
TURSO_URL             libsql://… database URL from turso.app — leave empty for local SQLite
TURSO_TOKEN           Turso auth token
LOCAL_DB_FILE         local sqlite file when TURSO_URL is empty (data/sonicpro.db)
ADMIN_EMAIL           your email — this account becomes admin on register/login
ADMIN_USERNAME        your username — same
ADMIN_NUMBER          your WhatsApp number (digits, country code) — same
HEROKU_API_KEY        Heroku API key (dashboard.heroku.com/account → API Key) — used by lib/herokuapi.js
HEROKU_REGION         eu | us
BOT_GIT_URL           git repo of your WhatsApp bot (deployed to each Heroku app)
BOT_GIT_BRANCH        branch (main)
BOT_APP_PREFIX        prefix for generated Heroku app names (sonicpro-bot)
KORAPAY_SECRET_KEY    Korapay secret key — coin top-ups + premium checkout
KORAPAY_PUBLIC_KEY    Korapay public key
KORAPAY_WEBHOOK_SECRET  webhook secret (verify payment callbacks)
FLUTTERWAVE_SECRET_KEY / FLUTTERWAVE_PUBLIC_KEY   optional second provider
PAYSTACK_SECRET_KEY / PAYSTACK_PUBLIC_KEY         optional third provider
PAYMENTS_LIVE         true → checkout endpoints return real payment URLs
PREMIUM_PRICE_NGN     premium price per month (default 2500)
GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET   optional "Sign in with Google"
TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY optional Cloudflare Turnstile on the deploy form
VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT  optional web-push keys

No payment key set? Payments stay in "not live" mode and the frontend shows its
"payments coming soon" state instead of failing.

DATABASE TABLES (auto-created on first start)
---------------------------------------------
users, sessions, bots, coin_transactions, coin_spending, gifts_catalog, gift_events, gift_tips,
decorations, user_decorations, payments, followers, likes, notifications, announcements,
community_messages, dm_messages, settings, api_keys, redeem_codes, redeem_uses, ratings, reports,
task_completions, spins, ad_tokens, push_subs, viewers, events, auth_codes, auth_attempts

The 69 avatar decorations and the 8 gift items are seeded automatically from data/decor.json and
data/gifts-catalog.json on first run.

MAIN API ROUTES (all return { success, sound: 'success'|'error', ... })
-----------------------------------------------------------------------
Auth:      POST /api/register  /api/login  /api/logout   GET /api/me  /api/settings
           GET /api/auth/google/start   POST /api/auth/exchange
Profile:   POST /api/profile/edit /api/profile/update /api/profile/photo /api/profile/cover
           /api/profile/cover/remove /api/profile/privacy /api/profile/accent
           GET /api/profile/viewers   POST /api/profile/delete-request /api/profile/delete-cancel
           GET/POST/DELETE /api/me/apikeys
Social:    GET /api/users/search  GET /api/users/:username  GET /api/users/:username/followers
           POST/DELETE /api/users/:username/follow   POST /api/users/:id/like
Coins:     GET /api/coins/packages /api/coins/history /api/coins/balance  POST /api/coins/hide
           POST /api/coins/topup/initiate   GET /api/payments/status/:ref  /api/payments/open
           GET /api/redeem/peek  POST /api/redeem
Premium:   GET /api/premium/check /api/premium/overview /api/premium/pay-info
           POST /api/premium/pay/initiate /api/premium/refill/initiate /api/premium/activate
Deploy:    GET /api/pair-token  POST /request-pairing  POST /api/pair-qr
           GET /api/my-bots  POST /api/bots/status
           POST /api/bots/:id/restart  /api/bots/:id/settings  DELETE /api/bots/:id
           GET /sessions  DELETE /session/:id  POST /api/spaces/buy
Gifts:     GET /api/gifts/catalog /api/gifts/inbox /api/gifts/leaderboard
           POST /api/gifts/give /api/gifts/send /api/gifts/seen
           GET /api/gifts/event/:id /api/gifts/profile/:username /api/gifts/post/:postId
           /api/gifts/ann-queue
Decor:     GET /api/decor  GET /api/decor/map  POST /api/decor/buy  POST /api/decor/wear
Spin:      GET /api/tasks  POST /api/spin /api/tasks/complete /api/spin/ad/start|finish|cancel
           /api/adcoin/start|finish|cancel
Community: GET /api/community/messages /since /live /unread /pinned /stickers /people
           POST /api/community/message  PUT/DELETE /api/community/message/:id
           POST /api/community/react /read /typing
Notifs:    GET /api/notifications  POST /api/notifications/read  GET /api/announcements
           GET /api/ann/posts  /api/ann/unread /api/ann/seen
Rewards:   POST /api/rewards/claim /api/rating  GET /api/app/claim-coin  /api/stats/deploys
           /api/testimonials /api/bot-commands
Admin:     GET /api/admin/dashboard /users /bots /premium /reports /ratings /settings /heroku
           PATCH /api/admin/users/:id   POST /api/admin/users/:id/coins|ban|unban|pro|addspaces
           POST /api/admin/premium/grant|revoke   POST /api/admin/announcements
           POST /api/admin/broadcast   GET/POST /api/admin/redeemcodes

HOW PAIRING WORKS (matches app/deploy.js)
------------------------------------------
1. Deploy screen → GET /api/pair-token → { token }
2. User types number with country code → POST /request-pairing
   { phoneNumber, deviceId, username, pairToken, mode }
3. Server creates a bots row (status 'pairing') and starts a Baileys socket:
     mode 'code' → sock.requestPairingCode(number) → { pairingCode: "ABCD-EFGH" }
     mode 'qr'   → QR string stored on the bot, polled via POST /api/pair-qr { qrToken } → { qr }
4. In WhatsApp the user opens Linked devices and enters the code / scans the QR.
5. Socket emits 'open' → bots.status becomes 'connected'; the app polls /api/bots/status.
6. Restart: POST /api/bots/:id/restart (Heroku restart if an app name + HEROKU_API_KEY exist,
   otherwise the local socket is restarted). Delete: DELETE /api/bots/:id.
7. Sessions are stored under bot-sessions/<botId>/ (Baileys multi-file auth state).

PRODUCTION NOTES
----------------
- Put this behind HTTPS (Caddy/Nginx) — camera/QR and service workers need a secure origin.
- Back up data/sonicpro.db (or use Turso for a hosted DB).
- Keep .env private; never commit it.
