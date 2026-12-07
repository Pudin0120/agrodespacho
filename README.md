# AgroDespacho ERP

ERP agrocomercial, logístico, documental, financiero y contable. El núcleo utiliza Next.js, Supabase Auth, PostgreSQL, Storage y controles RLS por empresa. La rama main contiene la aplicación integrada; la emisión fiscal real, proveedores externos y validación de dispositivos tienen requisitos adicionales.

## Ubuntu: ejecutar la aplicación

Requiere Node.js 22, npm y Git. Docker solo es necesario para Supabase local.

```bash
git fetch origin
git switch main
git pull --ff-only origin main
npm ci --ignore-scripts
cd apps/web
npm ci --ignore-scripts
cp -n .env.example .env.local
chmod 600 .env.local
```

### Opción A: Supabase Cloud (sin Docker)

Configura apps/web/.env.local:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://zvenidjptmwlmfgvcnql.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=TU_CLAVE_PUBLICABLE
SUPABASE_EVIDENCE_SERVER_KEY=TU_CLAVE_SECRETA
AGRODESPACHO_APP_ORIGIN=http://127.0.0.1:3000
AGRODESPACHO_FISCAL_GATEWAY_ORIGIN=
AGRODESPACHO_FISCAL_GATEWAY_BINDINGS=[]
```

La clave secreta es exclusivamente del servidor, permite acceso privilegiado y nunca debe publicarse. No es necesaria para iniciar sesión; sí para ciertas operaciones de evidencia. No ejecutes las semillas ni pruebas SQL o recuperación contra Cloud. El proyecto alojado ya tiene las migraciones de la versión integrada.

Desde apps/web:

```bash
node scripts/check-development-config.mjs
npm run dev
```

Abre http://127.0.0.1:3000 (no alternes con localhost; las cookies y las comprobaciones de origen dependen de la dirección). Para probar el modo compilado: npm run build y npm run start.

### Opción B: Supabase local (aislado de producción)

Desde la raíz, con Docker funcionando sin sudo:

```bash
npm ci --ignore-scripts
npm run db:start
npm run db:migrate
npm run db:status
```

Usa API_URL, PUBLISHABLE_KEY (o ANON_KEY) y SERVICE_ROLE_KEY (o SECRET_KEY) del estado local en las variables correspondientes de apps/web/.env.local. El API local normalmente está en http://127.0.0.1:54321, Studio en http://127.0.0.1:54323 y el correo de pruebas en http://127.0.0.1:54324. Ejecuta los mismos comandos de inicio web. No uses db reset ni stop --no-backup si hay datos a conservar.

## Autenticación y alta empresarial

1. Crea una cuenta de prueba desde Authentication > Users > Add user en el proyecto correcto, o mediante supabase.auth.admin.createUser en un servidor de confianza. Confirma el correo cuando corresponda. No insertes usuarios ni hashes directamente en auth.users.
2. Comprueba el inicio de sesión. Una cuenta sin membresías debe ver «Sesión iniciada · acceso empresarial pendiente». Esto es distinto de un error de autenticación.
3. Para una empresa existente, un administrador autorizado emite una invitación y el usuario la acepta desde /join. Para una empresa nueva, el operador de la plataforma debe emitir una autorización individual vigente y de un solo uso en private.company_provisioning_grants; el usuario confirmado la consume en /provision. No se concede acceso por registrarse.
4. Tras crear una empresa, /admin/setup muestra los requisitos pendientes: sucursales, catálogos, preferencias, cuentas, períodos y revisión independiente. Ciertas operaciones requieren un segundo usuario autorizado.
5. La recuperación de contraseña usa un código de seis dígitos, no un enlace. En Cloud, Authentication > Emails > Reset password debe usar la plantilla supabase/templates/recovery.html (contiene {{ .Token }}). La configuración local no se aplica automáticamente al servicio alojado. Verifica SMTP, límites y plantilla antes de probar recuperación. El servidor de correo predeterminado tiene restricciones de destinatarios; configura SMTP propio para usuarios externos.

En local, scripts/seed-demo.sql es una semilla opcional de datos ficticios para una cuenta creada previamente. No utilizar en Cloud.

## Verificación

Los workflows en .github/workflows verifican tipos, compilación, dependencias, suites SQL locales, HTTP, aislamiento, PWA y recuperación cifrada. Consulta la ejecución del commit exacto en GitHub Actions. Un resultado de CI exitoso no certifica configuraciones de Auth/SMTP Cloud, hardware, emisión fiscal ni el comportamiento en cada navegador.

Referencias: https://supabase.com/docs/guides/auth/users, https://supabase.com/docs/guides/auth/auth-email-templates, https://supabase.com/docs/guides/auth/auth-smtp.
