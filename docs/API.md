# CookHoard API

Generated from the tool catalogue by `npm run docs:api` (version 0.2.0). Do not edit by hand: a test fails when this file is out of date.

CookHoard has 114 tools (42 read-only). The same catalogue is served three ways: the MCP bridge (`apps/mcp`), the agent routes of the app and the web interface.

## Endpoints

| Method and path | What it does |
| --- | --- |
| `GET /api/health` | `{ service: "cookhoard", version, ytdlp, ffmpeg, links_media, scheduler, tools, hoard_link }` (`links_media`: whether the Links media service is running) |
| `GET /api/agent/tools` | `{ instructions, tools: [{ name, description, annotations, inputSchema }], app }` |
| `POST /api/agent/call` | Body `{ name, arguments }`, header `Authorization: Bearer <token>` (the token is in `mcp-token` inside the data folder). Returns the tool result as JSON (over 100 KB the largest list is cut and a `truncated` block says what was left out); errors are `{ error, code? }` with 400, 401, 404, 409 or 500. |
| `POST /api/tools/:name` | Same tools for the web interface: body is the arguments, no token (local-only guard). |
| `GET /media/:file` | Thumbnails saved from imported videos (data folder, `media/`). |
| `GET /manifest.webmanifest`, `GET /sw.js` | Installable web app. |
| `GET /api/copilot/info`, `GET /api/copilot/panel.js`, `GET /api/copilot/launcher.js` | Faustus copilot relay (mounted when the built client is served; `HOARD_COPILOT=0` turns it off): app id and data space, the Faustus panel script relayed from Faustus, and the launcher the served page loads. |
| `POST /api/copilot/proxy` | Relays only the copilot's own Faustus routes; the Faustus token never reaches the browser. |

Requests must come from `localhost`, `127.0.0.1` or `[::1]`, or from a host listed in `COOKHOARD_ALLOWED_HOSTS`.

## Events

| Event | Data |
| --- | --- |
| `cookhoard.recipe.imported` | `{ recipe_id, title, source }` |
| `cookhoard.menu.planned` | `{ week }` |
| `cookhoard.pantry.expiring` | `{ count, items: [{ id, name, days_left }] }` (at most 10 items; sent by the daily routine at 09:00 when something expires within two days) |

## Tools

