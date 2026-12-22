# CookHoard

Aplicación local de cocina: recetas, despensa con caducidades, menú semanal, lista de la compra, tickets de supermercado y precios.

[Read in English](README.md)

## Qué es

CookHoard es una aplicación web local (Express y React, en `http://127.0.0.1:5210` por defecto) con un puente MCP para Faustus. Ambos usan las mismas herramientas y comparten `kitchen.json` si apuntan a la misma carpeta de datos. Las funciones básicas funcionan sin cuenta. Las importaciones pueden hacer peticiones web y las funciones opcionales envían el texto, los archivos multimedia o las peticiones pertinentes a los servicios configurados a través del Hub.

## Qué hace

**Recetas**
- Busca y filtra por tiempo, dieta, origen y recetas guardadas. Escala las raciones, consulta el coste por ración y la nutrición aproximada cuando estén disponibles e imprime la receta. Desde la ficha puedes añadir a la compra lo que falta para las raciones elegidas, copiar la dirección, archivar la receta como documento de la familia, publicar recetas propias en la memoria central o borrarlas. Los agentes también pueden crear y editar recetas directamente.
- El historial guarda la valoración, las notas, las raciones hechas y comidas y los minutos. Consulta los últimos 20, 50 o 100 registros de todas las recetas, incluidas las borradas. `record_cooking` también puede guardar si repetirías la receta.
- El modo cocina conserva las raciones elegidas y muestra un paso cada vez con temporizadores, lista de ingredientes y navegación con teclado. Al terminar puedes registrar el plato, guardar las sobras y descontar las cantidades conocidas de la despensa. El sonido, la vibración y el bloqueo de apagado de pantalla dependen del navegador.
- **Comprobar cantidades**: compara las raciones elegidas con la despensa y muestra lo necesario, lo cubierto y lo que falta, con los ingredientes opcionales y las unidades sin confirmar aparte. No reserva ni consume nada. Véase [docs/RECIPE_CHECK.md](docs/RECIPE_CHECK.md).

**Importar recetas**
- Desde un vídeo o reel (Instagram, TikTok, YouTube, Facebook). Por defecto, la aplicación prueba Links Hoard a través del Hub y usa el yt-dlp local si el servicio no está disponible. Lee la descripción y los subtítulos cuando los encuentra. Con la transcripción activada y sin una transcripción aportada, Funes puede transcribir el audio si hay metadatos del vídeo y faltan tanto los subtítulos como una lista de ingredientes utilizable. Con la lectura de fotogramas activada, el ffmpeg local puede extraerlos para que un modelo de visión los lea si el texto disponible es insuficiente.
- Desde un enlace guardado, un documento archivado o una página concreta se importa el texto ya extraído y se abre un borrador con acceso al original. En la sección **Relacionado en la familia** de una receta, pulsa **Importar receta** junto a la fuente para abrir directamente su borrador. Desde texto pegado en castellano o en inglés, con o sin encabezados de sección, viñetas o numeración. Las páginas con JSON-LD utilizable se guardan directamente como recetas. El texto reconocible de una página sin JSON-LD utilizable puede generar un borrador. Los agentes también pueden importar JSON-LD directamente con `import_recipe_jsonld`.
- Primero se analiza el texto. El modelo configurado a través del Hub puede ayudar a completar el borrador. El analizador de voz usa las cantidades cercanas, expresiones como «cuando», «después» y «una vez», y las duraciones para los temporizadores. Los borradores de texto, vídeo y páginas sin datos estructurados se guardan para revisión y se convierten en recetas al aceptarlos. La revisión muestra el origen y el estado de verificación cuando están disponibles. Las miniaturas de vídeo se guardan en local si se pueden descargar.

- Una foto (también hecha con la cámara del móvil), un PDF o un documento con una receta se convierte en borrador desde **Importar → Texto** o con `import_recipe_file`; el texto lo lee Kafka.

