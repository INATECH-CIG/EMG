# ⚡ Merit Order Game

A browser-based classroom game that teaches one idea: **every producer bids into the market, and the market is cleared in merit order.**

Each student gets **one random power plant**. Every round they decide at which price (€/MWh) to offer its electricity.
The market sorts all bids from cheapest to most expensive and accepts them until demand is covered. The last accepted bid sets the
clearing price. After each round the projector shows the merit-order curve, the clearing price and a ranking by profit.

There is no investment, no budget and no shop. It is meant as a first, simple look at how electricity markets work.

It is a static website (HTML + JavaScript, no build step), so it runs on **GitHub Pages**.
Real-time sync between the students' phones and the instructor's screens goes through a free **Firebase Realtime Database**.

## Quick start: try it locally (no setup)

With `firebaseConfig = null` in `js/config.js`, the game runs in **local demo mode**:
data lives in your browser's localStorage and syncs between tabs of the same browser.

```bash
python -m http.server 8000
```

Open <http://localhost:8000/host.html>, create a game, then open the join link in a few more tabs
(each tab is a separate player). ES modules don't load from `file://`, so you need the local server.

## Classroom setup (one-off, about 10 minutes)

1. **Firebase:** <https://console.firebase.google.com> → Add project → Build → Realtime Database → Create database (locked mode).
   Paste [database.rules.json](database.rules.json) into the **Rules** tab and publish.
   Project settings → Your apps → Web (`</>`): copy **only the `firebaseConfig = { … }` object** into [js/config.js](js/config.js).
   It must contain `databaseURL`. The web config is not a secret, so it's fine to commit it.
2. **GitHub Pages:** push the folder to a repository, then Settings → Pages → Deploy from branch `main`, folder `/ (root)`.

