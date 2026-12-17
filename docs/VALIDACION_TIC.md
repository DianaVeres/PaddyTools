# Validación de PaddyTools

Ejecuta `pnpm lint:ci` para reproducir el control de GitHub. Se analiza todo el código fuente con Oxlint. El informe muestra como pendientes los errores que ya existían fuera de TIC. Cada entrada de `.lint-baseline.json` identifica un archivo, una regla y la huella del mensaje y la línea de código. Si cambia esa línea, se exige corregir el error. Las rutas de TIC no admiten excepciones.

Después de corregir errores pendientes, ejecuta `pnpm lint:ci --prune` y guarda la lista reducida junto al cambio. Este comando solo elimina entradas. Revisa que la lista nunca crezca. Para ver todos los errores con su gravedad original, usa `pnpm lint`.

El paquete generado en `workers/packing-list/deployed` se comprueba por separado con `pnpm verify:packing-list-worker` y `pnpm verify:packing-integration`. No edites sus archivos compilados a mano.
