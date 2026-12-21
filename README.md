# Foil & Friends: online co-op card shop

Two players, two devices, one shop, over the internet. Phones, tablets and PCs play in the browser.
All creatures and card art are original.

## Put it online (needed to play from two places)

The game is a server. Until it runs on a host, there is no link to send.

### Free: Render + Upstash
1. Put this folder in a GitHub repository (or branch).
2. At upstash.com create a free Redis database (pick an EU region). Copy its REST URL and REST token.
3. At render.com choose New > Blueprint, pick the repository and branch, and paste the two values.
4. Open the address Render gives you. That is your game.

Without the two Upstash values a free Render server loses all saves whenever it sleeps.
It sleeps after 15 minutes without players, and waking it takes about a minute.

### Paid, no database needed: any host with a permanent disk
Railway, Render with a disk, Fly.io or your own server. Use the Dockerfile and mount a volume at `/data`.
The game then saves to SQLite in that folder.

## Run it on a computer
Needs Node.js 22.13 or newer. Nothing to install.

    node server.js          # then open http://localhost:3000

## How to play
1. Enter a name and create a shop. Send your friend the link or the 6-digit code (top bar).
2. Tap a shelf to stock it, then tap the Closed sign to open.
3. Customers queue at the counter. Walk there and ring them up.
4. Order booster boxes under Stock, unpack them at the door, sell the packs or open them.
5. Together: open packs together, Rare Pull-off, trading, card tournament, compare, challenges, visits.
6. Build: shelves, decorations, expansions, upgrades, employees.

Controls: tap or click to walk and use things, joystick on touch screens, WASD or arrows on PC,
E for the yellow action button, Esc to close.

## Good to know
- The shop runs only while an owner is in it. Nothing happens to it while you are away.
- A shop has two owners. Others can visit with the visit code and buy singles.
- Your player is tied to your browser. Use "Copy my player link" to move to another device or to back it up.
- The server decides prices, sales, pack contents, trades and battles. It also checks movement.

## Tests
    npm test                                   # two-player server tests
    NODE_PATH=$(npm root -g) npm run test:e2e  # two real browsers (needs Playwright + Chromium)
