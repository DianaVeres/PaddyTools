# Guía rápida del código de TIC

Abre este archivo primero desde **TIC → Desarrollo**. Es el mapa para saber dónde buscar antes de editar.

## Pantallas

| Quiero cambiar… | Archivo |
|---|---|
| Menú principal de TIC | `app/tic/page.tsx` |
| Centro de desarrollo y editor | `app/tic/desarrollo/page.tsx` |
| Chat y botones del agente IA | `app/tic/desarrollo/ai-agent.tsx` |
| Revisión, publicación e historial | `app/tic/desarrollo/releases.tsx` |
| Página de bases de datos | `app/tic/bases-datos/page.tsx` |
| Página de permisos | `app/tic/permisos/page.tsx` |
| Estilos de todas las pantallas TIC | `app/tic/tic.css` |

## API y seguridad

| Quiero cambiar… | Archivo |
|---|---|
| Conexión segura con OpenAI | `app/api/tic/agent/route.ts` |
| Ramas, archivos, pruebas y revisiones de GitHub | `app/api/tic/github/route.ts` |
| Lectura y consultas de bases de datos | `app/api/tic/database/route.ts` |
| Altas, bajas y permisos de usuarios | `app/api/tic/users/route.ts` |
| Personal de tienda | `app/api/tic/store-operators/route.ts` |
| Restricción de acceso a Administración | `proxy.ts` y `lib/module-permissions.ts` |

## Flujo seguro para cualquier cambio

1. Crea o selecciona una rama `codex/*`.
2. Abre el archivo indicado en este mapa.
3. Pide al agente que localice y explique el código que quieres cambiar. Puedes empezar sin abrir un archivo.
4. Revisa los bloques «Antes» y «Propuesta». Abre cada propuesta en el editor y verifica el archivo.
5. Guarda cada archivo en la rama antes de abrir la siguiente propuesta.
6. Ejecuta las pruebas.
7. Crea la revisión.
8. Comprueba la vista previa.
9. Publica únicamente cuando todo esté correcto.

## Reglas importantes

- Nunca guardar claves, contraseñas o tokens en el código.
- Nunca editar directamente `main`.
- El agente busca por nombres y rutas y lee archivos de la rama seleccionada. Una rama nueva parte de `main`; el agente lee la versión guardada en GitHub.
- Los cambios de base de datos requieren especial cuidado: primero lectura y copia de seguridad.
- En «Archivos leídos» puedes ver de dónde obtuvo el contexto. Si un archivo cambió después de la consulta, solicita una propuesta nueva.
