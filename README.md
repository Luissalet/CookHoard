# CookHoard

A local kitchen app: recipes, a pantry with expiry dates, a weekly menu, a shopping list, supermarket tickets and prices.

[Leer en español](README.es.md)

## What it is

CookHoard is a local web app (Express and React, on `http://127.0.0.1:5210` by default) with an MCP bridge for Faustus. Both use the same tools and share `kitchen.json` when pointed at the same data folder. The core app works without an account. Imports can make web requests, and optional features send the relevant text, media or requests to the services configured through the Hub.

## What it does

**Recipes**
- Search and filter by time, diet, source and saved recipes. Scale servings, see cost per serving and approximate nutrition when available, and print. From the detail view, send shortages for the selected servings to the shopping list, copy the recipe address, file the recipe as a family document, or publish and delete your own recipes. Agents can also create and edit recipes directly.
- Cooking history records ratings, notes, servings made and eaten, and minutes. Browse the latest 20, 50 or 100 records across recipes, including deleted recipes. `record_cooking` can also record whether you would make the recipe again.
- Cooking mode keeps the selected servings and shows one step at a time, with timers, an ingredient list and keyboard navigation. At the end you can record the meal, keep leftovers and deduct measured ingredients from the pantry. Sound, vibration and screen wake lock depend on browser support.
- **Check quantities**: compares the selected servings with the pantry and shows required, covered and missing amounts, with optional ingredients and unconfirmed units separate. It does not reserve or consume anything. See [docs/RECIPE_CHECK.md](docs/RECIPE_CHECK.md).

**Importing recipes**
- From a video or reel (Instagram, TikTok, YouTube, Facebook). By default the app tries Links Hoard through the Hub and uses local yt-dlp if that service is unavailable. It reads descriptions and subtitles when available. With transcription enabled and no transcript supplied, Funes can transcribe the audio when video metadata is available and there are neither subtitles nor a usable ingredient list. With key-frame reading enabled, local ffmpeg plus a vision model can read key frames when the available text is insufficient.
- A saved family link, archived document or specific page imports its extracted text into a draft with a link back to its source. Choose **Import recipe** in a recipe's **Related across the family** panel to go straight to the draft for a matching source. From pasted text in Spanish or English, with or without section headers, bullets or numbering. A recipe page with usable JSON-LD is saved directly. Recognisable recipe text on a page without usable JSON-LD can produce a draft. Agents can also import JSON-LD directly with `import_recipe_jsonld`.
- The text parser runs first. The model configured through the Hub can help fill gaps in a draft. The speech parser uses nearby quantities, phrases such as “cuando”, “después” and “una vez”, and durations for timers. Text, video and unstructured page drafts are stored for review and become recipes when accepted. Review shows the source and verification status where available. Video thumbnails are stored locally when they can be fetched.