**Despensa e ingredientes**
- Filtra los artículos por nevera, despensa o congelador. Edita cantidades, marca un artículo como abierto o consumido y fija, estima o borra su caducidad. La despensa trata como exactas las fechas que introduces. Señala las fechas estimadas con `≈` y muestra cómo se han estimado. Las raciones que sobran al registrar un cocinado se guardan en la nevera con una caducidad estimada.
- Desde **Hoy** puedes apuntar que has comido una ración de sobras o que has terminado el plato. Las raciones restantes conservan su caducidad. `pantry_consume_leftovers` ofrece la misma operación por MCP.
- Desde **Hoy** puedes empezar a cocinar el plato previsto con las raciones del menú, o abrir su día en **Menú** para cambiarlo.
- Pulsa el número de raciones de un día para cambiarlo sin volver a elegir la receta. El coste y la compra del menú se recalculan con las nuevas cantidades.
- **Compra del día** abre las cantidades de un solo plato con las raciones previstas. Al volver al menú, se conserva la selección semanal.
- **Mover plato** lo intercambia con el previsto para el día elegido. Cada plato conserva sus raciones y su estado de fijado. El menú se abre en el día de destino.
- En **Menú**, marca **Fijar plato** en un día para conservar su receta y raciones al volver a planificar. Puedes editar ese día directamente.
- **Copiar a la próxima semana** reutiliza los platos y las raciones del menú abierto, incluida una copia de una semana pasada. Conserva los platos ya fijados en la próxima semana y enlaza a la de origen.
- **Traer menú del archivo** busca en el archivo de la familia y recupera los platos y las raciones para la semana seleccionada. Conserva los días fijados y enlaza al documento de origen.
- **Archivar menú** guarda los platos y las raciones con enlaces a cada día y receta. El menú conserva el enlace al documento. Para semanas pasadas, el enlace al día abre la última copia guardada de esa semana.
- En **Menú**, activa **Mostrar las dos semanas en la agenda familiar** para mostrar los próximos platos como entradas de día completo mientras CookHoard esté en marcha. Cada entrada abre el día previsto aunque la próxima semana ya haya pasado a ser la actual.
- En **Compra**, pulsa la etiqueta de precio de un artículo para vigilarlo. El formulario incluye el nombre del artículo. Añade la página del producto y usa el enlace para abrir la ficha del producto vigilado.
- En **Compra**, usa **Pegar lista** para añadir varios artículos de una vez. Pon uno por línea, con la cantidad si la sabes. Si la lista tiene casillas, se añaden los artículos sin marcar. Volver a pegar la misma lista conserva las cantidades y las existencias de la despensa. Disponible por MCP con `shopping_import_text`.
- **Seleccionar toda la compra** marca todos los artículos de la lista. Puedes cambiar la selección de cada artículo o quitar la selección antes de registrar la compra.
- **Ajustar la semana** (o `menu_fit_week`) mira la agenda de la familia y lo que caduca, y propone los menos cambios posibles: lo que caduca se cocina a tiempo y las tardes ocupadas llevan un plato rápido. Cada cambio aparece en su día con su motivo, para conservarlo o descartarlo. Los días pasados y los platos fijados no se tocan. No usa el modelo; sin Hub, ajusta solo con la despensa.
- Arrastra un plato a otro día para intercambiarlos, una receta a un día para ponerla, o un alimento a otro estante de la despensa.
- Usa **Preparar pedido** para las cantidades que faltan en los días de menú elegidos. En **Compra → Pedidos**, registra cada entrega y consulta la cantidad pedida, la recibida y la que aún falta para cocinar. **Por conciliar** muestra los pedidos con artículos recibidos que aún hay que asignar a un pago. El estado de ese envío se muestra junto al de la entrega. Puedes abrir **Conciliar pago** directamente desde una fila de **Por conciliar**.
- En **Compra**, pulsa **Preparar pedido** en el reparto por tienda o con los artículos que hayas seleccionado. Guarda la tienda y las cantidades que aún quedan por encargar. La lista se actualiza al recibirlas.
- Otras apps añaden líneas a la lista de la compra con `shopping_add_lines` (nombre, cantidad, unidad y origen). Cada línea responde con su dirección `hoard://cookhoard/shopping/current#item:<id>`, se abre resaltada con un enlace a su origen y un reintento nunca la duplica. Lo que no es un ingrediente exacto de la despensa queda como línea libre y no toca el diccionario. `recipe_publish` y `recipe_memory_status` funcionan contra la memoria central de la familia, en la esfera personal.
- **Registrar entrega** abre el formulario directamente desde Hoy o desde los pedidos en curso y permite anotar varias líneas a la vez. Escribe las cantidades que han llegado o usa **Rellenar pendientes**, elige dónde guardarlas y registra la entrega. Indica la **Fecha de recepción** al anotar una entrega anterior. El historial la muestra en el día que llegó. Cada recepción enlaza con sus ingredientes en la despensa. **Pegar entrega** rellena el formulario a partir de un albarán de texto, convierte las unidades compatibles y muestra los ingredientes que necesitan revisión. Por defecto, la recepción muestra las líneas pendientes y las cantidades ya introducidas. **Ver todas las líneas** permite añadir cantidades a cualquier línea del pedido.
- Una entrega de la familia puede enviar las cantidades recibidas directamente a una ubicación de la despensa. El pedido enlaza al envío y a los ingredientes recibidos para ese pedido. Puedes copiar el enlace a una recepción concreta desde la ficha. Las nuevas recepciones de familia devuelven también ese enlace. Al reenviar una recepción con la misma clave se devuelve el resultado guardado.
- **Repetir lo recibido** prepara un nuevo pedido con las cantidades entregadas, el mismo proveedor y un enlace al pedido de origen. Si la repetición está en curso, abre ese pedido.
- **Estimar coste** muestra los importes estimados del pedido y de lo que queda por recibir. Usa el último precio del proveedor cuando está disponible y señala las líneas sin precio compatible. Elige otra tienda para comparar solo con los precios registrados allí. Apunta un precio que falte desde su fila para recalcular la misma estimación.
- **Relacionado en la familia** busca en todas las esferas a partir de la referencia del pedido y los nombres de sus ingredientes. Abre cada resultado en su aplicación de origen.
- Abre **Datos del pedido** para guardar la tienda o proveedor y su referencia. Aparecen en el listado y la referencia se propone al enviar el seguimiento.
- **Seguir pedido** envía las líneas originales al seguimiento de envíos. Elige el proyecto por nombre o indica su referencia, junto con la moneda y la referencia del pedido. La ficha enlaza al proyecto elegido. CookHoard guarda el enlace al envío y permite recuperar una respuesta pendiente. Pulsa **Añadir paquete** al enviar el seguimiento para repartir cantidades por número de seguimiento. Pulsa **Consultar paquetes** junto a la cabecera del pedido para ver las cantidades previstas, recibidas y pendientes y abrir cada paquete que tenga un reparto. Elige una ubicación de despensa y trae las recepciones ya anotadas para todo el pedido o para un paquete concreto.
- **Conciliar pago** envía las cantidades e importes pagados de los artículos recibidos al movimiento de cuentas elegido. Usa **Buscar movimiento** para elegir un cargo por comercio o concepto, o introduce su dirección y revisión. Usa el mismo selector de proyecto que en el seguimiento. Antes de enviar, puedes ver el total y la diferencia con el cargo elegido. El pedido guarda el enlace devuelto y muestra el importe conciliado y el pendiente. Desde una entrega, **Usar como justificante** abre el diálogo con su dirección y revisión, y propone las cantidades disponibles para conciliar. Si abres la conciliación desde el pedido y hay un único ticket vinculado, se propone como justificante. Puedes elegir otro ticket del pedido, indicar un documento o enviar el pago sin justificante.
- **Vincular ticket** anota en el pedido las líneas de un ticket importado. Las existencias ya incorporadas se conservan. Puedes abrir el ticket original y reutilizar sus importes al conciliar el pago.
- En **Compra**, usa **Traer del archivo** para buscar una lista guardada. Puedes añadir sus artículos a la lista actual o preparar directamente un pedido con las cantidades sin marcar. El pedido conserva el enlace al documento de origen. Al volver a preparar una lista archivada que tiene un pedido en curso, se abre ese pedido con lo ya recibido.
- La compra del menú muestra el pedido de los días elegidos y si está pendiente, recibido en parte o recibido. Puedes abrir el pedido o volver desde él al día de origen.
- Si cambian los platos o las raciones, el pedido muestra las necesidades actuales y las entregas pendientes de esos días. **Preparar pedido adicional** crea un pedido vinculado con la cantidad que sigue faltando.
- **Archivar recepción** guarda las cantidades recibidas y los enlaces a la recepción, a la despensa y al envío cuando están disponibles. Abre la copia desde la recepción del pedido.
- **Archivar pedido** guarda las cantidades pedidas y recibidas en un documento de familia con un enlace de vuelta. El pedido conserva el enlace a la copia y admite archivar una nueva versión tras una entrega.
- Usa **Dejar de esperar** en una línea si la cantidad restante no va a llegar. Se conserva en el pedido original y vuelve a estar disponible para pedirla. Usa **Volver a esperar** si se reanuda la entrega.
- **Pedidos** permite buscar por tienda, referencia o ingrediente y filtrar los que están en curso o terminados. El botón de vuelta de la ficha conserva la búsqueda. En la ficha puedes indicar o quitar la **Llegada prevista**. **Hoy** muestra las entregas pendientes de esta semana y la próxima y las atrasadas, con enlace directo al pedido. La agenda familiar muestra las entregas pendientes con fecha prevista mientras CookHoard está en marcha. Cada entrada abre el pedido exacto.
- Diccionario propio de ingredientes: los desconocidos se crean al vuelo; puedes añadir ingredientes con categoría, alias y vida útil, y enseñar alias (por ejemplo una abreviatura de ticket) que valen desde entonces para recetas y tickets.

