# Continuar PaddyTools en Codex Cloud

Este punto de partida recoge los cambios desplegados hasta el 11 de diciembre de 2026. El último despliegue de Cloudflare Worker superó las comprobaciones de producción.

## Cambios recientes

- **Fichas técnicas.** Descarga individual y conjunta en Excel con fotos incrustadas. La exportación conjunta recorre todo el catálogo y señala las fotos ausentes.
- **Gestionar devoluciones.** Las pestañas y acciones activas se resaltan. Al marcar «Devolución atendida», WooCommerce confirma el cambio y el listado actualiza las filas del pedido sin recargarse. Con un filtro de estado, las filas que dejan de coincidir desaparecen.
- **Inventarios.** Cada recuento puede guardar un listado de existencias de STM. Las filas escaneadas muestran la referencia STM y la cantidad física. Se comprobó el importador con un informe histórico real de BCLC de 287 códigos.

## Comprobaciones en el entorno de desarrollo

Usa Node 22.13 o posterior y la versión de pnpm indicada en `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm exec tsc --noEmit --incremental false
pnpm verify:critical-flows
pnpm test:inventory-module
pnpm test:technical-sheets-page
pnpm build
```

Los archivos de la memoria, los listados de STM y las copias de seguridad permanecen en el equipo de origen. Si una tarea los necesita, aporta los archivos concretos por separado. Configura las credenciales de servicios desde el gestor de secretos del entorno cuando una tarea necesite acceso. Para un despliegue en producción, sigue el procedimiento oficial del repositorio.