- A photo (also taken with the phone's camera), PDF or document of a recipe becomes a draft from **Import → Text** or with `import_recipe_file`; Kafka reads the text.

**Pantry and ingredients**
- Filter items by fridge, pantry or freezer. Edit quantities, mark an item as opened or used up, and set, estimate or clear its expiry. The pantry treats dates you enter as exact. It marks estimated dates with `≈` and shows how they were estimated. Uneaten portions recorded in the cooking history go into the fridge as leftovers with an estimated expiry.
- Own ingredient dictionary: unknown ingredients are created on the fly; add ingredients with category, aliases and shelf life, and teach aliases (for example a ticket abbreviation) that apply to recipes and tickets from then on.

**Tickets and prices**
- Paste ticket text, choose, drop or take with the phone a photo of the ticket (or a PDF) for Kafka to extract the text, or import supermarket receipts that Kafka has already read from mail. Recognised food lines go to the pantry and the price book. In the review queue, map a line and teach its name, mark it as non-food or ignore future matches. Model suggestions need confirmation.
- Pack sizes in product names ("3 KG", "500GR", "1,5L", "75 CL", "6 UDS", "6X125G") set the pantry quantity and the price per kg, L or unit. The store name is read from the ticket header when no known supermarket matches. Duplicate tickets are detected even when two imports overlap.
- Prices shows the last price, 90-day median, cheapest store, price history and a form for adding prices by hand. Recipe and menu costs use your price book, with the latest known price as a fallback when no recent price exists. Missing prices make cost totals partial. See ticket spending by week and month, compare it with the weekly budget and see food spending from Ledger when available.
- Product monitoring: submit a product page from Prices or with `tantalus_watch_add`. CookHoard adds it to a Tantalus watcher.

**Menu, shopping and suggestions**
- Plan this week or next week, swap dishes, or choose the week, day and servings from a recipe. Next week's plan becomes current on Monday. Start cooking from the planned day, check its estimated cost or select days to calculate shopping quantities using today's pantry stock. Copy those quantities or add them to the list. Marking a refill as bought adds it to the existing stock. The list groups items by supermarket section and compares subtotals by store. **Split by store** assigns each priced item to the store with its lowest compatible recorded price, shows unpriced items and lets you select a group to mark it as bought. Add or remove items, copy as text or Markdown, print, archive the list as a family document, and mark selected items as bought to move them to the pantry.
- What to cook ranks dinner ideas by what you have, what is about to expire, the season and how recently you cooked each dish. Leftovers appear as options. With a `servings` target, `what_to_cook` checks quantities and deficits. Today filters dinner ideas by time, portions and pantry stock. It also shows upcoming expiries, today's menu, weekly spending and pending items.
- In **Today**, mark one leftover serving as eaten or finish the dish. Any remaining portions keep their expiry. `pantry_consume_leftovers` performs the same operation through MCP.
- Start cooking today's planned dish with its planned servings from **Today**, or open its day in **Menu** to change it.
- Select the serving count on a menu day to adjust the portions without choosing the recipe again. The cost and shopping preview update with the new quantities.
- **Shop for this day** opens one day's shopping quantities using its planned servings. Returning to the menu keeps the weekly day selection.
- **Move meal** swaps it with the recipe planned for the selected day. Servings and pin settings move with both meals, and the menu opens at the destination day.
- Tick **Pin meal** on a menu day to keep its recipe and servings when planning the week again. You can still edit the day directly.
- **Copy to next week** reuses the meals and servings from the open menu, including a past copy. It preserves any meals already pinned in next week and keeps a link to the source week.
- **Bring menu from archive** searches the family archive and reuses the meals and servings of a saved menu in the selected week. Pinned days stay in place and the imported menu links to its source document.
- **Archive menu** saves the meals and servings with links to each day and recipe. The menu keeps the link to the document. For past weeks, a day link opens the last saved copy of that week.
- In **Menu**, enable **Show both weeks in the family calendar** to share upcoming meals as all-day entries while CookHoard is running. Each entry opens the planned day, even after the next week's plan becomes current.
- In **Shopping**, use the price tag on a line to watch that product. The form fills the item's name. Add the product page and follow the link to the watched product.
- Use **Paste list** in **Shopping** to add several items at once. Put one item per line, with optional quantities. In a checklist, unchecked items are added. Pasting the same list again keeps the existing quantities, and the pantry stays as it was. MCP offers `shopping_import_text`.
- Use **Select all shopping** to select the whole list. You can still change individual selections or clear them before marking the chosen items as bought.
- Use **Prepare order** for the measured shortages of selected menu days. In **Shopping → Orders**, record each delivery and see the original order, what you received and what you still need to cook. **To reconcile** lists orders with received items that still need to be assigned to a payment. Each order shows its payment handoff status alongside delivery. Open **Reconcile payment** directly from a row in **To reconcile**.
- In **Shopping**, use **Prepare order** for a store group or the selected items. The order keeps the store and the quantities still to order. The shopping list updates when you receive them.
- Other apps add lines to the shopping list with `shopping_add_lines` (name, quantity, unit and origin). Each line answers with its address `hoard://cookhoard/shopping/current#item:<id>`, opens highlighted with a link back to where it came from, and a retry never adds it twice. A line that is not an exact pantry ingredient stays a free line and leaves the dictionary untouched. `recipe_publish` and `recipe_memory_status` work against the family's central memory, in the personal sphere.
- **Record delivery** opens the delivery form directly from Today or the orders in progress and accepts several lines at once. Fill the quantities that arrived or use **Fill pending quantities**, choose where to store the ingredients and register the delivery. Set **Date received** when entering an earlier delivery. The receipt appears on that date in the order history. Each receipt links to its ingredients in the pantry. **Paste delivery** fills the form from a text delivery note, converts compatible units and lists items to review. The form shows pending lines and quantities already entered. Use **Show all lines** to add quantities to any order line.
- A family shipment can send delivered quantities directly to a pantry location. The order links to the shipment and the ingredients received for that order. Copy a delivery link from the order to open that specific receipt. New family deliveries return the same link. Resending a receipt with its original request ID returns the saved receipt.
- **Reorder received items** prepares a new order with the delivered quantities, the same supplier and a link to the original. If that repeat is already in progress, it opens the existing order.
- **Estimate cost** shows the estimated order and outstanding amounts from recorded prices. It uses the latest supplier price when available and marks lines with no compatible price. Select a store to compare using its recorded prices only. Add a missing price from that row to recalculate the same estimate.
- **Related across the family** searches all spheres using the order reference and ingredient names. Open a result in its original app.
- Use **Order details** to save the store or supplier and its order reference. They appear in the list and the reference is prefilled when sending the order for tracking.
- **Track order** sends the original lines from the order to shipment tracking. Select the project by name or enter its reference, then set the currency and merchant order reference. The order links to the selected project. CookHoard keeps the returned shipment link and can recover a pending response. Use **Add package** when sending tracking to assign quantities by tracking number. Use **Check packages** below the order heading to see planned, received and outstanding quantities and open each package with allocations. Choose a pantry location and bring in the deliveries recorded for the whole order or for a specific package.
- **Reconcile payment** sends the paid quantities and amounts for received items to a selected ledger movement. Use **Find movement** to choose a charge by merchant or description, or enter its address and revision. Use the same project selector as shipment tracking. Check the total and its difference from the selected charge before sending. The order keeps the returned link and shows the matched and remaining amounts. From a delivery, **Use as payment evidence** opens the same dialog with its exact address and version and suggests the quantities still available to reconcile. A single linked receipt is selected by default when opening the order’s reconciliation dialog. You can choose another linked receipt, enter a document or send the payment without a receipt.
- **Link receipt** credits matching lines from an imported receipt to an order. The stock already added by the receipt stays as it was. You can open the original receipt and reuse its amounts in payment reconciliation.
- In **Shopping**, use **Import from archive** to find a saved list. Add its items to the current list or prepare an order directly from the unchecked quantities. The order keeps a link to the original document. Preparing the same archived list again reopens its ongoing order with the receipts recorded so far.
- The menu shopping preview shows the order for the selected days and whether it is pending, partly received or received. Open that order or return from it to its original menu day.
- If dishes or servings change, the order shows the current menu needs and outstanding deliveries for those dates. **Prepare additional order** creates a linked order for any quantity still uncovered.
- **Archive delivery** files the received quantities and links to the original delivery, pantry and shipment where available. Open the saved copy from that delivery in the order.
- **Archive order** saves the ordered and received quantities in a family document with a link back to the order. The order keeps the document link and can archive a new version after a delivery.
- Use **Stop expecting** on an order line when its remaining quantity will not arrive. It remains on the original order and is available to order again. Use **Expect again** if the delivery resumes.
- **Orders** searches by store, reference or ingredient and filters orders in progress or finished. The order detail's back button keeps the search. Set or clear **Expected delivery** in the order detail. **Today** shows upcoming deliveries for this week and next week and overdue deliveries, with direct links to the orders. The family calendar also shows open deliveries with an expected date while CookHoard is running. Each entry opens the exact order.
- The daily routine runs from 09:00 local time, with a catch-up at startup if today's run was missed. It emits `cookhoard.pantry.expiring` on the family bus for items that are overdue or due within two days.

**Interface.** Tables with a detail panel: Today (the dish of the day, the week, dinner ideas, what expires), Recipes (a list with filters and each recipe as a printable sheet), Menu, Pantry (three shelves sorted by expiry), Shopping by aisle, Prices, Import and Settings. On a phone the detail fills the screen and the buttons stay within reach. The arrows walk the lists, Space shows a quick look, Ctrl K finds recipes and food and runs commands, and a long press does the same on a phone. Spanish and English, dark and light. The web app is installable.

## How to run it

Requires Node 22.13 or newer. Links Hoard, yt-dlp and ffmpeg are optional.

```sh
git clone https://github.com/Luissalet/CookHoard.git
cd CookHoard
npm install
npm run build
npm start   # http://127.0.0.1:5210
```

For videos on Windows, yt-dlp and ffmpeg can be installed with `winget install yt-dlp` and `winget install Gyan.FFmpeg`. If a site requires a session, choose Edge, Chrome or Firefox in Settings, or enter a `cookies.txt` path. The file takes precedence over the browser choice. An explicit yt-dlp path in Settings or `COOKHOARD_YTDLP`, or a cookie setting, puts the local route first when available. The next route is tried when the first is unavailable.

**Ajustes** covers language, theme, weekly budget, default servings, shopping section order, supermarket names for mail tickets, yt-dlp path, cookies, reading on-screen text, transcription with Funes, status of yt-dlp, ffmpeg, models, hub and the daily routine, backup download and restore, and the ingredient dictionary.

### Environment variables

| Variable | Meaning |
| --- | --- |
| `COOKHOARD_PORT` (or `PORT`) | Preferred port, default 5210. If it is occupied, the app looks for another port. With `PORT_STRICT=1` it exits. |
| `COOKHOARD_DATA_DIR` | Data folder. Defaults to `%LOCALAPPDATA%\CookHoard` when `LOCALAPPDATA` is set and to `~/.local/share/CookHoard` otherwise. |
| `COOKHOARD_ALLOWED_HOSTS` | Comma-separated additional host names for request validation. The app listens on `127.0.0.1`. |
| `COOKHOARD_SCHEDULER=0` | Turn off the daily routine. |
| `COOKHOARD_YTDLP`, `COOKHOARD_FFMPEG`, `COOKHOARD_PYTHON` | Paths to yt-dlp and ffmpeg (a program, or a `.js`/`.mjs` script run with Node) and the Python that runs `python -m yt_dlp`. `HOARD_YTDLP`, `HOARD_FFMPEG` and the shared folder `$HOARD_HOME/bin` (default `~/.hoard/bin`) are found too. |
| `COOKHOARD_ALLOW_PRIVATE_URLS=1` | Allow recipe pages and thumbnails from the local network. By default only public addresses are opened (loopback, private, link-local and cloud-metadata addresses are refused, redirects included). |
| `COOKHOARD_URL`, `COOKHOARD_TOKEN`, `COOKHOARD_TOKEN_FILE` | Where the bridge finds the app and its token. |
| `COOKHOARD_AUTOSTART=0` | The bridge does not start the app. |
| `COOKHOARD_MODE=inprocess` | The bridge never proxies; it runs the tools itself. |
| `COOKHOARD_FAUSTUS_URL` (or `HOARD_FAUSTUS_URL`), `HOARD_FAUSTUS_TOKEN`, `HOARD_COPILOT=0` | Copilot server URL, with `http://127.0.0.1:7000` and `http://127.0.0.1:7001` as defaults, optional relay token, and switch to turn off the copilot. |
| `HOARD_HUB_URL`, `HOARD_HUB_DATA_DIR`, `HOARD_LINK_DIR` | Override the Hub URL or point to a folder used to discover it. The default Hub URL is `http://127.0.0.1:8810`. |
| `HOARD_EVENTS=0`, `HOARD_SKILLS=0` | Disable family event emission or the MCP skill tools, respectively. |
| `VITE_PORT` | Port for the optional web development server (`npm run dev --workspace @cookhoard/web`), default 5173. |

### Data

The data folder holds `kitchen.json` (recipes, cooking history, menu, pantry, shopping list, dictionary, tickets, price book, drafts and settings), `media/` for thumbnails, and the app's connection and scheduler files (`mcp-token`, `app-url`, `app.pid`, `scheduler.json`). It can also contain `copilot-space-id` and a `skills/` folder. A v1 kitchen is upgraded on first write, with the original kept as `kitchen.json.v1.bak`. `export_kitchen` returns the current kitchen as JSON. `import_kitchen` merges supported v1 or v2 records into the current kitchen and can restore this week's menu. Settings are kept from the current kitchen. The JSON backup does not include thumbnail files.

## Connection with Faustus and the Hub

Register [`faustus-plugin.json`](faustus-plugin.json) and point `COOKHOARD_DIR` at this folder. For an isolated instance, give the app its own `COOKHOARD_PORT` and `COOKHOARD_DATA_DIR` and point the bridge at the matching URL and data folder. The manifest exposes these connection settings as `APP_URL`, `TOKEN_FILE` and `DATA_DIR`. Faustus launches `apps/mcp/bootstrap.mjs` over stdio. The bridge normally proxies calls to the app and can start it on demand or run the tools in-process if the app is unreachable. The app and bridge write the shared kitchen under a lock. If a write loses its response and the outcome is unknown, the bridge asks you to check the current state before retrying.

The manifest's `x-knowledge` block tells the family's central memory what this app knows: the kinds it writes (`recipe`); the events it emits (`cookhoard.menu.planned`, `cookhoard.recipe.imported`). See the Hub's docs/KNOWLEDGE.md.

- The web interface calls `POST /api/tools/:name` with the tool arguments as the JSON body. Local agent routes are `GET /api/health`, `GET /api/agent/tools` and `POST /api/agent/call`. The call route takes `{ name, arguments }` and requires `Authorization: Bearer <token>` using the app's token. Large results can be shortened with a `truncated` block. Tool errors include `error` and may include `code`, `hint`, `issues`, `details` or `candidates`. The app serves thumbnails at `/media/:file` and web app files at `/manifest.webmanifest` and `/sw.js`.
- Kitchen MCP tools, by group: recipes (`find_recipes`, `get_recipe`, `recipe_check`, `recipe_publish`, `recipe_memory_status`, `recipe_export_document`, `save_recipe`, `update_recipe`, `delete_recipe`, `set_recipe_saved`, `saved_recipes`, `record_cooking`, `cooking_history`), import (`import_recipe_url`, `import_recipe_family_link`, `import_recipe_family_document`, `import_recipe_jsonld`, `import_recipe_video`, `import_recipe_text`, `recipe_drafts_list`, `recipe_draft_get`, `recipe_draft_accept`, `recipe_draft_discard`), pantry and ingredients (`pantry_list`, `pantry_set`, `set_expiry`, `use_expiring`, `ingredients_search`, `ingredient_add`, `ingredient_alias_add`), menu, shopping and suggestions (`recommend_recipes`, `what_to_cook`, `plan_week`, `menu_fit_week`, `set_menu_day`, `change_menu_day`, `menu_ingredients`, `menu_shopping_preview`, `menu_shopping_add`, `recipe_shopping_add`, `add_menu_missing`, `shopping_list`, `shopping_compare_stores`, `shopping_archive_document`, `shopping_mark_bought`, `shopping_remove`, `add_kitchen_item`, `set_kitchen_item`, `remove_kitchen_item`), tickets, prices and costs (`ticket_import_text`, `ticket_import_file`, `ticket_import_mail`, `tickets_list`, `ticket_review_list`, `ticket_line_map`, `price_book`, `price_add`, `recipe_cost`, `menu_cost`, `food_spending`, `tantalus_watch_add`), status and kitchen data (`today_overview`, `cookhoard_status`, `settings_get`, `settings_set`, `kitchen_state`, `export_kitchen`, `import_kitchen`). The full catalogue with arguments is in [docs/API.md](docs/API.md), generated from the code.
- Events: `cookhoard.recipe.imported` when a draft is accepted, `cookhoard.menu.planned` when the app generates a menu or picks a replacement for a day, and `cookhoard.pantry.expiring` from the daily routine.
- Optional services: Links Hoard (video links), Funes (audio transcription), Kafka (ticket documents and mail receipts), Ledger (food spending), Tantalus (product monitoring), all through the hub.

**Faustus copilot.** When enabled and the web interface is served, a floating **Faustus** button opens the assistant in a side panel. Faustus runs the conversation, model, memory and tools. If Faustus is unavailable, the panel shows a retry option. `GET /api/copilot/info` serves local panel metadata immediately. `GET /api/copilot/settings` redirects to the active settings page when opened. Panel relay routes are `GET /api/copilot/panel.js`, `GET /api/copilot/launcher.js` and `POST /api/copilot/proxy`. The proxy forwards requests only to allowed Faustus copilot routes. The server adds the Faustus token when one is configured.

Each turn supplies the current view, relevant open objects and fields from open forms, such as the active recipe and its servings, the cooking step and timers, the draft under review or the selected shopping rows. Subscribed views refresh in place after the turn. Editors that track changed fields keep unsaved edits and send only changes when saved. The client is in `apps/web/src/copilot-context.js` and `apps/web/src/copilot-hooks.js`.

**Family.** A recipe has the address `hoard://cookhoard/recipe/<id>`. The manifest's `x-family.open` maps it to `/#/recipes/<id>`, so the Hub and the other apps open the recipe itself. The recipe page shows **Related across the family**: what other apps keep about the dish, such as saved links. The server builds the question from the stored recipe and sends only the title and the names of up to six main ingredients, across all spheres. Each result shows its project or sphere. The description, steps, source, cooking notes, pantry and prices stay in the app, and anything else the page sends is ignored. Family addresses written in a description or a cooking note become links that open the item in its own app. Routes: `GET /api/family/related`, `GET /api/family/related/open`, `GET /api/family/related.js`, `GET` and `POST /api/family/open`, `GET /api/family/open/describe` and `GET /api/family/uri-links.js`. Without the Hub or the family memory the block says so and the page keeps working. The code is in `server/related.mjs` and `apps/web/src/family.js`.

**Proposals.** An agent can work on a proposal: what it changes in recipes, the weekly menu, the shopping list and the pantry is kept apart (`proposals.db` in the data folder) and shows in its place: the amount, the step, the dish or the shopping line struck through with the new value beside it, with keep and discard for each change. Its reads see its own changes. The app adds the family's common `proposal_*` tools; the code is in `server/proposals.mjs`.

**Changes.** What an agent writes at once in recipes, the weekly menu, the shopping list and the pantry is kept place by place in `agent_journal.jsonl`, with the value before and after, and any of it can be taken back from Changes in the Hub: an imported recipe, a planned week, a receipt with its prices and what it put on the shelves, or one line of a pasted list. A recipe that is on the menu stays until the menu changes.

**Materials.** Recipes, drafts, weekly menus, the shopping list, pantry shelves and foods, receipts and orders can be previewed and exported by the Hub and the other apps: recipes as schema.org JSON, Markdown or a printable page, menus also as a calendar, lists and receipts as CSV. The app takes recipes, texts, links, photos and documents, and items to put on the shopping list. The declaration is in `x-family.materials` of the manifest and the code in `server/materials.mjs`.

**Skills.** `faustus-plugin.json` declares `recipe-import-and-menu-planning` and `web-to-clean-markdown`. When the bridge has skills in the data folder, it offers `skills_list`, `skill_read` and a prompt for each skill.

## Project layout

| Path | Contents |
|---|---|
| `server/` | Express server, bootstrap, agent routes, scheduler |
| `server/hoard-link.js`, `server/hoard-commons/` | vendored family library (read-only; refresh from the Hoard Link repository, never edit) |
| `packages/core/` | recipe, pantry, ticket, price and menu logic, with its own subtitle parser (it also runs in the browser) |
| `apps/web/` | React interface |
| `apps/mcp/` | MCP bridge started by Faustus |
| `docs/` | `API.md` (generated), `RECIPE_CHECK.md` |
| `scripts/` | API documentation generator |

## Tests

```sh
npm test               # core, server, web and MCP bridge
npm run test:core
npm run test:server
npm run test:web
npm run docs:api       # regenerate docs/API.md (a test fails when it is stale)
```

Tests use invented recipes and tickets, a fake yt-dlp, a fake hub and an injectable clock.

## Limits

- Video import depends on platform access. If the video tools are unavailable or the platform refuses the download, CookHoard can try the description from the page or use the text you provide. It reports when it has too little material to import.
- For a photo or PDF receipt, CookHoard uses Kafka's stateless extractor when available. With an older Kafka that lacks it, the fallback files the document in Kafka and reads its text back.
- Audio transcription uses Funes through the Hub. Key frames use local ffmpeg and the configured vision model. Receipt files and mail use Kafka through the Hub, while ticket text can be pasted directly.
- Expiry dates not typed by you are estimates from general rules, not the date printed on the package.
- Costs and spending are only as complete as your price book; incomplete totals are marked.
- Stock checks look at required quantities only, not expiry or food suitability. Conversions are g/kg and ml/L only; package sizes and densities are not inferred. Scaling requires a known recipe yield.
- Some server notes and recommendation reasons remain in Spanish in both interface languages. Recipe content keeps its original language.

## Licence

AGPL-3.0-or-later.

The read-only `cookhoard_link_health` tool takes no arguments. It returns the app ID and version through the authenticated HTTP tool call without reading the kitchen or checking installed programs and services.