**Tickets y precios**
- Pega el texto de un ticket, elige, arrastra o haz con el móvil una foto del ticket (o un PDF) para que Kafka extraiga el texto, o importa recibos de supermercado que Kafka ya haya leído del correo. Las líneas de comida reconocidas van a la despensa y al libro de precios. En la cola de revisión puedes asignar un ingrediente y enseñar su nombre, marcar una línea como no alimentaria o ignorar futuras coincidencias. Las sugerencias del modelo requieren confirmación.
- Los formatos escritos en el nombre del producto («3 KG», «500GR», «1,5L», «75 CL», «6 UDS», «6X125G») fijan la cantidad de la despensa y el precio por kg, L o unidad. El nombre de la tienda se lee de la cabecera del ticket cuando ningún supermercado conocido coincide. Se detectan los tickets duplicados aunque coincidan dos importaciones.
- Precios muestra el último precio, la mediana de 90 días, la tienda más barata, el historial y un formulario para apuntar precios a mano. Los costes de recetas y menús usan tu libro de precios y recurren al último precio conocido si no hay precios recientes. Si faltan precios, el coste se marca como parcial. Consulta el gasto semanal y mensual a partir de los tickets, compáralo con el presupuesto semanal y consulta el gasto en comida de Ledger cuando esté disponible.
- Seguimiento de productos. Envía la página de un producto desde Precios o con `tantalus_watch_add`. CookHoard la añade a un vigilante de Tantalus.

