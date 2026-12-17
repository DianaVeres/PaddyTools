# Publicar desde TIC

En PaddyTools, entra como Administración y abre TIC → Desarrollo.

1. Pulsa **Nueva rama** para empezar desde main o selecciona una rama codex/ existente. Abre un archivo de texto, edita y guarda. Repite con los archivos necesarios.
2. Pulsa **Crear revisión** una vez. Al abrir el borrador se ejecutan las comprobaciones. Usa **Ejecutar pruebas** para repetirlas.
3. Pulsa **Revisar cambios** y despliega cada archivo para consultar las diferencias guardadas. Si falta un resultado, pulsa **Actualizar revisión**. Si main ha avanzado, incorpora primero las novedades y resuelve los conflictos en GitHub.
4. Abre la **vista previa** y comprueba el cambio. Puede pedir otra sesión y compartir datos de producción. Evita operaciones que cambien registros reales.
5. Regresa al panel de producción y escribe la frase indicada para esa versión. **Publicar en producción** finaliza el borrador, fusiona la revisión e inicia el despliegue automático. Las reglas de protección siguen vigentes. Espera la confirmación de Cloudflare y comprueba las pantallas afectadas. Una fusión por sí sola no acredita el despliegue.
6. Si necesitas volver atrás, abre **Historial y recuperación**. Puedes preparar una rama con el árbol completo de cualquiera de las cinco versiones anteriores de main. Repite los pasos 2 a 5. Esto puede deshacer cambios de otros módulos. Comprueba la compatibilidad con las migraciones actuales. Las bases de datos y los secretos quedan intactos.

## Configuración

La integración usa el secreto GITHUB_TOKEN de gestion-unificada, limitado a DianaVeres/PaddyTools. Necesita lectura y escritura de contenidos, solicitudes y acciones, y lectura de las comprobaciones y comentarios. Los cambios en .github requieren revisión externa. Si aparece un error 403 de GitHub, comprueba los permisos del token. No pegues la clave en el editor. Mantén las credenciales de producción fuera de las vistas previas.

La vista previa se obtiene del comentario del bot de Cloudflare de la revisión para el mismo commit. Si falta el comentario, el enlace no coincide o las pruebas no corresponden a la versión revisada, la publicación queda bloqueada. Los cambios de configuración del Worker y los fallos de su servicio de compilación pueden requerir intervención en Cloudflare.
