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
You walk through the shop and the street in front of it in first person.

1. Enter a name and create a shop. Send your friend the link or the 6-digit code (top bar).
2. Take a carton from the storage rack on the left wall. Walk to a shelf and hold the green button to put items in.
3. Tap the Closed sign on the door to open.
4. Customers line up at the counter. Serve them: scan every item, then count out the change or type the card amount.
5. Order booster boxes on your phone (Order), carry them in from the door, sell the packs or tear them open.
6. Together: open packs together, Rare Pull-off, trading, card tournament, compare, challenges, visits.
7. Build: shelves, decorations, expansions, upgrades, employees.
8. Go outside: walk out of the door into the street. Cars stop for you.
9. Some customers smell and drive the others away. Tap them, or stand close and hold 🧴 Spray.
10. Open packs yourself: from a shelf, from the carton you carry or from storage (🎁), swipe to rip, swipe through the cards.

11. Market: card prices move every two minutes and react to news and sales. Auction house (3 minutes to 8 hours), trade board for all shops, grading from 1 to 10.
12. Goals: daily gift, three daily quests, 20 achievements, team challenges. Album rewards are in the binder.
13. Customers differ: kids, collectors, hagglers, people in a hurry, grandmas, big spenders, streamers and shoplifters (tap those to catch them).
14. Friends: add each other by friend code, visit with one tap, trade live with visitors. The creator can allow up to four owners.
15. The game speaks German and English (☰ > language); it starts in the language of the browser.

Collectors marked 🤖 in the auction house are run by the server. Everybody else is a real player.

Phones play **sideways** (landscape): joystick bottom left, action buttons bottom right, menu top right. Held upright, the game asks you to turn the phone (you can still choose to play upright). Android turns itself if the browser allows it; on an iPhone, switch off the rotation lock.

Touch: joystick to walk, drag to look around, tap things to use them.
PC: WASD to walk, click empty space to look with the mouse (or drag), click or E to use, Q to put a carton back,
arrow keys to walk and turn, Esc to close. The 3D view needs WebGL.

## Good to know
- The shop runs only while an owner is in it. Nothing happens to it while you are away.
- A shop has two owners. Others can visit with the visit code and buy singles.
- Your player is tied to your browser. Use "Copy my player link" to move to another device or to back it up.
- The server decides prices, sales, pack contents, trades and battles. It also checks movement.

## Tests
    npm test                                   # two-player server tests
    NODE_PATH=$(npm root -g) npm run test:e2e  # two real browsers (needs Playwright + Chromium)


## Tests

    npm test                                            # server rules, saving, restart, old saves
    NODE_PATH=$(npm root -g) node test/e2e.js           # two devices, original features (needs Playwright)
    NODE_PATH=$(npm root -g) node test/e2e-new.js       # two shops, market, grading, friends, haggling