- [`kitchen_state`](#kitchen_state)
- [`find_recipes`](#find_recipes)
- [`get_recipe`](#get_recipe)
- [`recipe_check`](#recipe_check)
- [`save_recipe`](#save_recipe)
- [`recommend_recipes`](#recommend_recipes)
- [`copy_menu_week`](#copy_menu_week)
- [`set_menu_day_pinned`](#set_menu_day_pinned)
- [`plan_week`](#plan_week)
- [`menu_fit_week`](#menu_fit_week)
- [`change_menu_day`](#change_menu_day)
- [`set_menu_day`](#set_menu_day)
- [`swap_menu_days`](#swap_menu_days)
- [`set_menu_day_servings`](#set_menu_day_servings)
- [`menu_ingredients`](#menu_ingredients)
- [`add_menu_missing`](#add_menu_missing)
- [`add_kitchen_item`](#add_kitchen_item)
- [`set_kitchen_item`](#set_kitchen_item)
- [`remove_kitchen_item`](#remove_kitchen_item)
- [`update_recipe`](#update_recipe)
- [`delete_recipe`](#delete_recipe)
- [`record_cooking`](#record_cooking)
- [`cooking_history`](#cooking_history)
- [`set_recipe_saved`](#set_recipe_saved)
- [`saved_recipes`](#saved_recipes)
- [`set_expiry`](#set_expiry)
- [`use_expiring`](#use_expiring)
- [`import_recipe_jsonld`](#import_recipe_jsonld)
- [`import_recipe_url`](#import_recipe_url)
- [`export_kitchen`](#export_kitchen)
- [`import_kitchen`](#import_kitchen)
- [`recipe_publish`](#recipe_publish)
- [`recipe_memory_status`](#recipe_memory_status)
- [`recipe_export_document`](#recipe_export_document)
- [`shopping_archive_document`](#shopping_archive_document)
- [`menu_archive_document`](#menu_archive_document)
- [`menu_archive_search`](#menu_archive_search)
- [`menu_archive_import_document`](#menu_archive_import_document)
- [`menu_purchase_archive_document`](#menu_purchase_archive_document)
- [`menu_purchase_archive_receipt`](#menu_purchase_archive_receipt)
- [`shopping_archive_search`](#shopping_archive_search)
- [`shopping_purchase_from_document`](#shopping_purchase_from_document)
- [`shopping_import_document`](#shopping_import_document)
- [`import_recipe_video`](#import_recipe_video)
- [`import_recipe_text`](#import_recipe_text)
- [`import_recipe_file`](#import_recipe_file)
- [`import_recipe_family_link`](#import_recipe_family_link)
- [`import_recipe_family_document`](#import_recipe_family_document)
- [`recipe_drafts_list`](#recipe_drafts_list)
- [`recipe_draft_get`](#recipe_draft_get)
- [`recipe_draft_accept`](#recipe_draft_accept)
- [`recipe_draft_discard`](#recipe_draft_discard)
- [`pantry_list`](#pantry_list)
- [`pantry_consume_leftovers`](#pantry_consume_leftovers)
- [`pantry_use_up`](#pantry_use_up)
- [`pantry_undo_use_up`](#pantry_undo_use_up)
- [`pantry_set`](#pantry_set)
- [`shopping_list`](#shopping_list)
- [`shopping_import_text`](#shopping_import_text)
- [`shopping_add_lines`](#shopping_add_lines)
- [`shopping_compare_stores`](#shopping_compare_stores)
- [`shopping_remove`](#shopping_remove)
- [`shopping_mark_bought`](#shopping_mark_bought)
- [`ingredients_search`](#ingredients_search)
- [`ingredient_add`](#ingredient_add)
- [`ingredient_alias_add`](#ingredient_alias_add)
- [`menu_shopping_preview`](#menu_shopping_preview)
- [`menu_shopping_add`](#menu_shopping_add)
- [`recipe_shopping_add`](#recipe_shopping_add)
- [`menu_purchase_prepare`](#menu_purchase_prepare)
- [`shopping_purchase_prepare`](#shopping_purchase_prepare)
- [`menu_purchase_repeat_received`](#menu_purchase_repeat_received)
- [`menu_purchase_list`](#menu_purchase_list)
- [`menu_purchase_get`](#menu_purchase_get)
- [`menu_purchase_estimate`](#menu_purchase_estimate)
- [`menu_purchase_related`](#menu_purchase_related)
- [`menu_purchase_remainder`](#menu_purchase_remainder)
- [`menu_purchase_supplement`](#menu_purchase_supplement)
- [`menu_purchase_ticket_candidates`](#menu_purchase_ticket_candidates)
- [`menu_purchase_link_ticket`](#menu_purchase_link_ticket)
- [`menu_purchase_set_merchant`](#menu_purchase_set_merchant)
- [`menu_purchase_set_expected_delivery`](#menu_purchase_set_expected_delivery)
- [`menu_purchase_set_line_closed`](#menu_purchase_set_line_closed)
- [`menu_purchase_receive`](#menu_purchase_receive)
- [`menu_purchase_preview_delivery_text`](#menu_purchase_preview_delivery_text)
- [`menu_purchase_receive_batch`](#menu_purchase_receive_batch)
- [`receive_delivery_lines`](#receive_delivery_lines)
- [`family_delivery_get`](#family_delivery_get)
- [`menu_purchase_project_candidates`](#menu_purchase_project_candidates)
- [`menu_purchase_tracking_packages`](#menu_purchase_tracking_packages)
- [`menu_purchase_import_tracked_receipts`](#menu_purchase_import_tracked_receipts)
- [`menu_purchase_track`](#menu_purchase_track)
- [`menu_purchase_movement_candidates`](#menu_purchase_movement_candidates)
- [`menu_purchase_reconcile`](#menu_purchase_reconcile)
- [`menu_purchase_sync_payments`](#menu_purchase_sync_payments)
- [`menu_purchase_retry`](#menu_purchase_retry)
- [`ticket_import_text`](#ticket_import_text)
- [`ticket_import_file`](#ticket_import_file)
- [`ticket_import_mail`](#ticket_import_mail)
- [`tickets_list`](#tickets_list)
- [`ticket_review_list`](#ticket_review_list)
- [`ticket_line_map`](#ticket_line_map)
- [`price_book`](#price_book)
- [`price_add`](#price_add)
- [`recipe_cost`](#recipe_cost)
- [`menu_cost`](#menu_cost)
- [`food_spending`](#food_spending)
- [`what_to_cook`](#what_to_cook)
- [`cookhoard_link_health`](#cookhoard_link_health)
- [`cookhoard_status`](#cookhoard_status)
- [`settings_get`](#settings_get)
- [`settings_set`](#settings_set)
- [`today_overview`](#today_overview)
- [`tantalus_watch_add`](#tantalus_watch_add)

### `kitchen_state`

Read the local fridge, pantry, shopping list and the selected week’s menu. Estado de la cocina.

Set day_date to resolve a date in the current, next or archived menu. Shopping items with checked: true are in the pantry; unchecked ones are still to buy.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `week` | "current" \| "next" | no |  |
| `day_date` | string | no |  |

Phrases: nevera, compra, menú, cocina, estado, qué tengo

### `find_recipes`

Search recipes by title, ingredient, time, diet, allergens, season or source. Buscar recetas.

Optional filters: max_minutes (prep + cook), diet (vegetariano, vegano, sin_gluten), exclude_allergens (gluten, lactosa, huevo…), season, source (own, seed, url, video, text) and saved_only. Diet and allergens come from the author or from the recognised ingredients.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `query` | string | no | `""` |
| `limit` | integer | no | `10` |
| `max_minutes` | integer | no |  |
| `diet` | string[] | no |  |
| `exclude_allergens` | string[] | no |  |
| `season` | "spring" \| "summer" \| "autumn" \| "winter" | no |  |
| `source` | "own" \| "seed" \| "url" \| "video" \| "text" \| "web" | no |  |
| `saved_only` | boolean | no |  |

Phrases: recetas, buscar plato, cocinar, ingredientes, recetas rápidas, recetas sin gluten

### `get_recipe`

Read a recipe with ingredients, steps, source, history and cost per serving. Receta completa.

Includes nutrition per serving (approximate; not_counted names the ingredients left out), the cooking history of this recipe and a cost estimate from the learned price book (says which prices are missing).

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | yes |  |

Phrases: receta completa, pasos, cómo cocinar, cuánto cuesta

### `recipe_check`

Check scaled ingredients and pantry deficits for one recipe. Raciones y existencias de una receta.

No weekly menu needed. Optional servings requires a known recipe yield. Keeps authored units; converts g/kg and ml/L. stock_sufficient is true for confirmed required quantities, false for known deficits, null for unknown amounts, incompatible units or assumed staples. Optional ingredients are separate; expiry is not checked. Nothing is saved or consumed.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | yes |  |
| `servings` | integer | no |  |

Phrases: receta para cuatro, escalar receta, cuánto necesito, alcanza la despensa, cantidades receta, qué falta comprar

### `save_recipe`

Save a personal recipe with ingredients and steps. Guardar receta propia.

Ingredient names not in the dictionary become user ingredients automatically. Steps may carry timerSec and temperatureC.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `title` | string | yes |  |
| `description` | string | no | `""` |
| `ingredients` | string \| object[] | yes |  |
| `steps` | string \| object[] | yes |  |
| `cuisine` | string | no |  |
| `season` | "spring" \| "summer" \| "autumn" \| "winter" | no |  |
| `temperature` | "hot" \| "cold" \| "room" | no |  |
| `heaviness` | number \| number \| number | no |  |
| `difficulty` | number \| number \| number | no |  |
| `servings` | integer | no |  |
| `prepMin` | integer | no |  |
| `cookMin` | integer | no |  |
| `dietFlags` | string[] | no |  |
| `allergens` | string[] | no |  |
| `image` | string | no |  |

Phrases: guardar receta, crear plato, receta propia, apunta esta receta

### `recommend_recipes`

Rank recipes for the current pantry and season. Qué puedo cocinar con lo que tengo.

For a full dinner plan with filters, expiring food and leftovers use what_to_cook.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `month` | integer | no |  |
| `hemisphere` | "N" \| "S" | no | `"N"` |
| `limit` | integer | no | `8` |

Phrases: qué puedo cocinar, recomendar recetas, aprovechar nevera, ideas de comida

### `copy_menu_week`

Copy meals from a saved week to an active week. Copiar un menú semanal.

Takes the week containing source_date, keeps servings and preserves pinned meals in the destination.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `source_date` | string | yes |  |
| `week` | "current" \| "next" | no | `"next"` |

Phrases: repetir menú, usar menú anterior, copiar a la próxima semana

### `set_menu_day_pinned`

Keep a meal and its servings when planning the week again. Fijar plato del menú.

Use pinned: false to let the planner replace it again. The day can still be edited directly.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `day` | integer | yes |  |
| `pinned` | boolean | yes |  |
| `week` | "current" \| "next" | no |  |

Phrases: fijar plato, conservar receta del día, desfijar plato

### `plan_week`

Save a seven-day menu from recipes, season and pantry. Planificar la semana.

Keeps the recipes and servings on pinned days of the selected week.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `week` | "current" \| "next" | no |  |
| `month` | integer | no |  |
| `hemisphere` | "N" \| "S" | no | `"N"` |

Phrases: planificar menú, menú semanal, qué comemos esta semana

### `menu_fit_week`

Fit the planned week to the family agenda and to what expires. Ajustar la semana.

Reads the family agenda through the Hub (events between 18:30 and 21:30 leave less time to cook), the pantry with its dates and what was cooked lately, and looks for the fewest changes: what expires is cooked in time, busy evenings get quick dishes. Past and pinned days stay. The menu is not written: the result is a proposal on the week, with a reason per day, that the person keeps or discards in the menu. No model.

*writes, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `week` | "current" \| "next" | no |  |
| `diet` | string[] | no | `[]` |

Phrases: ajustar el menú, adaptar la semana, tardes ocupadas, aprovechar lo que caduca, no tirar comida

### `change_menu_day`

Change one day’s recipe without touching the other six. Cambiar un día del menú.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `week` | "current" \| "next" | no |  |
| `day` | integer | yes |  |

Phrases: cambiar un día, sustituir receta, variar menú, otro plato para el martes

### `set_menu_day`

Choose a recipe and servings for one day of the selected menu (day 1 = Monday). Elegir plato y raciones.

Omit servings for the original yield. A target requires known base servings. With plan_if_missing, suggest the rest of the week when no menu exists.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `day` | integer | yes |  |
| `recipe_id` | string | yes |  |
| `servings` | integer | no |  |
| `plan_if_missing` | boolean | no | `false` |
| `week` | "current" \| "next" | no |  |

Phrases: elegir plato, raciones, personas, corregir menú, pon la tortilla el lunes

### `swap_menu_days`

Swap the meals on two days of the same menu week. Mover un plato a otro día.

Moves each recipe, its servings and its pinned state together. Day numbers start at Monday.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `from_day` | integer | yes |  |
| `to_day` | integer | yes |  |
| `week` | "current" \| "next" | no |  |

Phrases: intercambiar días, mover plato, cambiar orden del menú

### `set_menu_day_servings`

Change the servings for the meal already on a menu day. Cambiar solo las raciones del menú.

Keeps the selected recipe and pin. Shopping quantities and menu costs use the new servings.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `day` | integer | yes |  |
| `week` | "current" \| "next" | no |  |
| `servings` | integer | yes |  |

Phrases: ajustar raciones sin cambiar plato, cambiar comensales, modificar cantidad del menú

### `menu_ingredients`

Menu quantities and exact shopping deficits from known pantry stock. Cantidades del menú y lo que falta.

Optional days selects Monday=1 … Sunday=7. Scales servings; converts g/kg and ml/L; marks unknown or incompatible stock for checking. Never changes anything.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `week` | "current" \| "next" | no |  |
| `days` | integer[] | no |  |

Phrases: cantidades menú, cuánto falta comprar, raciones, calcular compra

### `add_menu_missing`

Add the menu’s missing ingredients to the shopping list without duplicates. Apuntar lo que falta del menú.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `week` | "current" \| "next" | no |  |

Phrases: comprar lo que falta, ingredientes del menú, lista de la compra del menú

### `add_kitchen_item`

Add an ingredient to the shopping list or pantry; unknown names are created. Añadir a la compra.

checked: true means you already have it (goes to the pantry with an estimated expiry); false means still to buy.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `name` | string | yes |  |
| `checked` | boolean | no | `false` |
| `qty` | number | no |  |
| `unit` | "ud" \| "L" \| "kg" \| "g" \| "ml" \| "ración" | no |  |

Phrases: añadir compra, meter en nevera, comprar ingrediente, apunta leche

### `set_kitchen_item`

Update an existing item: have it or not, known quantity or unit. Cambiar existencias.

For a new item use add_kitchen_item; for place or expiry use pantry_set.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `ingredient_id` | string | yes |  |
| `checked` | boolean | no |  |
| `qty` | number | no |  |
| `unit` | "ud" \| "L" \| "kg" \| "g" \| "ml" \| "ración" | no |  |

Phrases: ya tengo, marcar comprado, corregir cantidad, existencias, se ha agotado

### `remove_kitchen_item`

Remove an ingredient from the shopping list and pantry. Quitar un ingrediente.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `ingredient_id` | string | yes |  |

Phrases: quitar ingrediente, borrar de compra, vaciar nevera

### `update_recipe`

Edit a personal recipe: quantities, servings, steps, season. Modificar una receta propia.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | yes |  |
| `changes` | object | yes |  |

Phrases: modificar receta, corregir ingredientes, cambiar raciones

### `delete_recipe`

Delete a personal recipe; the cooking history stays. Borrar una receta propia.

*writes, destructive*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | yes |  |

Phrases: borrar receta propia, eliminar receta

### `record_cooking`

Record that you cooked a recipe: rating, notes, time, portions eaten. La he hecho.

When servings_made is greater than servings_eaten the difference is added to the pantry as "Sobras: <recipe>" with an estimated 3-day expiry. With use_pantry, deduct known required quantities for the cooked servings and return the deductions and amounts to check. Recipes without a base yield use the original amounts.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | yes |  |
| `rating` | integer | no |  |
| `notes` | string | no |  |
| `servings_made` | integer | no |  |
| `servings_eaten` | number | no |  |
| `time_taken_min` | integer | no |  |
| `would_repeat` | boolean | no |  |
| `use_pantry` | boolean | no | `false` |

Phrases: la he hecho, cocinar, valorar receta, hemos comido, sobras

### `cooking_history`

Read the cooking history and badges. Historial de cocina.

The latest `limit` records in the order they were recorded, newest first; `total` is how many records match. Each record carries recipe_title: the recipe's CURRENT title (not a snapshot of when it was cooked), or null when the recipe no longer exists (deleting a recipe keeps its cooking records).

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | no |  |
| `limit` | integer | no | `20` |

Phrases: qué he cocinado, valoraciones, actividad cocina, lo último que hice

### `set_recipe_saved`

Add or remove a recipe from your personal cookbook. Guardar en el recetario.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | yes |  |
| `saved` | boolean | yes |  |

Phrases: guardar en recetario, favoritos, marcar como favorita

### `saved_recipes`

List the recipes in your personal cookbook. Mi recetario.

*read-only*

No arguments.

Phrases: mis recetas guardadas, recetario, favoritos

### `set_expiry`

Set or clear the exact expiry date of an ingredient in the pantry. Fijar caducidad.

A date typed here is marked exact; pantry_set can also ask for an estimate.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `ingredient_id` | string | yes |  |
| `expires_at` | string \| null | yes |  |

Phrases: caducidad, vence el, se estropea, caduca el

### `use_expiring`

Pantry items expiring soon and the recipes that use them up. Aprovechar lo que caduca.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `within_days` | integer | no | `3` |
| `month` | integer | no |  |
| `hemisphere` | "N" \| "S" | no | `"N"` |
| `limit` | integer | no | `8` |

Phrases: aprovechar antes de caducar, qué cocinar antes de que se estropee, caducidades

### `import_recipe_jsonld`

Import one schema.org Recipe JSON-LD object into the cookbook. Importar receta de JSON-LD.

Paste the JSON-LD; no web access is needed.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `json_ld` | string | yes |  |

Phrases: importar receta de web, pegar receta estructurada

### `import_recipe_url`

Save a recipe from a web page or video link; without structured data, a draft. Receta de un enlace.

Repeating the URL reuses the saved recipe. For Instagram, TikTok, YouTube or Facebook videos use import_recipe_video.

*writes, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `url` | url | yes |  |

Phrases: importa esta receta, guardar receta de enlace, receta de esta página

### `export_kitchen`

Export the whole kitchen as JSON for a personal backup. Copia de seguridad.

*read-only*

No arguments.

Phrases: copia de seguridad, exportar cocina, backup

### `import_kitchen`

Merge an exported kitchen JSON (v1 or v2) without duplicating anything. Restaurar copia.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `snapshot_json` | string | yes |  |

Phrases: restaurar copia, importar cocina, recuperar backup

### `recipe_publish`

Publish an owned recipe in central memory. Publicar una receta propia.

Sends its family address, title and ingredient names. Returns published, queued or unavailable. Use the same tool to publish updates.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | yes |  |

Phrases: publicar receta, memoria central, compartir receta

### `recipe_memory_status`

Check whether central memory holds a recipe address. Consultar una receta en la memoria central.

Reports published, missing or unavailable. A cached answer is flagged.

*read-only, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | yes |  |

Phrases: buscar receta en memoria, estado de publicación

### `recipe_export_document`

File a recipe in the family document archive. Archivar una receta como documento.

Sends the recipe title, ingredients, steps and original family address. Returns the new or existing document address.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | yes |  |

Phrases: archivar receta, crear documento de receta, enviar al archivo

### `shopping_archive_document`

Archive the current shopping list as a family document. Archivar la lista de la compra.

Sends sections and quantities and adds a link back to the current list. Returns the archived document address.

*writes, idempotent, uses the network or other apps*

No arguments.

Phrases: archivar compra, guardar lista, enviar lista al archivo

### `menu_archive_document`

Archive a weekly menu with day and recipe links. Archivar el menú semanal.

Keeps the latest archived menu available by date. Reuses the document if the meals and servings match.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `week` | "current" \| "next" | no |  |

Phrases: guardar menú semanal, archivar planificación, consultar menú pasado

### `menu_archive_search`

Find weekly menus in the family document archive. Buscar menús semanales archivados.

Searches the menu titles in Spanish and English by default. Returns the original document addresses.

*read-only, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `query` | string | no | `""` |

Phrases: buscar menú archivado, ver menús guardados, recuperar menú

### `menu_archive_import_document`

Bring the meals of an archived menu into an active week. Traer un menú del archivo.

Uses CookHoard recipe links and servings from the document, preserves pinned meals and keeps the source address.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `uri` | string | yes |  |
| `week` | "current" \| "next" | no |  |

Phrases: importar menú semanal, repetir menú archivado, restaurar platos de un documento

### `menu_purchase_archive_document`

Archive a menu order with its received quantities. Archivar un pedido del menú.

Keeps a link to the original order in the document and saves the document address for that revision.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |

Phrases: archivar pedido, enviar pedido al archivo, guardar copia del pedido

### `menu_purchase_archive_receipt`

Archive one delivery from a purchase order. Archivar una recepción del pedido.

Files the received quantities and links to the original delivery, pantry and shipment. Returns the saved archive address on repeat.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `receipt_locator` | string | yes |  |

Phrases: archivar recepción, guardar albarán de compra, guardar entrega

### `shopping_archive_search`

Find archived shopping lists by title or search terms. Buscar listas en el archivo.

With no query, searches for shopping list titles in Spanish and English. Returns each original family address.

*read-only, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `query` | string | no | `""` |

Phrases: buscar lista guardada, traer compra archivada, listas del archivo

### `shopping_purchase_from_document`

Prepare an order from an archived shopping list. Preparar pedido de una lista archivada.

Orders the measured unchecked lines, preserves the current list and stores the original document link.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `uri` | string | yes |  |

Phrases: pedir compra archivada, preparar pedido de documento, tramitar lista archivada

### `shopping_import_document`

Bring an archived checklist into the shopping list. Traer una lista de la compra del archivo.

Reads a family document or page with extracted text and adds its pending quantities without changing pantry stock.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `uri` | string | yes |  |

Phrases: importar lista archivada, traer lista al carrito, añadir lista de documento

### `import_recipe_video`

Read a recipe from a video or reel link into a draft to review. Receta desde un vídeo o reel.

Reads the caption, subtitles, the spoken audio (transcribed by Funes) and text on screen, then structures it; every line keeps its evidence and nothing is saved until recipe_draft_accept. caption / transcript_text can supply text the platform did not give. Says exactly which step could not run (no yt-dlp, login needed, no model).

*writes, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `url` | url | yes |  |
| `caption` | string | no |  |
| `transcript_text` | string | no |  |
| `use_model` | boolean | no | `true` |
| `force` | boolean | no | `false` |

Phrases: receta de este reel, receta de un vídeo, importar de Instagram, receta de TikTok, receta de YouTube

### `import_recipe_text`

Read a recipe from pasted text (Spanish or English) into a draft to review. Receta desde texto pegado.

Understands ingredient lists with quantities, numbered steps, times and servings; unclear parts are filled by the local model when available and flagged. Nothing is saved until recipe_draft_accept.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `text` | string | yes |  |
| `title` | string | no |  |
| `url` | string | no |  |
| `use_model` | boolean | no | `true` |

Phrases: pega esta receta, receta de un mensaje, apunta esta receta, receta del WhatsApp, copiar receta

### `import_recipe_file`

Read a recipe from a photo, PDF or document into a draft to review. Receta desde una foto o un PDF.

Takes an absolute path on this computer; the paperwork app reads the text (OCR for photos and scans). Nothing is saved until recipe_draft_accept.

*writes, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `path` | string | yes |  |
| `title` | string | no |  |
| `use_model` | boolean | no | `true` |

Phrases: foto de una receta, receta de un libro, receta escaneada, receta escrita a mano, PDF con receta

### `import_recipe_family_link`

Import a saved family link as a recipe draft. Importar un enlace guardado.

Use the family address of a saved link. Reads text already extracted by the library, keeps the source URL and opens a draft for review.

*writes, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `uri` | string | yes |  |
| `use_model` | boolean | no | `true` |

Phrases: importar enlace guardado, receta desde la biblioteca de enlaces

### `import_recipe_family_document`

Read an archived family document as a recipe draft. Importar una receta de un documento.

Use the family address of a document or page. Reads extracted text and returns a draft with a link back to its source.

*writes, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `uri` | string | yes |  |
| `use_model` | boolean | no | `true` |

Phrases: receta de un documento, importar del archivo, receta de una página

### `recipe_drafts_list`

List recipe drafts waiting for review. Borradores de recetas pendientes.

*read-only*

No arguments.

Phrases: borradores, recetas por revisar, importaciones pendientes

### `recipe_draft_get`

One recipe draft with the evidence of every line and what is missing. Revisar un borrador.

Speech (subtitles, transcript) is read as prose and never as a list; drafts built from it carry a note to check quantities and a lower confidence. Description text only gives steps or ingredients when it has list form; otherwise what was said wins. Each ingredient and step says which text it was read from (caption, subtitles, transcript, screen, text) and whether the evidence was verified.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `draft_id` | string | yes |  |

Phrases: ver borrador, evidencia, de dónde sale, revisar importación

### `recipe_draft_accept`

Save a reviewed recipe draft as a recipe, with optional corrections. Guardar el borrador como receta.

New ingredient names join your dictionary. Returns the saved recipe; the draft is removed.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `draft_id` | string | yes |  |
| `edits` | object | no |  |

Phrases: guardar receta importada, aceptar borrador, confirmar receta, está bien así

### `recipe_draft_discard`

Discard a recipe draft. Descartar un borrador.

*writes, idempotent, destructive*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `draft_id` | string | yes |  |

Phrases: borrar borrador, descartar importación, no es una receta

### `pantry_list`

List the pantry by place with quantity and expiry (exact or estimated). Qué hay en la nevera.

Each item says whether its expiry date was typed (exact) or estimated from the shelf-life table and why. Optional place (nevera, despensa, congelador) and expiring_within_days.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `place` | "nevera" \| "despensa" \| "congelador" | no |  |
| `expiring_within_days` | integer | no |  |

Phrases: qué tengo, despensa, nevera, congelador, caducidades, qué caduca

### `pantry_consume_leftovers`

Record portions eaten from a cooked dish in the pantry. Apuntar raciones de sobras comidas.

Use the ingredient_id returned by record_cooking or what_to_cook. Omit servings to finish the dish. Any remaining portions keep their expiry.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `ingredient_id` | string | yes |  |
| `servings` | integer | no |  |

Phrases: he comido sobras, gastar una ración, terminar las sobras

### `pantry_use_up`

Take a finished item or leftovers out of the pantry, with an undo token. Gastar de la despensa.

The token works with pantry_undo_use_up while the app keeps running and nothing else has changed that item.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `ingredient_id` | string | yes |  |

Phrases: se ha acabado, gastado, quitar de la nevera

### `pantry_undo_use_up`

Put back what pantry_use_up took out. Deshacer un gasto de la despensa.

Quantity, place, expiry date and leftover portions come back as they were.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `undo` | string | yes |  |

Phrases: deshacer, devolver a la nevera, no se había acabado

### `pantry_set`

Put an ingredient in the pantry or change its place, quantity, opened state or expiry. Guardar.

A date in expires_at is exact; without it an estimate is made from the place (a change of place or opening restarts the clock). opened: true marks the pack as opened today. The result returns the item with its expiry kind and basis.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `ingredient` | string | yes |  |
| `place` | "nevera" \| "despensa" \| "congelador" | no |  |
| `qty` | number \| null | no |  |
| `unit` | "ud" \| "L" \| "kg" \| "g" \| "ml" \| "ración" | no |  |
| `expires_at` | string | no |  |
| `estimate_expiry` | boolean | no |  |
| `opened` | boolean | no |  |
| `clear_expiry` | boolean | no |  |
| `note` | string | no |  |

Phrases: guardar en el congelador, he abierto, abierto hoy, mover a la nevera, caduca el, cuánto dura

### `shopping_list`

The shopping list by supermarket section, with a price estimate and ready-to-copy text. Lista de la compra.

Sections follow the order set in Ajustes. Estimates use the learned price book and say when they are approximate or missing.

*read-only*

No arguments.

Phrases: lista de la compra, qué tengo que comprar, copiar la lista, lista por pasillos, cuánto costará la compra

### `shopping_import_text`

Add a pasted list to shopping in one step. Pegar lista de la compra.

Use one item per line, optionally with a quantity and unit. In a checklist, only unchecked items are added. Keeps pantry stock and the higher of existing and requested amounts. Returns incompatible units for review.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `text` | string | yes |  |

Phrases: pegar compra, añadir varios artículos, importar lista, apuntar ingredientes en bloque

### `shopping_add_lines`

Add lines from another app to shopping and return each line address. Añadir faltantes a la compra.

Each item has a name, optional qty and unit (ud, kg, g, L, ml; other units are added without amount) and an optional source address that the line keeps and links back to. Repeating the same request keeps the higher amount and never duplicates lines. Each result line carries ref {uri, locator} that opens that line.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `items` | object[] | yes |  |

Phrases: enviar a la lista de la compra, añadir faltantes, apuntar para comprar

### `shopping_compare_stores`

Compare the current shopping list using recorded store prices. Comparar tiendas.

Shows subtotals by store and a split using the least expensive compatible recorded price for each item. Lists items without a price separately.

*read-only*

No arguments.

Phrases: comparar supermercados, cuánto cuesta la compra por tienda, importes por tienda

### `shopping_remove`

Remove a shopping line and keep its pantry stock. Quitar de la compra.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `ingredient_id` | string | yes |  |

Phrases: quitar de la lista, eliminar reposición

### `shopping_mark_bought`

Mark shopping-list items as bought; they enter the pantry with an estimated expiry. Ya comprado.

qty and unit replace the list amount; price is the total paid for that line and feeds the price book.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `items` | object[] | yes |  |

Phrases: ya he comprado, marcar como comprado, tachar de la lista, llegué del súper

### `ingredients_search`

Look up an ingredient in the dictionary (including yours) and how a name is understood. Buscar ingrediente.

Returns candidates with category, place and shelf life, and which one a typed name resolves to.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `query` | string | yes |  |
| `limit` | integer | no | `10` |

Phrases: buscar ingrediente, qué es, cómo se llama, diccionario de ingredientes

### `ingredient_add`

Add an ingredient to your own dictionary with category, aliases and shelf life. Crear ingrediente propio.

Unknown names in recipes and tickets are created automatically; use this to choose the category or the days it lasts.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `name` | string | yes |  |
| `category` | "fruta" \| "verdura" \| "hoja" \| "tuberculo" \| "hierba" \| "carne" \| "picada" \| "ave" \| "pescado" \| "marisco" \| "embutido" \| "fiambre" \| "queso" \| "quesofresco" \| "leche" \| "yogur" \| "lacteo" \| "huevo" \| "pan" \| "bolleria" \| "seco" \| "harina" \| "conserva" \| "frutoseco" \| "salsa" \| "aceite" \| "especia" \| "basico" \| "dulce" \| "desayuno" \| "bebida" \| "congelado" \| "refrigerado" \| "sobras" \| "limpieza" \| "otros" | no |  |
| `aliases` | string[] | no |  |
| `default_unit` | "ud" \| "L" \| "kg" \| "g" \| "ml" \| "ración" | no |  |
| `shelf_days` | object | no |  |

Phrases: nuevo ingrediente, añadir al diccionario, cuánto dura en la nevera, categoría de ingrediente

### `ingredient_alias_add`

Teach CookHoard that a word or ticket abbreviation means an ingredient. Enseñar un alias.

Future recipes and tickets with that text map to the ingredient without asking.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `alias` | string | yes |  |
| `ingredient` | string | yes |  |

Phrases: esto significa, enseñar abreviatura, alias de ingrediente, PECH POLLO es pechuga

### `menu_shopping_preview`

Build a shopping preview for selected menu days. Compra para los días elegidos.

Days run Monday=1 to Sunday=7. Returns the meals and servings, known deficits, a copyable list and the matching order status. It does not change stock.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `week` | "current" \| "next" | no |  |
| `days` | integer[] | no |  |

Phrases: compra del menú, comprar para unos días, cantidades que faltan

### `menu_shopping_add`

Add measured menu deficits for selected days to the shopping list. Comprar el déficit del menú.

Days run Monday=1 to Sunday=7. Keeps pantry quantities and the higher of existing and requested shopping amounts. Incompatible shopping units are reported.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `week` | "current" \| "next" | no |  |
| `days` | integer[] | no |  |

Phrases: añadir al carro, comprar lo que falta, reponer para el menú

### `recipe_shopping_add`

Add a recipe’s shortages to shopping at the chosen servings. Compra de una receta.

Adds measured deficits and lists any absent ingredients that need a quantity check. Preserves pantry stock.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | yes |  |
| `servings` | integer | no |  |

Phrases: compra de una receta, añadir lo que falta, reponer ingredientes

### `menu_purchase_prepare`

Prepare an order for the measured deficits of chosen menu days. Preparar pedido del menú.

Keeps the days, scaled amounts and units. Reopens an unfinished order for the same days.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `week` | "current" \| "next" | no |  |
| `days` | integer[] | no |  |

Phrases: pedir la compra, pedido del menú, preparar pedido

### `shopping_purchase_prepare`

Prepare an order from selected shopping-list items. Preparar pedido de la lista.

Keeps shopping and stock unchanged. Subtracts open quantities already ordered from the list and keeps the optional store.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `ingredient_ids` | string[] | no |  |
| `store` | string | no |  |

Phrases: pedir la lista, preparar pedido de una tienda, comprar por pedido

### `menu_purchase_repeat_received`

Order the quantities that arrived in an earlier order. Repetir lo recibido de un pedido.

Keeps the supplier and original order link. Opens an existing repeat while it is in progress. Stock changes when the new order is received.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |

Phrases: repetir compra recibida, volver a pedir, repetir pedido

### `menu_purchase_list`

List orders prepared from the menu or shopping list. Consultar pedidos.

Filter open, finished or unreconciled orders and find them by merchant, reference or ingredient.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `status` | "open" \| "finished" \| "unreconciled" | no |  |
| `query` | string | no |  |

Phrases: ver pedidos de cocina, buscar compras pedidas, pedidos pendientes

### `menu_purchase_get`

Read a menu order with ordered, received and missing quantities. Ver pedido de cocina.

Menu deficits use current pantry stock. Shopping orders show the quantity still to arrive. Use receiving_uri to open the form for recording a delivery.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |

Phrases: cuánto pedí, cuánto llegó, qué falta para cocinar

### `menu_purchase_estimate`

Estimate ordered and outstanding purchase costs. Estimar el coste del pedido.

Uses the latest supplier price when available and the latest recorded price otherwise. Pass store to compare using only prices recorded at that store.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `store` | string | no |  |

Phrases: estimar pedido, cuánto costará el pedido, coste pendiente de compra

### `menu_purchase_related`

Find family items related to a purchase order. Buscar relacionados con un pedido.

Looks up the saved order reference and ingredient names in its scope. Returns related family addresses.

*read-only, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |

Phrases: ver relacionados del pedido, buscar documentos de compra, consultar memoria del pedido

### `menu_purchase_remainder`

Compare a saved order with the current menu and pantry. Recalcular lo que falta del menú.

Shows shortages and outstanding compatible amounts in orders for the same dates.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |

Phrases: faltante actualizado, cantidades en camino, revisar raciones del pedido

### `menu_purchase_supplement`

Prepare an additional order for uncovered menu quantities. Preparar pedido adicional.

Subtracts stock and open quantities for the same dates. Existing orders keep their lines and references.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |

Phrases: pedido adicional, ampliar compra, pedir lo que aún falta

### `menu_purchase_ticket_candidates`

Find imported receipts with lines matching a menu order. Buscar tickets para un pedido.

Only includes pantry lines that have been applied and have not already been linked to an order.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |

Phrases: tickets del pedido, asociar ticket, buscar comprobante de compra

### `menu_purchase_link_ticket`

Link an imported receipt to a menu order without adding stock again. Vincular ticket al pedido.

Uses matching applied lines once. Set already_received for a previously recorded delivery. The receipt can prefill payment amounts.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `ticket_id` | string | yes |  |
| `already_received` | boolean | no | `false` |

Phrases: asociar compra, aplicar ticket al pedido, importar entrega de un ticket

### `menu_purchase_set_merchant`

Save the merchant name and order reference. Guardar proveedor y referencia del pedido.

Use an empty string to clear a field. Tracking can reuse the saved reference.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `merchant_name` | string | no |  |
| `order_ref` | string | no |  |

Phrases: editar datos del pedido, tienda del pedido, referencia de proveedor

### `menu_purchase_set_expected_delivery`

Set or clear the expected delivery date for an order. Indicar la llegada prevista.

Use null to clear the date. Upcoming and overdue open orders appear in Today.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `expected_on` | string \| null | yes |  |

Phrases: cambiar llegada, apuntar fecha de entrega, pedido atrasado

### `menu_purchase_set_line_closed`

Close or reopen the outstanding part of an order line. Cerrar el resto de una línea.

Keeps the ordered and received quantities. A closed remainder is no longer counted as incoming.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `line_id` | string | yes |  |
| `closed` | boolean | yes |  |

Phrases: dejar de esperar, reabrir línea del pedido, entrega cancelada

### `menu_purchase_receive`

Record a full or partial delivery for one order line. Registrar una entrega del pedido.

Adds the received quantity in the original unit and updates the order. Use received_on to record an earlier delivery date.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `line_id` | string | yes |  |
| `quantity` | number | yes |  |
| `purchase_id` | string | yes |  |
| `received_on` | string | no |  |

Phrases: recibir parte del pedido, apuntar entrega, llegaron unidades

### `menu_purchase_preview_delivery_text`

Match pasted delivery quantities to an order. Leer las cantidades de un albarán pegado.

Returns lines in the order units and names to review. Pass the lines to menu_purchase_receive_batch to record the delivery.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `text` | string | yes |  |

Phrases: pegar entrega, leer albarán, rellenar recepción desde texto

### `menu_purchase_receive_batch`

Record several received order lines together. Registrar varias líneas de una entrega.

Updates stock and returns the receipt with links. Set received_on to use the delivery date for the inventory and history. Reuse request_id to recover the saved receipt.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `lines` | object[] | yes |  |
| `place` | "nevera" \| "despensa" \| "congelador" | no |  |
| `received_on` | string | no |  |
| `request_id` | string | no |  |

Phrases: recibir pedido de una vez, recepción de varios artículos, entrada en despensa

### `receive_delivery_lines`

Apply delivered quantities to a pantry location. Recibir líneas de un envío.

Use the original line_id, item and unit. Returns the pantry result and links to the order receipts in details.receipts. Repeats return the saved result.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `v` | number | yes |  |
| `request_id` | string | yes |  |
| `flow_id` | string | yes |  |
| `origin` | object | yes |  |
| `scope` | object | yes |  |
| `project` | object | yes |  |
| `payload` | object | yes |  |

Phrases: recibir entrega parcial, pasar envío a despensa, recepción de compra

### `family_delivery_get`

Read the saved receipt for a family delivery request. Consultar recepción de familia.

Returns the original result, outputs and applied lines, or status missing if it was never saved.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `request_id` | string | yes |  |

Phrases: consultar entrega, recuperar resultado de entrega, estado de recepción

### `menu_purchase_project_candidates`

Find family projects for an order handoff. Buscar proyectos para enviar un pedido.

Returns each project reference and scope for tracking or reconciliation. Search by project name or goal.

*read-only, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `query` | string | no |  |

Phrases: elegir proyecto de familia, buscar proyecto de pedido

### `menu_purchase_tracking_packages`

Read the package breakdown of a tracked order. Ver paquetes del pedido.

Returns linked packages and the planned, received and outstanding quantities reported by shipment tracking.

*read-only, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |

Phrases: ver paquetes de compra, consultar entregas del seguimiento, ver reparto por envío

### `menu_purchase_import_tracked_receipts`

Bring tracked delivery receipts into the pantry. Traer recepciones a la despensa.

Asks shipment tracking to send its recorded receipts to the chosen pantry location. Pass package_uri to send only that package. Returns the order and transfer counts.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `place` | "nevera" \| "despensa" \| "congelador" | yes |  |
| `package_uri` | string | no |  |

Phrases: traer entregas del seguimiento, importar paquete recibido, enviar al inventario

### `menu_purchase_track`

Send a shopping or menu order to family shipment tracking. Seguir un pedido de la compra.

Uses the saved order reference if order_ref is omitted. Optional packages allocate line quantities by tracking number. Saves the shipment reference returned by the destination.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `project` | object | yes |  |
| `scope` | object | no | `{"sphere":"personal"}` |
| `currency` | string | yes |  |
| `order_ref` | string | no |  |
| `packages` | object[] | no |  |

Phrases: seguir pedido, rastrear la compra, enviar líneas de compra

### `menu_purchase_movement_candidates`

Find recent charges to reconcile with an order. Buscar cargos para conciliar un pedido.

Search by merchant or description. Returns the current movement references, dates and amounts in the selected currency minor units.

*read-only, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `currency` | string | yes |  |
| `query` | string | no |  |

Phrases: buscar pago del pedido, elegir cargo, buscar movimiento de cuentas

### `menu_purchase_reconcile`

Send paid and received order lines for reconciliation. Conciliar la compra pagada.

Use integer minor currency units. Set ticket_id to attach a linked receipt, or pass document directly. Saves the movement reference confirmed by the destination.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `project` | object | yes |  |
| `scope` | object | no | `{"sphere":"personal"}` |
| `currency` | string | yes |  |
| `movement` | object | yes |  |
| `document` | object | no |  |
| `ticket_id` | string | no |  |
| `lines` | object[] | yes |  |

Phrases: conciliar pedido, encajar pago, asociar compra al movimiento

### `menu_purchase_sync_payments`

Update what is already paid for an order. Actualizar lo pagado de un pedido.

Reads the payments of its lines from the accounts app, including the ones shipment tracking or the home inventory sent, so the outstanding quantities match everywhere. synced is false when there was no answer.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |

Phrases: qué falta por pagar del pedido, sincronizar pagos, cuadrar pedido con cuentas

### `menu_purchase_retry`

Recover a sent menu order action using its original request. Recuperar un envío de compra.

Queries the destination for a saved result before resending the same request.

*writes, idempotent, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `purchase_id` | string | yes |  |
| `request_id` | string | yes |  |

Phrases: reintentar envío, recuperar seguimiento, estado del pedido enviado

### `ticket_import_text`

Import a supermarket ticket from text: food to the pantry, prices to the price book. Ticket de compra.

Lines it cannot recognise wait in the review queue (ticket_review_list); non-food lines are ignored. The local model may suggest a name for those but a person confirms it. The same ticket twice is imported once.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `text` | string | yes |  |
| `store` | string | no |  |
| `date` | string | no |  |
| `use_model` | boolean | no | `true` |

Phrases: pegar ticket, subir ticket, he comprado, importar compra, ticket del súper, ticket de Mercadona

### `ticket_import_file`

Import a ticket from a PDF or photo on this computer, read by Kafka (OCR). Ticket desde foto o PDF.

The file is filed in Kafka (absolute path), its text is read back and imported like ticket_import_text. Says so when Kafka is not reachable.

*writes, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `path` | string | yes |  |
| `store` | string | no |  |
| `date` | string | no |  |

Phrases: ticket en foto, ticket en PDF, escanear ticket, subir foto del ticket

### `ticket_import_mail`

Import supermarket receipts that the paperwork app read from the mail account. Tickets del correo.

Only receipts from the supermarkets in Ajustes that were not imported yet. Says so when Kafka is not reachable.

*writes, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `limit` | integer | no | `10` |
| `text` | string | no | `""` |

Phrases: tickets del correo, pedidos online, recibos del súper, importar compras del email

### `tickets_list`

List imported tickets, or one ticket with every line and how it was matched. Tickets importados.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `ticket_id` | string | no |  |
| `limit` | integer | no | `20` |

Phrases: mis tickets, últimas compras, qué compré, detalle del ticket

### `ticket_review_list`

Ticket lines not matched to an ingredient, with the model’s suggestion. Líneas por revisar.

*read-only*

No arguments.

Phrases: tickets por revisar, líneas sin reconocer, qué no ha entendido, abreviaturas

### `ticket_line_map`

Resolve a ticket line: give its ingredient (and learn the abbreviation) or ignore it. Línea de ticket.

ignore_always keeps that text out of every future ticket. The result returns the updated ticket and how many lines are still to review.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `ticket_id` | string | yes |  |
| `line_id` | string | yes |  |
| `ingredient` | string | no |  |
| `ignore` | boolean | no |  |
| `ignore_always` | boolean | no |  |
| `learn` | boolean | no | `true` |

Phrases: esto es, esa línea es, ignorar línea, no es comida, enseñar abreviatura del ticket

### `price_book`

Prices learned from tickets: last, 90-day median and cheapest store per ingredient. Libro de precios.

Prices are normalised to €/kg, €/L or €/ud. Ingredients never bought have none.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `query` | string | no | `""` |

Phrases: precios, cuánto cuesta, dónde es más barato, histórico de precios, precio del aceite

### `price_add`

Record a price by hand (€/kg, €/L or €/ud) in the price book. Apuntar un precio.

*writes*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `ingredient` | string | yes |  |
| `unit_price` | number | yes |  |
| `price_unit` | "kg" \| "L" \| "ud" | yes |  |
| `store` | string | yes |  |
| `date` | string | no |  |

Phrases: apunta el precio, el aceite cuesta, precio manual, he visto a

### `recipe_cost`

Cost of a recipe from your price book: total, per serving, missing prices. Cuánto cuesta una receta.

Uses the median of the last 90 days (or the last price, or the price at one store). Never guesses a price: missing ones are listed.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `recipe_id` | string | yes |  |
| `servings` | number | no |  |
| `store` | string | no |  |
| `mode` | "median90" \| "last" | no | `"median90"` |

Phrases: coste de la receta, cuánto cuesta cocinar, precio por ración, receta barata

### `menu_cost`

Cost of the selected weekly menu by day, and against the weekly budget. Cuánto cuesta el menú.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `week` | "current" \| "next" | no |  |
| `store` | string | no |  |

Phrases: coste del menú, presupuesto de la semana, cuánto gasto comiendo, menú barato

### `food_spending`

Food spending from tickets against the weekly budget, plus Ledger food categories. Gasto en comida.

If the finance app is not reachable only tickets are used (it says so).

*read-only, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `month` | string | no |  |

Phrases: cuánto gasto en comida, presupuesto de la compra, gasto del súper, cuánto llevo esta semana

### `what_to_cook`

What to cook tonight from what you have, what expires, recent meals and ratings, plus leftovers. ¿Qué ceno?

Filters: max_minutes, diet, avoid_allergens, only_have, allow_missing, avoid_days (default 3). With servings, checks scaled required quantities and returns stock_sufficient, deficits and unconfirmed stock; only_have then requires confirmed quantity coverage. Recipes without known yield are excluded. Without servings, recommendations use ingredient presence. Use recipe_check for the full scaled list.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `max_minutes` | integer | no |  |
| `servings` | integer | no |  |
| `diet` | string[] | no |  |
| `avoid_allergens` | string[] | no |  |
| `only_have` | boolean | no |  |
| `allow_missing` | integer | no |  |
| `use_expiring` | boolean | no |  |
| `avoid_days` | integer | no |  |
| `expiring_within_days` | integer | no |  |
| `month` | integer | no |  |
| `hemisphere` | "N" \| "S" | no |  |
| `limit` | integer | no | `6` |

Phrases: qué ceno, qué cocino hoy, qué hago de cenar, qué puedo cocinar rápido, sin gluten, gasta lo que caduca, sobras

### `cookhoard_link_health`

Check the HTTP tool connection. Comprobar la conexión HTTP de herramientas.

*read-only*

No arguments.

Phrases: sonda HTTP, salud del enlace

### `cookhoard_status`

CookHoard status: version, counts, yt-dlp, ffmpeg, local model, hub, daily routine. Estado de CookHoard.

Use it to find out why a video import or a ticket step could not run.

*read-only, uses the network or other apps*

No arguments.

Phrases: estado de cookhoard, funciona yt-dlp, hay modelo, qué falta instalar, diagnóstico

### `settings_get`

Read the settings: language, shopping sections order, weekly budget, supermarkets, video options. Ajustes.

*read-only*

No arguments.

Phrases: ajustes, configuración, presupuesto semanal, orden de la compra, cookies

### `settings_set`

Change settings (only the fields given): language, sections, budget, supermarkets, yt-dlp. Cambiar ajustes.

Returns the settings after the change.

*writes, idempotent*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `settings` | object | yes |  |

Phrases: cambia el presupuesto, presupuesto semanal de 80, ordena la compra, usar cookies de Edge, ruta de yt-dlp

### `today_overview`

What matters today: food about to expire, dinner ideas, menu, shopping, orders. Resumen de hoy.

Includes outstanding orders for this week and next week.

*read-only*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `dinners` | integer | no | `3` |

Phrases: qué hay hoy, qué toca hoy, resumen de la cocina, qué caduca y qué cenamos

### `tantalus_watch_add`

Watch the price of a product page with the price watcher app (Tantalus). Vigilar el precio de un producto.

Uses the watcher in Ajustes or a "CookHoard" watcher it creates. Returns the family address of the target when the watcher gives its ID.

*writes, uses the network or other apps*

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `url` | url | yes |  |
| `label` | string | no |  |
| `watcher_id` | string | no |  |

Phrases: vigila el precio, avísame si baja, seguir precio, producto en oferta