**Menú, compra y sugerencias**
- Planifica esta semana o la próxima, cambia platos o elige semana, día y raciones desde la ficha de una receta. El lunes, el plan previsto pasa a ser el actual. Puedes cocinar desde el día previsto, consultar el coste estimado o elegir días para calcular la compra con las existencias de hoy. Copia las cantidades o añádelas a la lista. Al marcar comprada una reposición, se suma a las existencias. La lista agrupa los artículos por secciones y compara importes conocidos por tienda. **Reparto por tiendas** propone una tienda por artículo según el menor precio compatible guardado, muestra los artículos sin precio y permite seleccionar cada grupo para registrar la compra. Puedes añadir y quitar artículos, copiar la lista como texto o Markdown, imprimirla, archivarla como documento de familia y marcar lo seleccionado como comprado para pasarlo a la despensa.
- Qué cocinar ordena las ideas para cenar según lo que tienes, lo que está a punto de caducar, la temporada y cuándo cocinaste cada plato por última vez. Las sobras aparecen como opción. Con un objetivo de `servings`, `what_to_cook` comprueba cantidades y déficits. En Hoy puedes filtrar las ideas para cenar por tiempo, raciones y existencias. También muestra próximas caducidades, el menú del día, el gasto semanal y lo que queda pendiente.
- La rutina diaria se ejecuta a partir de las 09:00, hora local, y se recupera al arrancar si aún no se ha ejecutado ese día. Emite `cookhoard.pantry.expiring` en el bus de la familia cuando hay artículos caducados o que caducan en los próximos dos días.