**Instructor guide:** [docs/instructor-guide.html](docs/instructor-guide.html) is a short slide deck (open it in a browser, arrow keys to move,
Ctrl+P for a PDF) that walks you through running one game in eight steps, from preparing the screens to deleting the data,
and ends with questions to discuss with students.
It follows Naegle, [*Ten simple rules for effective presentation slides*](https://doi.org/10.1371/journal.pcbi.1009554) (PLoS Comput Biol, 2021):
one message per slide stated in its heading, few words, a screenshot on most slides, large high-contrast type, no animation,
and the details in backup slides after the end.

## Instructor password

Password: **`EMG-INATECH`**

The **Instructor** card on the landing page (`index.html`) asks for it once per browser. It unlocks the **Host a game** button
and the instructor guide; opening `host.html` or `docs/instructor-guide.html` directly in a locked browser goes back to the landing page.
**Lock again on this computer** on the card locks it again.

It is **not a security measure**: the site is static, and the password is in this README and in [js/hostlock.js](js/hostlock.js).
Its only purpose is that a new host reads this README (what the game does, and where the players' data goes, below) before running a game.
To change it, edit `PASSWORD` in [js/hostlock.js](js/hostlock.js) and this section.

## Where the data is stored

* **Firebase Realtime Database (Google).** Everything a game needs: settings, the students' company names, their plants, bids, results and
  timestamps, under `games/<CODE>`. The region is part of `databaseURL` in [js/config.js](js/config.js); this copy uses
  `europe-west1` (Belgium). No accounts, no e-mail addresses. Loading the page and the database also sends each device's IP address to Google.
* **Company names, not real names.** The join screen suggests a name such as *Swift Otter Power* (🎲 for another). Students may change it,
  but the screen asks them not to use their real name, and says in one line what is stored and for how long.
* **Open per game code.** The [rules](database.rules.json) let anyone who knows a 4-letter code read and write that game.
* **Deleted after class, locked after 4 hours.**
  * **Delete game data** on the host's *Game over* panel removes the whole game at once. Download the CSV first if you need it.
  * The host's browser remembers the games it created and deletes those older than 4 hours each time `host.html` is opened.
  * The [rules](database.rules.json) refuse reading and changing a game 4 hours after its `meta/createdAt`; deleting stays allowed.
    So students' links stop working, and a later game that draws the same code deletes the old one first.
  * Not covered: a game whose host never opens `host.html` again stays in the database, locked. Delete such games in the Firebase console
    (the `games` node). To change the 4 hours, edit `GAME_MAX_AGE_H` in [js/store.js](js/store.js) and `14400000` (ms) in the rules.
  * After changing [database.rules.json](database.rules.json), paste it into the console's **Rules** tab again and publish.
* **In the browser.** A student's identity is in `sessionStorage` of their tab. The host's browser keeps the last game code, the advanced
  settings, the screen choice, text size, theme and the password unlock in `localStorage`. In local demo mode (`firebaseConfig = null`)
  the whole game lives in `localStorage` and never leaves the computer.
* **CSV download.** `Download results (CSV)` saves a file on the host's computer only.

## Running the game in class

| Page | Who sees it | What it shows |
|---|---|---|
| `host.html` | **you only** (laptop) | Create the game, start and close rounds, live bids of every player |
| `screen.html` | **the class** (projector) | Join code and QR, who has bid, merit order, clearing price, ranking. No private data. Open it with the **📽️ Open projector screen** button. |
| `play.html` | each student (phone or laptop) | Their plant, the bid form, their result |

Flow: create the game in `host.html` → students join and each get a random plant → **Start game** (set the demand) →
students bid → **Close bidding & clear market** → results on the projector → **Open bidding for round 2** → … → **Finish game**.

**One or two screens.** On the *New game* form choose how you show the game; you can switch at any time on the host page.

* **Two screens** (laptop + projector): `host.html` stays on your laptop with the live bids; `screen.html` goes on the projector
  (Windows + P → *Extend*, drag the window over, F11).
* **One screen**: `host.html` itself becomes the class view, in projector type with A−/A+ text size. Your buttons sit in a slim sticky
  bar on top. Every plant's costs and the live bids are in a closed **Host only** panel, which closes again at every phase change.

If the host tab is closed or reloaded, open `host.html` again and click **Resume**: all state is in the database.
Students who reload keep their identity (it is stored per browser tab).

### Settings

| Setting | Default | Notes |
|---|---|---|
| Number of rounds | 3 | |
| Pricing rule | Pay-as-clear | **Pay-as-bid** pays every accepted plant its own bid. Try it in a second game. |
| Computer players | 5 | 0 to 40. They get a plant like the students. More can be added (up to 40) in the lobby or between rounds. |
| How computer players bid | Competitive | *Competitive* bids marginal cost. *Mixed* alternates competitive and random. *Random* bids anything from 0 to about twice the marginal cost. Players added in the lobby bid competitively; change each one in the lobby list. |

### Advanced settings (optional)

Open **Advanced settings** on the *New game* form to change the plants. The defaults are the values in the table below,
so a game created without touching them plays exactly as before. Your last advanced settings are remembered in this browser.

| Setting | What it does |
|---|---|
| **1 · Start from a data set** | *Game defaults* or **PyPSA technology-data** for 2020, 2025, 2030, 2035, 2040 or 2050 (see below). Set the **CO₂ price** (€/t), the **discount rate** (only changes the LCOE) and a **spread** (±%: each plant draws its own costs in that band), then press **Fill table**. A line under the bar says where the table's numbers come from and whether you changed them by hand. |
| **🧮 How?** (per technology) | Opens a calculator with the engineering inputs (investment, fixed and variable O&M, fuel price, efficiency, CO₂ intensity, plant size, full-load hours, lifetime), the source of each one, and how marginal cost, capex, opex and LCOE follow from them. Change an input, see the result, **Use these values** puts them in the table. |
| **Merit-order preview** | Under the table: the technologies sorted by marginal cost with the current values. |
| **Use** | Untick a technology to leave it out of the game. |
| **Max plants** | How many players (computer players included) can get that type. Empty = no limit. When every type is full, new players see "All plants are taken". |
| **Capacity, marginal cost, opex, capex** (min – max) | Each plant draws its own value in the range. Same number twice = a fixed value. LCOE is computed from the drawn values. |
| **Availability** (% of capacity, min – max) | Drawn again every round, like the weather. 100–100 = always fully available. |
| **3 · The student's plant card** | One list of every field that can appear on the plant card, each with a tick box (students see it) that folds open to set its value per technology. One field is open at a time. *Basic*: marginal cost, opex, capex (the same values as the table, kept in step) and LCOE (calculated). *From the data*: CO₂ emissions, CO₂ cost, fuel cost, efficiency, lifetime, full-load hours, calculated from the data set and recalculated when you fill the table again. *Your own*: **+ Add your own field** (e.g. *Year built*, *Location*) with a name, optional unit and explanation, and per technology a number (`50`), a range (`40-60`, drawn per plant) or any text; empty = not shown for that type. Technology and capacity are always shown; the host page shows everything. |
| **Student view preview** | Next to step 3: a small copy of the student's plant card for a technology of your choice, updated as you tick fields or change values. Example values are the middle of each range. |

#### Cost data from PyPSA

The PyPSA numbers come from [PyPSA technology-data](https://github.com/PyPSA/technology-data) (data CC-BY-4.0), stored in
[js/techdata.js](js/techdata.js). Technology mapping: Solar PV = `solar-utility`, Wind = `onwind`, Gas (CCGT) = `CCGT`, Gas peaker = `OCGT`,
nuclear, lignite and hard coal by name; fuel prices and CO₂ intensities from the `gas`, `coal`, `lignite` and `nuclear` rows.
Plant sizes, full-load hours and availability are the game's own (PyPSA has no per-plant values for them). Marginal cost =
fuel ÷ efficiency + CO₂ price × CO₂ intensity ÷ efficiency + VOM; capex = investment × size; opex = capex × FOM %.

Some contrasts worth showing (CO₂ 30 €/t unless noted): in **2020** cheap gas puts CCGT (37 €/MWh) below coal (54); the **2025** gas price spike
pushes CCGT to 91 €/MWh; in **2030** at **80 €/t** lignite (127) becomes the most expensive plant.

To refresh the data after a new PyPSA release:

```bash
python tools/update_techdata.py --ref v0.16.0 --version v0.16.0   # or --from DIR with costs_YYYY.csv files
```

Settings are fixed when the game is created. The results (market chart tooltips and the "what happened to your plant" text)
still mention the marginal cost after a round, even if it was hidden while bidding.

Before each round you set the **demand** (MW). The suggestion is a share of all installed capacity, different from round to round.
Lower it to leave expensive plants out, raise it to pull them into the market. If supply cannot cover demand the price goes to the
price cap (300 €/MWh).

### The plants

Players get a random plant, and the game balances the types so a class gets a mix. Each player sees four numbers:

* **Marginal cost** (€/MWh): the cost of one more MWh = fuel ÷ efficiency + CO₂ price × emission factor ÷ efficiency + variable O&M (CO₂ price 30 €/t). **This is what matters for the bid.**
* **Opex** (M€/year): fixed operation and maintenance. Paid even if the plant does not run.
* **Capex** (M€): what the plant cost to build. Already spent.
* **LCOE** (€/MWh): marginal cost + (capex × annuity factor + opex) ÷ yearly energy at typical full-load hours (7 %, 25 years).

| Technology | Size | Marginal cost | Opex | Capex | LCOE |
|---|---|---|---|---|---|
| Solar PV | 100 MW | 0 €/MWh | 1.5 M€/y | 80 M€ | 83.6 €/MWh |
| Wind | 150 MW | 0 €/MWh | 6 M€/y | 225 M€ | 67.5 €/MWh |
| Nuclear | 500 MW | 10 €/MWh | 50 M€/y | 3000 M€ | 92 €/MWh |
| Lignite | 400 MW | 38 €/MWh | 16 M€/y | 680 M€ | 66.6 €/MWh |
| Hard coal | 300 MW | 47.7 €/MWh | 10.5 M€/y | 450 M€ | 77.5 €/MWh |
| Gas CCGT | 250 MW | 67.2 €/MWh | 5 M€/y | 200 M€ | 89.4 €/MWh |
| Gas OCGT | 100 MW | 105.6 €/MWh | 1.5 M€/y | 50 M€ | 163.5 €/MWh |

These are the defaults. They live in `CATALOGUE` in [js/market.js](js/market.js) and can be changed per game under **Advanced settings**. Wind and solar can only produce part of their capacity,
drawn each round and shown as "weather".

### Market rules (as students see them)

* Demand is fixed by the instructor for each round.
* Offers are sorted by price and accepted until demand is covered. Offers at exactly the marginal price share the rest pro rata.
* **Pay-as-clear:** every accepted plant gets the clearing price (the bid of the last accepted offer).
* Profit for a round = (price received − marginal cost) × MWh dispatched, for one hour. Capex and opex are not counted: they are paid anyway.
* Ranking: total profit over all rounds. Players who don't bid are not offered.

## Debrief ideas

* **Why bid marginal cost?** A bid above it risks being left out; a bid below it risks producing at a loss. Under pay-as-clear the price you get does not depend on your own bid.
* **Who sets the price?** The last accepted plant, which earns nothing above its cost.
* **Cheap plants earn the most** (the difference between the price and their marginal cost), even though their bid is low.
* **Marginal cost vs. LCOE:** a plant can be dispatched and profitable by the hour and still not cover its capex and opex.
* **Weather:** low wind and solar pull expensive plants into the market and raise the price.
* **Pay-as-bid** (second game): players now try to guess the clearing price.
* **Computer players** that bid marginal cost make a benchmark; random bidders show how much a bad guess costs.

## Using the results in Python

`Download results (CSV)` (on `host.html` after the game) gives one row per player per round. [analysis/merit_order_from_game.py](analysis/merit_order_from_game.py)
rebuilds the merit order with pandas and matplotlib and compares the students' bids with the "everyone bids marginal cost" outcome:

```bash
python analysis/merit_order_from_game.py merit_order_game_ABCD.csv 3
```

## Files

| File | Purpose |
|---|---|
| `index.html` | Landing page: join with a code, or unlock and host |
| `js/hostlock.js` | Instructor password: unlocks the host page and the guide |
| `host.html`, `js/host.js` | Instructor: setup, round control, market clearing, private monitor |
| `screen.html`, `js/screen.js` | Projector view (public information only) |
| `play.html`, `js/play.js` | Student view: plant, bid, result |
| `js/market.js` | Plant catalogue, costs, data sources, random plant, **market clearing** (pure functions) |
| `js/techdata.js`, `tools/update_techdata.py` | PyPSA cost data (generated) and the script that rebuilds it |
| `docs/instructor-guide.html`, `docs/img/` | Instructor slide deck and its screenshots |
| `js/ai.js` | Computer players |
| `js/views.js`, `js/charts.js`, `js/ui.js` | Shared HTML blocks, the merit-order chart, helpers |
| `js/store.js`, `js/config.js` | Firebase / local-storage sync layer and its configuration |
| `database.rules.json` | Firebase Realtime Database security rules |

## Design

The look follows the [University of Freiburg corporate design](https://cd.uni-freiburg.de/): Uni-Blau `#344A9A`, Dunkelblau `#00004A`
and Sand backgrounds. All colours are CSS variables at the top of [css/style.css](css/style.css). The house font *Social* is not bundled
(Arial is the fallback). The logo is not included; if you may use it, save it as `img/logo.svg` and it appears in every header.

## Notes and limitations

* The host's browser runs the market clearing and the computer players. Keep `host.html` open during the game.
* The database rules are open per game code (no login), which suits a classroom. A determined student could edit data with the browser dev tools.
* Games are locked 4 hours after they start and deleted by the host (button or next visit, see *Where the data is stored*).
  A game whose host never comes back stays in the database, locked, until someone deletes it in the Firebase console.
* Games created with the earlier investment version can't be opened by this version.
