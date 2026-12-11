// Navigation is a discoverability layer, never an authorization boundary.
// Each destination retains its own membership checks and database RLS.
const ALL=['owner','admin','commercial','logistics','accountant','viewer'];
const OPS=ALL.filter(x=>x!=='viewer'),ADMIN=['owner','admin'],FIN=[...ADMIN,'accountant'],LOG=[...ADMIN,'logistics'],WARE=[...FIN,'logistics'],MARKET=[...FIN,'commercial'];
const entry=(path,label,description,roles,keywords='')=>({path,label,description,roles,keywords});
export const roleLabels={owner:'Propietario',admin:'Administrador',commercial:'Comercial',logistics:'Logística',accountant:'Contabilidad',viewer:'Consulta'};
export const groups=[
 {id:'business',label:'Compras, ventas e inventario',description:'Operación comercial y existencias',entries:[
 entry('/','Resumen empresarial','Productos, sucursales y empresa activa.',ALL,'inicio catálogo'),
 entry('/operations','Operaciones comerciales','Compras, recepción, inventario, ventas y despachos.',OPS),
 entry('/operations/catalog','Catálogos operativos','Terceros, conductores, vehículos y destinos.',OPS),
 entry('/operations/warehouse','Almacenes','Existencias y control operativo de lotes.',WARE),
 entry('/operations/quality','Calidad','Inspecciones y disponibilidad de mercancía.',OPS),
 entry('/operations/transformations','Transformaciones','Procesamiento y movimientos de lotes.',FIN),
 entry('/operations/costing','Inventario y costos','Valoración y seguimiento de costos.',WARE),
 entry('/operations/opening','Apertura de inventarios','Saldos y registros iniciales.',FIN)]},
 {id:'transport',label:'Logística y transporte',description:'Planificación, pesajes y cumplimiento',entries:[
 entry('/operations/quick','Despacho rápido','Preparar pedidos y reservas de carga.',LOG),
 entry('/operations/agenda','Agenda logística','Planificación de despachos y recursos.',LOG),
 entry('/operations/fleet','Flota','Disponibilidad y control de vehículos.',LOG),
 entry('/operations/routes','Rutas','Organización de destinos y paradas.',LOG),
 entry('/operations/weighing','Pesajes','Peso bruto, tara, neto y conciliaciones.',WARE),
 entry('/operations/scales','Básculas electrónicas','Dispositivos y lecturas de peso.',WARE),
 entry('/operations/rndc','Cumplimiento RNDC','Expedientes de transporte.',WARE,'manifiesto remesa'),
 entry('/operations/rndc-contingencies','Contingencias RNDC','Incidentes y regularizaciones.',WARE),
 entry('/operations/transport-costs','Costos eficientes de transporte','SICE-TAC, fletes y tiempos.',FIN),
 entry('/field/index.html','Operación de campo PWA','Borradores cifrados y captura sin conexión.',LOG,'offline móvil fotografía entrega')]},
 {id:'market',label:'Precios e inteligencia comercial',description:'Referencias agrícolas y decisiones comerciales',entries:[
 entry('/operations/prices','Precios y negociaciones','Precios internos y condiciones comerciales.',MARKET),
 entry('/operations/sipsa','Referencias SIPSA','Importaciones revisadas y precios mayoristas.',MARKET,'dane'),
 entry('/operations/sipsa-acquisition','Adquisiciones SIPSA','Fuentes, perfiles de lectura y vigencia.',MARKET),
 entry('/operations/intelligence','Inteligencia comercial','Comparaciones y tendencias de precios.',MARKET),
 entry('/analytics','Inteligencia empresarial','Indicadores y reportes de gestión.',FIN),
 entry('/analytics/comparison','Comparación operativa','Variación de contribución, costos y cobertura entre períodos equivalentes.',FIN,'comparar rentabilidad despachos periodos'),
 entry('/analytics/concentration','Concentración comercial','Distribución de actividad y dependencia por agrupación operativa.',FIN,'clientes proveedores concentración hhi dependencia')]},
 {id:'finance',label:'Finanzas y contabilidad',description:'Liquidaciones, cartera, tesorería y libros',entries:[
 entry('/finance','Liquidaciones de transporte','Acuerdos, anticipos y saldos.',FIN),
 entry('/finance/producers','Liquidaciones de productores','Obligaciones con productores.',FIN),
 entry('/finance/treasury','Tesorería y cartera','Cobros, pagos y movimientos.',FIN),
 entry('/finance/liquidity','Liquidez','Seguimiento de disponibilidades y vencimientos.',FIN),
 entry('/finance/intelligence','Financial Intelligence 360','Clasificación histórica, estados de gestión y bases prospectivas.',FIN,'inteligencia financiera proyecciones balance resultado'),
 entry('/finance/intelligence/benchmark','Benchmark empresarial','Comparación interna de períodos contables aprobados y márgenes.',FIN,'comparativos históricos desempeño benchmarking'),
 entry('/finance/intelligence/scenarios','Escenarios financieros','Simulación de hipótesis versionadas, flujo de efectivo y estados proyectados.',FIN,'presupuesto prospectiva partida doble'),
 entry('/finance/intelligence/budgets','Gobierno presupuestal','Aprobación independiente y seguimiento de presupuestos vigentes e históricos.',FIN,'presupuesto ejecución desviaciones aprobación'),
 entry('/finance/intelligence/analysis','Análisis de decisiones','Comparación de escenarios, indicadores y sensibilidad operativa.',FIN,'comparación sensibilidad rentabilidad'),
 entry('/finance/intelligence/working-capital','Negociación de capital de trabajo','Simulación de condiciones de cartera y proveedores.',FIN,'cobros pagos proveedores capital operativo'),
 entry('/finance/intelligence/working-capital/history','Ciclo de caja histórico','Saldos operativos y días de cartera, inventario y obligaciones.',FIN,'ciclo efectivo dso dpo inventario'),
 entry('/finance/intelligence/seasonal-financing','Financiación estacional','Comparación de créditos, fechas y cobertura explícita.',FIN,'préstamo cosecha servicio deuda'),
 entry('/finance/intelligence/seasonal-financing/robust','Financiación robusta','Un contrato de crédito en escenarios compatibles.',FIN,'adverso riesgo deuda escenarios'),
 entry('/finance/intelligence/projects','Proyectos productivos','Valoración de flujos de inversión a largo plazo.',FIN,'capex vpn tir maquinaria'),
 entry('/finance/intelligence/forecast','Modelos predictivos','Previsiones financieras y validación temporal.',FIN,'estadística pronóstico histórico'),
 entry('/finance/intelligence/sector','Benchmark sectorial','Referencias sectoriales revisadas.',FIN,'cohorte comparación externa'),
 entry('/finance/intelligence/macro','Inteligencia macroeconómica','Transmisión de hipótesis al plan agrícola.',FIN,'inflación insumos demanda tipo cambio'),
 entry('/finance/intelligence/macro/context','Observatorio macroeconómico','Series públicas históricas de Colombia.',FIN,'banco mundial inflación pib'),
 entry('/finance/intelligence/brief','Asistente financiero','Observaciones explicables y fuentes aprobadas.',FIN,'síntesis evidencia gerencia'),
 entry('/finance/intelligence/reports','Informes gerenciales','Estados, escenarios y presupuestos con exportación.',FIN,'csv json impresión pdf informes'),
 entry('/finance/ledger/closing','Cierre contable','Periodos y cierre de libros.',FIN),
 entry('/finance/ledger/inventory','Contabilidad de inventarios','Movimientos y valoración contabilizada.',FIN),
 entry('/finance/ledger/sales-tax','Contabilización fiscal de ventas','Comprobantes de impuestos y conciliación.',FIN),
 entry('/finance/ledger','Contabilidad','Comprobantes, cuentas y registros.',FIN),
 entry('/finance/ledger/customer-refunds','Reintegros a clientes','Control contable de devoluciones.',FIN),
 entry('/finance/reconciliation','Conciliaciones financieras','Contraste de operaciones y saldos.',FIN),
 entry('/finance/legacy','Registros históricos','Gestión de registros anteriores.',FIN)]},
 {id:'fiscal',label:'Documentación y fiscalidad',description:'Control documental, validaciones y evidencias',entries:[
 entry('/finance/tax/obligations','Obligaciones tributarias','Seguimiento de obligaciones y pagos.',FIN),
 entry('/finance/tax/potato','Cuota de fomento de la papa','Registro interno y expedientes mensuales.',FIN,'fnfp'),
 entry('/finance/tax','Gestión fiscal','Configuración y referencias tributarias.',FIN),
 entry('/finance/documents','Documentos empresariales','Facturas, documentos soporte y notas internas.',FIN),
 entry('/finance/documents/fiscal','Desglose fiscal','Reglas por producto y cálculos.',FIN),
 entry('/finance/documents/factus-preparation','Preparación Factus','Documentos preparados para sandbox.',FIN),
 entry('/finance/documents/incidents','Incidentes fiscales','Conciliación de incidentes y resultados inciertos.',FIN),
 entry('/finance/documents/responses','Respuestas fiscales','Historial y revisión de respuestas.',FIN),
 entry('/finance/documents/simulation','Simulación fiscal','Configuración y ejecución de ensayos.',FIN),
 entry('/finance/documents/providers','Proveedores fiscales','Configuración de adaptadores.',FIN),
 entry('/finance/documents/preflight','Preparación de adaptadores','Validaciones previas a integración.',FIN),
 entry('/finance/documents/simulation/worklist','Control de simulaciones fiscales','Ensayos y resultados de validación.',FIN),
 entry('/finance/documents/external','Conciliación fiscal externa','Identidad, evidencias y contingencias.',FIN,'dian cufe cude cuds'),
 entry('/evidence','Expedientes privados','Archivos y revisión documental.',WARE),
 entry('/evidence/ocr','Extracción OCR','Reconocimiento óptico y revisión.',WARE),
 entry('/evidence/identity','Identificaciones protegidas','Verificación documental restringida.',ADMIN),
 entry('/evidence/attestations','Aceptaciones documentales','Constancias autenticadas con MFA.',WARE,'firma')]},
 {id:'integration',label:'Integración y control',description:'Aprobaciones, notificaciones y trazabilidad',entries:[
 entry('/integration','Pendientes y trazabilidad','Seguimiento transversal de operaciones.',FIN),
 entry('/integration/automation','Automatización y alertas','Reglas y eventos de negocio.',FIN),
 entry('/integration/workflow','Tareas y notificaciones','Seguimiento del trabajo.',FIN),
 entry('/integration/processes','Flujos y aprobaciones','Procesos y revisiones.',FIN),
 entry('/integration/communications','Comunicaciones','WhatsApp, correo y consentimientos.',FIN),
 entry('/integration/receipts','Confirmación de solicitudes','Consulta de operaciones idempotentes.',OPS),
 entry('/integration/integrity','Integridad empresarial','Conciliaciones entre módulos.',FIN)]},
 {id:'admin',label:'Administración',description:'Configuración y seguridad',entries:[
 entry('/admin/health','Salud operativa','Pendientes críticos, recuperación y continuidad.',ADMIN,'seguridad observabilidad backup'),
 entry('/admin/opening','Apertura empresarial','Saldos iniciales y revisión de apertura.',FIN),
 entry('/admin','Administración empresarial','Usuarios, permisos y configuración.',ADMIN),
 entry('/admin/setup','Puesta en marcha','Preparación inicial de la empresa.',ADMIN),
 entry('/admin/imports','Importación de catálogos','Incorporación revisada de datos maestros.',ADMIN)]}
];
export function modulesForRole(role){return groups.map(g=>({...g,entries:g.entries.filter(e=>e.roles.includes(role))})).filter(g=>g.entries.length);}
export function searchModules(groups,query){const normalize=v=>v.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-CO');const terms=normalize(query.trim()).split(/\s+/).filter(Boolean).slice(0,12);return groups.map(g=>({...g,entries:g.entries.filter(e=>terms.every(t=>normalize([g.label,e.label,e.description,e.keywords].join(' ')).includes(t)))})).filter(g=>g.entries.length);}
export function moduleHref(path,org){if(!groups.some(g=>g.entries.some(e=>e.path===path))||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)))throw Error('Invalid module destination');return path+'?'+new URLSearchParams({org});}