**Interfaz.** Tablas con un panel de detalle: Hoy (el plato del día, la semana, qué cenar, lo que caduca), Recetas (lista con filtros y la receta como hoja imprimible), Menú, Despensa (tres estantes ordenados por caducidad), Compra por secciones, Precios, Importar y Ajustes. En el móvil el detalle se abre a pantalla completa y los botones quedan a mano. Las flechas recorren las listas, Espacio enseña un vistazo, Ctrl K busca recetas y alimentos y da órdenes, y una pulsación larga hace lo mismo en el móvil. Castellano e inglés, oscuro y claro. La aplicación web se puede instalar.

## Cómo arrancarlo

Requiere Node 22.13 o superior. Links Hoard, yt-dlp y ffmpeg son opcionales.

```sh
git clone https://github.com/Luissalet/CookHoard.git
cd CookHoard
npm install
npm run build
npm start   # http://127.0.0.1:5210
```

En Windows puedes instalar yt-dlp y ffmpeg con `winget install yt-dlp` y `winget install Gyan.FFmpeg`. Si un sitio exige una sesión, elige Edge, Chrome o Firefox en Ajustes, o indica la ruta de un fichero `cookies.txt`. El fichero tiene prioridad sobre el navegador. Si has configurado una ruta de yt-dlp en Ajustes o con `COOKHOARD_YTDLP`, o has configurado las cookies, se prueba primero la vía local cuando está disponible. Se prueba la siguiente vía si la primera no está disponible.

**Ajustes** incluye idioma, tema, presupuesto semanal, raciones por defecto, orden de las secciones de la compra, nombres de supermercados para tickets del correo, ruta de yt-dlp, cookies, lectura del texto en pantalla, transcripción con Funes, estado de yt-dlp, ffmpeg, modelos, hub y rutina diaria, descarga y restauración de copias de seguridad y el diccionario de ingredientes.

### Variables de entorno

| Variable | Significado |
| --- | --- |
| `COOKHOARD_PORT` (o `PORT`) | Puerto preferido, por defecto 5210. Si está ocupado, la aplicación busca otro puerto. Con `PORT_STRICT=1` se cierra. |
| `COOKHOARD_DATA_DIR` | Carpeta de datos. Por defecto, `%LOCALAPPDATA%\CookHoard` si está definida `LOCALAPPDATA`, y `~/.local/share/CookHoard` en caso contrario. |
| `COOKHOARD_ALLOWED_HOSTS` | Nombres de host adicionales, separados por comas, para validar las peticiones. La aplicación escucha en `127.0.0.1`. |
| `COOKHOARD_SCHEDULER=0` | Desactiva la rutina diaria. |
| `COOKHOARD_YTDLP`, `COOKHOARD_FFMPEG`, `COOKHOARD_PYTHON` | Rutas de yt-dlp y ffmpeg (un programa, o un script `.js`/`.mjs` ejecutado con Node) y del Python que ejecuta `python -m yt_dlp`. También se encuentran `HOARD_YTDLP`, `HOARD_FFMPEG` y la carpeta compartida `$HOARD_HOME/bin` (por defecto `~/.hoard/bin`). |
| `COOKHOARD_ALLOW_PRIVATE_URLS=1` | Permite leer páginas de recetas y miniaturas de la red local. Por defecto solo se abren direcciones públicas (se rechazan las de bucle local, privadas, de enlace local y de metadatos de nube, incluidas las redirecciones). |
| `COOKHOARD_URL`, `COOKHOARD_TOKEN`, `COOKHOARD_TOKEN_FILE` | Dónde encuentra el puente la aplicación y su token. |
| `COOKHOARD_AUTOSTART=0` | El puente no arranca la aplicación. |
| `COOKHOARD_MODE=inprocess` | El puente nunca hace de proxy; ejecuta las herramientas él mismo. |
| `COOKHOARD_FAUSTUS_URL` (o `HOARD_FAUSTUS_URL`), `HOARD_FAUSTUS_TOKEN`, `HOARD_COPILOT=0` | Dirección del servidor del copiloto, con `http://127.0.0.1:7000` y `http://127.0.0.1:7001` por defecto, token opcional de retransmisión y opción para desactivar el copiloto. |
| `HOARD_HUB_URL`, `HOARD_HUB_DATA_DIR`, `HOARD_LINK_DIR` | Fija la dirección del Hub o indica una carpeta que se consulta para localizarlo. La dirección predeterminada es `http://127.0.0.1:8810`. |
| `HOARD_EVENTS=0`, `HOARD_SKILLS=0` | Desactiva la emisión de eventos de la familia o las herramientas de skills en MCP, respectivamente. |
| `VITE_PORT` | Puerto del servidor de desarrollo web opcional (`npm run dev --workspace @cookhoard/web`), por defecto 5173. |

