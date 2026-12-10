FF SlotForge — Server-backed production starter
===============================================

এই ZIP আগের browser-only demo নয়। এতে Node.js/Express backend, SQLite database, hashed password, server-side sessions, role checks, tournament, applications, wallet top-up, admin approval, room credentials, global messages এবং image upload আছে।

গুরুত্বপূর্ণ সীমাবদ্ধতা / লাইভ চালুর আগে
--------------------------------------
1) এটি একটি production starter codebase; আপনার hosting/server-এ deploy, configure, test এবং security review না করা পর্যন্ত public live-money service নয়।
2) bKash/Nagad-এর কোনো live merchant API এখানে connected নয়। User TrxID দেয়; Admin-কে নিজের official merchant app/account-এ payment যাচাই করে তারপর Approve করতে হবে। Wallet top-up এবং tournament slot application আলাদা flow ও আলাদা admin queue।
3) কোনো PIN/OTP নেওয়া হয় না।
4) Tournament entry fee, wallet balance, prize pool, payout/withdrawal, refund এবং dispute-এর পূর্ণ accounting ও payout integration আলাদা করে implement ও test করতে হবে। এই starter-এ wallet top-up credit আছে; tournament entry fee wallet থেকে debit বা prize payout এখনো নেই।
5) Garena-র official API/branding endorsement দাবি করা হয়নি। Tournament rules, permission, local law, payment provider terms এবং age requirements যাচাই করুন।
6) Admin credentials frontend বা এই README-তে রাখা হয়নি। Hosting-এর private Environment Variables-এ নিজের ADMIN_USERNAME ও ADMIN_PASSWORD সেট করুন। Admin credentials কখনো public client-side HTML/JS বা Git repository-তে রাখবেন না।

লোকালি চালানোর নিয়ম
-------------------
প্রয়োজন: Node.js 20 বা নতুন, npm

1. ZIP Extract করুন।
2. Project folder-এ terminal/command prompt খুলুন।
3. npm install
4. .env.example কপি করে .env বানান।
5. .env-এ SESSION_SECRET-এ অন্তত 32 অক্ষরের random secret দিন। ADMIN_USERNAME ও ADMIN_PASSWORD privateভাবে সেট করুন। PAYMENT_NUMBER=01898388465 দিন। WHATSAPP_NUMBER=8801701456388 দিন।
6. npm start
7. Browser-এ http://localhost:3000 খুলুন।
8. একই সাধারণ Login form ব্যবহার করুন। Admin credential দিলে server-side role অনুযায়ী Admin Panel খুলবে; Login page-এ আলাদা Admin label বা credential দেখানো হয় না।

ডেটা data/slotforge.sqlite-এ থাকে। নিয়মিত encrypted backup নিন। .env, data/ এবং uploads/ public Git repository-তে দেবেন না। HTTPS বাধ্যতামূলক; reverse proxy-তে secure cookie-এর জন্য Express trust proxy সেটিং deployment অনুযায়ী configure করতে হবে।

ফিচার
------
- সাধারণ user registration/login; bcrypt password hash; server-side session; login rate limit
- একই login form-এ hidden server-side admin role routing
- Tournament listing, Solo/Duo/Squad, fee, prize, slots, schedule
- Slot application: player name, UID, team, method, sender number, TrxID
- Admin application approve/reject; approved slot count; duplicate UID per tournament block
- Separate wallet top-up request and separate admin verify/credit queue
- Admin can create/edit/close tournaments, set Room ID/password
- Room details only visible to admin and approved applicants
- Global message with image upload to all signed-in account dashboards
- User list and admin audit log
- Floating WhatsApp icon; support phone number is not printed as visible text
- Payment number appears only after a logged-in user requests payment instructions

পরবর্তী production কাজ
----------------------
- Official bKash/Nagad merchant gateway credentials, callback/webhook signature verification এবং idempotency
- Wallet ledger, slot-fee debit, refunds, prize/payout accounting
- Email/phone verification, password reset, CSRF protection, stricter validation and monitoring
- Cloud object storage for uploads, malware/image validation, CDN
- Automated database backups, restore drill, uptime monitoring, HTTPS and deployment secrets
- Full test coverage and independent security review


UPDATE — ROOM PLAYER COUNT
প্রতিটি Tournament card এবং Admin Tournament Control-এ এখন 'Players confirmed for this room: X/Y' দেখাবে। X হলো ওই ম্যাচে Admin-approved player/application-এর সংখ্যা; Y হলো মোট slot capacity। এটি Free Fire game room-এর live connected-player count নয়—Garena-এর অনুমোদিত live room telemetry/API ছাড়া বাইরের ওয়েবসাইট থেকে বাস্তব in-game উপস্থিতি জানা যায় না। Room ID/Password আগের মতো শুধু Admin এবং approved participant দেখতে পারবে।

সর্বশেষ আপডেট — Tournament access, notices এবং ads
--------------------------------------------------
১) Room ID/Password কেবল ওই টুর্নামেন্টে Admin-approved application থাকা account-এ দেখানো হয়। Pending বা rejected application Room Details পাবে না।
২) Admin Panel > Tournament Control থেকে CS (Clash Squad) অথবা BR (Battle Royale), Solo/Duo/Squad format, map, entry fee, prize pool, slots এবং match date/time নির্ধারণ করুন।
৩) Admin Panel > Global Notices থেকে সাধারণ বা জরুরি নোটিশ প্রকাশ করুন। নোটিশ Home Page এবং লগইন করা user dashboard-এ দেখা যাবে।
৪) Admin Panel > Advertisement Zone থেকে একবারে সর্বোচ্চ ৬টি ছবি আপলোড করা যায়। Placement, destination URL, show/hide এবং delete নিয়ন্ত্রণ করা যায়।
৫) Tournament card-এ approved/paid player count এবং pending reservation আলাদা দেখায়; Pending + Approved application slot capacity reserve করে, যাতে একই শেষ slot একাধিকবার বিক্রি না হয়।

