# AgroDespacho ERP | Núcleo de datos 0.1.0

Base inicial independiente de GeriCare. Estado: dos migraciones aplicadas en Supabase Cloud, pruebas SQL de aislamiento ejecutadas allí; ejecución local pendiente. Este paquete no incluye una aplicación web operativa todavía.

## Arranque local (Ubuntu)

Requisitos: Docker Engine en ejecución, Node.js LTS y npm. PostgreSQL client (`sudo apt install postgresql-client`) es opcional, para ejecutar pruebas y semilla. Consultar los procedimientos oficiales antes de instalar Docker: https://docs.docker.com/engine/install/ubuntu/.

1. Descomprime el paquete en tu directorio de proyectos y abre una terminal en `agrodespacho/`.
2. Ejecuta `bash scripts/start-local.sh`. El script inicializa la configuración de Supabase CLI si no existe y levanta los contenedores locales. La primera ejecución necesita internet para descargar dependencias e imágenes. No usa comandos de despliegue remoto.
3. Ejecuta `npx --yes supabase@3.4.0 status` para consultar las URL, el puerto de PostgreSQL y la URL de Studio. Si existe otro stack Supabase local con los mismos puertos, detén ese stack desde su directorio o asigna puertos distintos a AgroDespacho antes de empezar.
4. Para probar la base, usa la URL de conexión PostgreSQL local que indica `status` (normalmente `postgresql://postgres:postgres@127.0.0.1:54322/postgres`):

```bash
psql 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' -v ON_ERROR_STOP=1 -f supabase/tests/foundation.sql
```

5. Opcional: en Studio local abre Authentication > Users, crea un usuario ficticio con contraseña propia, y luego inicializa una empresa de prueba con `psql 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' -f scripts/seed-demo.sql`. El script solicita el correo del usuario existente y crea datos expresamente simulados. No lo ejecutes contra la nube.

Si se necesita detener el entorno, ejecuta `npx --yes supabase@3.4.0 stop` desde este directorio. No uses `db reset` en bases con datos que debas conservar: borra datos del entorno objetivo. Los scripts no invocan `db reset`.

## Nube

Proyecto: agrodespacho, ref `zvenidjptmwlmfgvcnql`. Las migraciones incluidas ya se aplicaron allí. No las vuelvas a ejecutar manualmente en el SQL Editor. Antes de futuras publicaciones comprueba el ref y el historial de migraciones; CLI v3 solicita explícitamente operaciones remotas (`--remote`). Nunca vincules este repositorio con el ref de GeriCare. No copies datos personales entre entornos automáticamente.

No se ha creado una cuenta de aplicación, empresa real ni datos de demostración en la nube. El alta inicial de propietarios y miembros deberá hacerse mediante un proceso administrativo autorizado. No se ha habilitado el almacenamiento de cédulas ni otras evidencias.

## Límites del alcance actual

- 11 tablas con RLS, 26 políticas; permisos preliminares por rol y empresa; no hay administración de usuarios desde UI ni restricción granular por sucursal todavía.
- Auditoría de eventos de mutación (entidad, operación, clave, actor, fecha). No registra aún diferencias antes/después ni lecturas. Administradores de la base pueden modificar la auditoría; no es un registro inmutable externo.
- Los precios son registros históricos append-only para usuarios de la aplicación, no un sistema completo de vigencias/correcciones. La deduplicación de importaciones, precisión por moneda y reglas tributarias se definirán en fases siguientes.
- El test SQL realiza transacciones temporales y rollback; se verificó en nube. No se ejecutó el stack local en este entorno por ausencia de Docker/CLI/psql y acceso a paquetes.
- Los datos semilla son ficticios, no representan cotizaciones, identidades ni capacidades legales verificadas.

## Siguiente incremento

Next.js + TypeScript, autenticación SSR, alta controlada de organización/usuario, panel multiempresa, catálogos con formularios y validaciones, pruebas de permisos por rol y pruebas E2E. Luego: compras, ventas, lotes, reservas, despachos y entregas; liquidaciones y contabilidad; integraciones externas.

Referencias oficiales: https://supabase.com/docs/guides/local-development y https://supabase.com/docs/guides/local-development/database-migrations.