### Datos

La carpeta de datos contiene `kitchen.json` (recetas, historial, menú, despensa, lista de la compra, diccionario, tickets, libro de precios, borradores y ajustes), `media/` para las miniaturas y los ficheros de conexión y de la rutina diaria (`mcp-token`, `app-url`, `app.pid`, `scheduler.json`). También puede contener `copilot-space-id` y una carpeta `skills/`. Una cocina v1 se actualiza al escribir por primera vez y conserva el original como `kitchen.json.v1.bak`. `export_kitchen` devuelve la cocina actual en JSON. `import_kitchen` combina los registros compatibles de una copia v1 o v2 con la cocina actual y puede restaurar el menú de esta semana. Se mantienen los ajustes actuales. La copia JSON no incluye los ficheros de miniaturas.

## Conexión con Faustus y el Hub

Registra [`faustus-plugin.json`](faustus-plugin.json) y haz que `COOKHOARD_DIR` apunte a esta carpeta. Para usar una instancia aislada, asigna a la aplicación su propio `COOKHOARD_PORT` y `COOKHOARD_DATA_DIR` y configura el puente con la dirección y la carpeta de datos correspondientes. El manifiesto expone estos parámetros de conexión como `APP_URL`, `TOKEN_FILE` y `DATA_DIR`. Faustus lanza `apps/mcp/bootstrap.mjs` por stdio. El puente suele pasar las llamadas a la aplicación y puede arrancarla bajo demanda o ejecutar las herramientas en el mismo proceso si no la alcanza. La aplicación y el puente escriben la cocina compartida bajo un bloqueo. Si se pierde la respuesta de una escritura y se desconoce el resultado, el puente pide comprobar el estado actual antes de repetirla.

El bloque `x-knowledge` del manifiesto dice a la memoria central de la familia qué sabe esta app: los tipos que escribe (`recipe`); los eventos que emite (`cookhoard.menu.planned`, `cookhoard.recipe.imported`). Ver docs/KNOWLEDGE.md del Hub.

