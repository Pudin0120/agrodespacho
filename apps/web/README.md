# AgroDespacho Web — incremento 0.1
Aplicación inicial Next.js con sesión SSR, selección de empresa, consulta de sucursales y catálogo real, alta de productos autorizada por RLS. No incluye aún compras, contabilidad, registro público ni gestión de usuarios. Los módulos pendientes se muestran expresamente como tales.

## Desarrollo local
Desde la raíz, `npm --prefix apps/web install` genera el lockfile de la aplicación; revisarlo y versionarlo antes de integrar. Copiar `apps/web/.env.example` a `apps/web/.env.local` y configurar la clave **publicable** local, nunca una clave secreta.
En Studio local (http://127.0.0.1:54323), Authentication > Users, crear un usuario de prueba con correo y contraseña y confirmarlo. Desde la raíz, ejecutar una sola vez `psql 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' -v ON_ERROR_STOP=1 -f scripts/seed-demo.sql` e indicar el correo del usuario local existente.
Ejecutar `npm --prefix apps/web run typecheck` y `npm --prefix apps/web run build`, luego `npm --prefix apps/web run dev`. Abrir http://127.0.0.1:3000.
Si se usa la nube, seleccionar URL y clave publicable del proyecto AgroDespacho; no usar el seed local allí. La vinculación del usuario a una empresa es administrativa.
## Criterios de aceptación pendientes de ejecutar
- Inicio de sesión válido e inválido, cierre de sesión, expiración de sesión.
- Usuario sin membresía no accede a catálogos.
- Dos empresas: selección correcta e imposibilidad de lectura/escritura cruzada.
- Alta de SKU, validación de campos, rechazo de duplicados y perfiles sin escritura.
- Vista móvil, modo oscuro del sistema, navegación por teclado.
- Ejecutar pruebas SQL existentes en el entorno local.
No se ha ejecutado npm install/build/E2E desde el conector GitHub; no considerar listo para producción.
