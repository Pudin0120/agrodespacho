# Verificación del núcleo

Proyecto cloud separado de GeriCare. Migraciones confirmadas por historial: 20261130150640 foundation_master_data y 20261130150707 foundation_hardening.

Resultados observados:
- 11 tablas públicas con RLS activo.
- Prueba SQL transaccional: PASS: RLS, FK, immutable price, actor and audit.
- Security Advisor: sin hallazgos en el momento de la revisión.
- Performance Advisor: se añadió el índice de daily_prices.created_by; tras el cambio permanecieron cuatro avisos INFO de índices sin uso en una base recién creada.
- Bash: comprobación estática del script local mediante bash -n.

Pendiente: ejecutar el stack en el computador, pruebas ampliadas de roles, concurrencia, recuperación, acceso a documentos y privacidad. No equivale a certificación de seguridad ni preparación para producción.