- La interfaz web llama a `POST /api/tools/:name` con los argumentos de la herramienta como cuerpo JSON. Las rutas locales para agentes son `GET /api/health`, `GET /api/agent/tools` y `POST /api/agent/call`. La ruta de llamada recibe `{ name, arguments }` y exige `Authorization: Bearer <token>` con el token de la aplicación. Los resultados grandes se pueden recortar e incluir un bloque `truncated`. Los errores de herramienta llevan `error` y pueden incluir `code`, `hint`, `issues`, `details` o `candidates`. La aplicación sirve las miniaturas en `/media/:file` y los ficheros de la aplicación web en `/manifest.webmanifest` y `/sw.js`.
- Herramientas MCP de cocina, por grupos: recetas (`find_recipes`, `get_recipe`, `recipe_check`, `recipe_publish`, `recipe_memory_status`, `recipe_export_document`, `save_recipe`, `update_recipe`, `delete_recipe`, `set_recipe_saved`, `saved_recipes`, `record_cooking`, `cooking_history`), importación (`import_recipe_url`, `import_recipe_family_link`, `import_recipe_family_document`, `import_recipe_jsonld`, `import_recipe_video`, `import_recipe_text`, `recipe_drafts_list`, `recipe_draft_get`, `recipe_draft_accept`, `recipe_draft_discard`), despensa e ingredientes (`pantry_list`, `pantry_set`, `set_expiry`, `use_expiring`, `ingredients_search`, `ingredient_add`, `ingredient_alias_add`), menú, compra y sugerencias (`recommend_recipes`, `what_to_cook`, `plan_week`, `menu_fit_week`, `set_menu_day`, `change_menu_day`, `menu_ingredients`, `menu_shopping_preview`, `menu_shopping_add`, `recipe_shopping_add`, `add_menu_missing`, `shopping_list`, `shopping_compare_stores`, `shopping_archive_document`, `shopping_mark_bought`, `shopping_remove`, `add_kitchen_item`, `set_kitchen_item`, `remove_kitchen_item`), tickets, precios y costes (`ticket_import_text`, `ticket_import_file`, `ticket_import_mail`, `tickets_list`, `ticket_review_list`, `ticket_line_map`, `price_book`, `price_add`, `recipe_cost`, `menu_cost`, `food_spending`, `tantalus_watch_add`), estado y datos de cocina (`today_overview`, `cookhoard_status`, `settings_get`, `settings_set`, `kitchen_state`, `export_kitchen`, `import_kitchen`). El catálogo completo con argumentos está en [docs/API.md](docs/API.md), generado a partir del código.
- Eventos: `cookhoard.recipe.imported` al aceptar un borrador, `cookhoard.menu.planned` al generar un menú o elegir automáticamente otro plato para un día, y `cookhoard.pantry.expiring` desde la rutina diaria.
- Servicios opcionales: Links Hoard (enlaces de vídeo), Funes (transcripción de audio), Kafka (documentos de tickets y recibos del correo), Ledger (gasto en comida), Tantalus (seguimiento de productos), todos a través del hub.

**Copiloto Faustus.** Cuando está habilitado y se sirve la interfaz web, un botón flotante de **Faustus** abre el asistente en un panel lateral. Faustus gestiona la conversación, el modelo, la memoria y las herramientas. Si Faustus no está disponible, el panel ofrece reintentar. `GET /api/copilot/info` devuelve enseguida los metadatos locales del panel. `GET /api/copilot/settings` redirige a la página de ajustes activa al abrirla. Las rutas de retransmisión del panel son `GET /api/copilot/panel.js`, `GET /api/copilot/launcher.js` y `POST /api/copilot/proxy`. El proxy solo retransmite peticiones a las rutas permitidas del copiloto de Faustus. Si se ha configurado un token de Faustus, el servidor lo añade al retransmitir la petición.

Cada turno envía la vista actual, los objetos abiertos pertinentes y campos de los formularios abiertos, como la receta activa y sus raciones, el paso de cocina y los temporizadores, el borrador en revisión o los artículos seleccionados en la compra. Las vistas suscritas se actualizan en el sitio al terminar el turno. Los editores que registran los campos modificados conservan los cambios pendientes y solo envían los cambios al guardar. El cliente está en `apps/web/src/copilot-context.js` y `apps/web/src/copilot-hooks.js`.

**Familia.** Cada receta tiene la dirección `hoard://cookhoard/recipe/<id>`. El bloque `x-family.open` del manifiesto la traduce a `/#/recipes/<id>`, de modo que el Hub y las demás apps abren la receta concreta. La página de la receta muestra **Relacionado en la familia**: lo que otras apps guardan sobre ese plato, por ejemplo enlaces guardados. El servidor construye la consulta a partir de la receta guardada y solo envía el título y los nombres de hasta seis ingredientes principales, en todas las esferas. Cada coincidencia indica su proyecto o esfera. La descripción, los pasos, el origen, las notas de cocina, la despensa y los precios no salen de la app, y se ignora cualquier otra cosa que envíe la página. Las direcciones de la familia escritas en una descripción o en una nota de cocina se convierten en enlaces que abren el elemento en su propia app. Rutas: `GET /api/family/related`, `GET /api/family/related/open`, `GET /api/family/related.js`, `GET` y `POST /api/family/open`, `GET /api/family/open/describe` y `GET /api/family/uri-links.js`. Sin el Hub o sin la memoria de la familia, el bloque lo indica y la página sigue funcionando. El código está en `server/related.mjs` y `apps/web/src/family.js`.

