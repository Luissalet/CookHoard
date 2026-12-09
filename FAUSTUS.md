# CookHoard y Faustus

La interfaz y el puente MCP usan el mismo catálogo de herramientas. Las llamadas locales también están disponibles en `POST /api/tools/:name`. Consulta [el catálogo de herramientas](docs/API.md) para ver argumentos y resultados.

## Cocina

- `today_overview` muestra ideas para cenar, caducidades, menú y tareas pendientes. En Hoy puedes filtrar las sugerencias por tiempo, raciones o existencias. `set_menu_day` fija un plato y sus raciones y, con `plan_if_missing`, propone los demás días si la semana está vacía. `what_to_cook` admite tiempo máximo, raciones, dietas, alérgenos y criterios de despensa.
- `recipe_check` calcula cantidades para una receta y `recipe_shopping_add` añade el déficit para las raciones elegidas. `menu_shopping_preview` calcula los déficits de los días elegidos usando el menú y la despensa. La vista del menú permite copiar el resultado o añadir las cantidades calculadas con `menu_shopping_add`. `shopping_remove` quita una línea de la lista y conserva sus existencias. `shopping_compare_stores` compara importes por tienda con precios registrados y señala los artículos sin importe. `shopping_archive_document` archiva una copia de la lista y devuelve el documento, con un enlace de vuelta a `hoard://cookhoard/shopping/current`. `add_menu_missing` propone ingredientes para el menú semanal y `shopping_mark_bought` registra compras en la despensa.
- Para planificar, consultar costes o preparar la compra de la semana siguiente, pasa `week: "next"` a las herramientas del menú. El valor predeterminado es `"current"`. El plan previsto pasa a ser el actual el lunes. La compra se calcula con las existencias que hay al consultarla.
- Las herramientas de importación aceptan enlaces, texto, vídeo, JSON-LD y tickets. `import_recipe_family_link` convierte el texto de un enlace guardado en un borrador de receta. `import_recipe_family_document` acepta la dirección de un documento o una página archivada y devuelve la del borrador con un enlace al original. Los borradores de receta se abren en Importar para revisarlos antes de guardarlos. `record_cooking` registra el plato, guarda las sobras y, con `use_pantry`, descuenta las cantidades obligatorias que puede calcular.
- La acción **Importar receta** de **Relacionado en la familia** usa esas mismas herramientas y abre el borrador exacto. Si el resultado señala una página del documento, se conserva esa referencia.
- `pantry_consume_leftovers` descuenta las raciones comidas de un plato guardado. Usa el `ingredient_id` de `record_cooking` o `what_to_cook`. Omite `servings` para acabar el plato. Devuelve las raciones consumidas y las que quedan.
- `tantalus_watch_add` recibe la página y el nombre del producto y devuelve su dirección de familia cuando el vigilante entrega el identificador. Compra y Precios ofrecen ese enlace al terminar.
- `today_overview` devuelve `menu_today` con el día, la receta y las raciones previstas. Hoy usa esos datos para abrir el modo cocina o saltar al día del menú.

## Familia

- Las recetas tienen una dirección `hoard://cookhoard/recipe/{id}`. Los tipos `recipe-draft`, `pantry-item` y `price-history` también llevan al elemento exacto. En la ficha se puede copiar la dirección y saltar a «Relacionado en la familia». La lista indica si la consulta sigue en curso, no tiene coincidencias o no ha podido completarse. `recipe_export_document` crea un documento con ingredientes, pasos y dirección de origen. Devuelve la dirección del documento archivado.
- `recipe_publish` publica el título, los nombres de los ingredientes y la dirección de una receta propia cuando se pide expresamente. Repetir la publicación de la misma versión usa la misma clave. `recipe_memory_status` confirma si la dirección aparece en la memoria central y señala si la respuesta procede de la caché.
- Si la memoria central no responde, la publicación puede quedar pendiente en el cliente común. La ficha muestra el estado y ofrece repetir el envío o la consulta.