চালু করার আগে:
- Node.js 20 বা নতুন সংস্করণ ইনস্টল করুন।
- npm install চালান।
- .env.example কপি করে .env বানান এবং SESSION_SECRET ও ADMIN_PASSWORD-এ নিজের শক্তিশালী গোপন মান দিন।
- .env কখনো ZIP/GitHub-এ প্রকাশ করবেন না।
- npm start দিয়ে সার্ভার চালু করুন; /api/health খুলে health check করুন।
- Production deployment-এ HTTPS, persistent disk/SQLite data directory এবং uploads directory-এর persistent storage নিশ্চিত করুন।
- WhatsApp support নম্বর শুধু floating WhatsApp icon link-এ ব্যবহৃত হয়; পেজে নম্বরের লেখা দেখানো হয় না।

নোট: এই সফটওয়্যার নিজে Free Fire গেমের live room occupancy পড়তে পারে না। এখানে দেখানো count হলো SlotForge-এ approved player count; আসল গেম room-এর live player count নয়। Payment-ও বর্তমান build-এ admin manual verification-ভিত্তিক, official merchant API/webhook যুক্ত না করা পর্যন্ত স্বয়ংক্রিয় নয়।


পরীক্ষার অবস্থা
---------------
এই build-এর server.js ও browser JavaScript syntax check করা হয়েছে। এই working environment-এ npm dependencies install timeout হওয়ায় পূর্ণ backend process boot/integration test চালানো যায়নি। তাই hosting-এ npm install, npm start এবং /api/health যাচাই না করে এটিকে live production service হিসেবে ঘোষণা করবেন না।

============================================================
V4 UPDATE — DESIGN, AUTH PAGES & RAILWAY DEPLOYMENT NOTES
============================================================

এই সংস্করণে যা বদলানো হয়েছে:
- Home page-এ dark navy + purple neon + gold esports visual theme.
- Login এবং Create Account এখন আলাদা full-page screen; আর modal নয়।
- সাধারণ User login করলে User Dashboard-এ যাবে।
- Admin একই Login form ব্যবহার করবে; server role দেখে Admin Panel দেখাবে।
- Home page-এ Admin Panel দেখানো হয় না।
- Tournament card-এ Confirmed Players / Total Slots এবং Slots Left আলাদা দেখায়।
- Support floating button /support route দিয়ে WhatsApp-এ redirect করে; নম্বর পেজের লেখা হিসেবে দেখানো হয় না।
- Tournament API error হলে Home page-এ error message দেখায়; fake data দেখায় না।

RAILWAY DEPLOYMENT — জরুরি:
1) Railway-তে সঠিক Service খুলে Settings > Networking থেকে Generate Domain করো।
2) Settings > Deploy-এ Start Command `npm start` রাখো। Node.js 20+ ব্যবহার করো।
3) Variables-এ নিচের মানগুলো নিজে সেট করো:
   NODE_ENV=production
   SESSION_SECRET=<কমপক্ষে 32 অক্ষরের random secret>
   ADMIN_USERNAME=adminbn
   ADMIN_PASSWORD=<নিজের গোপন শক্তিশালী password>
   PAYMENT_NUMBER=01898388465
   WHATSAPP_NUMBER=8801701456388
4) Railway Volume যুক্ত করো এবং Mount Path `/app/data` দাও যাতে SQLite database ও sessions deploy-এর পর হারিয়ে না যায়।
5) Upload করা notice/ad image স্থায়ী রাখতে `/app/uploads`-এও persistent volume ব্যবহার করো, অথবা production object storage যুক্ত করো।
6) Deploy সফল হলে browser-এ `https://YOUR-DOMAIN/api/health` খুলে JSON `{ "ok": true, "service": "FF SlotForge" }` দেখো।
7) এরপর `/api/tournaments` খুলে tournament JSON response দেখো।

নিরাপত্তা ও বাস্তব ব্যবহারের সীমা:
- Admin password source code বা ZIP-এ রাখা হয়নি; Railway Variables-এ গোপনে সেট করতে হবে।
- `ADMIN_PASSWORD`-এ তোমার পছন্দের password দাও; production-এ শক্তিশালী password ব্যবহার করাই নিরাপদ।
- bKash/Nagad payment এখন manual merchant-account verification; automatic Merchant API integration নেই।
- Wallet top-up আলাদা request; বর্তমান slot application flow-ও আলাদা payment submission নেয়। Wallet balance থেকে slot fee auto-deduct এখনো implement করা হয়নি।
- Railway domain, environment variables, persistent volume এবং deployment logs না দেখে live site ঠিক হয়েছে বলা যাবে না।
- এই ZIP upload করলেই আগের Railway deployment নিজে থেকে update হবে না; GitHub repository-তে updated files push করে Railway redeploy করতে হবে অথবা নতুন source deploy করতে হবে।

Design reference: `design-reference.png` is the user-provided visual target only. It is not a screenshot of the running website and its sample counts are not real data.