**Propuestas.** Un agente puede trabajar en una propuesta: lo que cambia en las recetas, el menú de la semana, la compra y la despensa se guarda aparte (`proposals.db` en la carpeta de datos) y se ve en su sitio: la cantidad, el paso, el plato o la línea de la compra tachados con el valor nuevo al lado, con conservar y descartar en cada cambio. Sus lecturas ven sus propios cambios. La app añade las herramientas comunes `proposal_*` de la familia; el código está en `server/proposals.mjs`.

**Cambios.** Lo que un agente escribe sin preguntar en las recetas, el menú de la semana, la compra y la despensa queda sitio por sitio en `agent_journal.jsonl`, con lo que había y lo que hay, y se deshace desde Cambios, en el Hub: una receta importada, una semana planificada, un ticket con sus precios y lo que puso en la despensa, o una sola línea de una lista pegada. Una receta que está en el menú se queda hasta que cambie el menú.

**Materiales.** El Hub y las demás apps pueden ver y sacar las recetas, los borradores, los menús, la lista de la compra, los estantes y alimentos de la despensa, los tickets y los pedidos: las recetas en JSON de schema.org, Markdown o una página para imprimir; los menús también como calendario; las listas y los tickets en CSV. La app recibe recetas, textos, enlaces, fotos y documentos, y cosas que apuntar en la compra. La declaración está en `x-family.materials` del manifiesto y el código en `server/materials.mjs`.

**Skills.** `faustus-plugin.json` declara `recipe-import-and-menu-planning` y `web-to-clean-markdown`. Si hay skills en la carpeta de datos, el puente ofrece `skills_list`, `skill_read` y un prompt por skill.

## Estructura del proyecto

| Ruta | Contenido |
|---|---|
| `server/` | servidor Express, arranque, rutas para agentes, planificador |
| `server/hoard-link.js`, `server/hoard-commons/` | biblioteca de la familia incluida (solo lectura; se actualiza desde el repositorio de Hoard Link, nunca se edita) |
| `packages/core/` | lógica de recetas, despensa, tickets, precios y menú, con su propio analizador de subtítulos (también corre en el navegador) |
| `apps/web/` | interfaz React |
| `apps/mcp/` | puente MCP que arranca Faustus |
| `docs/` | `API.md` (generado), `RECIPE_CHECK.md` |
| `scripts/` | generador de la documentación de la API |

## Pruebas

```sh
npm test               # núcleo, servidor, web y puente MCP
npm run test:core
npm run test:server
npm run test:web
npm run docs:api       # regenera docs/API.md (una prueba falla si está desactualizado)
```

Las pruebas usan recetas y tickets inventados, un yt-dlp falso, un hub falso y un reloj inyectable.

## Límites

- La importación de vídeo depende del acceso que permita la plataforma. Si no están disponibles las herramientas de vídeo o la plataforma rechaza la descarga, CookHoard puede intentar leer la descripción de la página o usar el texto que le des. Avisa si no hay suficiente material para importar.
- Para una foto o un PDF de un ticket, CookHoard usa el extractor sin archivado de Kafka cuando está disponible. Con una versión anterior de Kafka que carezca del extractor, la alternativa archiva el documento en Kafka y recupera su texto.
- La transcripción de audio usa Funes a través del Hub. Los fotogramas usan el ffmpeg local y el modelo de visión configurado. Los tickets de fichero y correo usan Kafka a través del Hub y el texto de un ticket se puede pegar directamente.
- Las caducidades que no escribes tú son estimaciones de reglas generales, no la fecha impresa en el envase.
- Los costes y el gasto son tan completos como tu libro de precios; los totales incompletos se marcan.
- Las comprobaciones de stock miran solo cantidades necesarias, no caducidad ni idoneidad del alimento. Las conversiones son solo g/kg y ml/L; no se deducen tamaños de envase ni densidades. Escalar exige un rendimiento de receta conocido.
- Algunas notas del servidor y motivos de recomendación siguen en castellano en ambos idiomas de la interfaz. El contenido de las recetas conserva su idioma original.

## Licencia

AGPL-3.0-or-later.

La herramienta de solo lectura `cookhoard_link_health` acepta una llamada HTTP autenticada sin argumentos. Devuelve el ID y la versión de la app sin consultar la cocina ni comprobar programas o servicios.
