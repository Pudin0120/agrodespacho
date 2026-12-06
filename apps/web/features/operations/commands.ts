'use server'
import {executeMutation,type MutationResult} from '../../lib/command-execution'
export type CommandResult=MutationResult
const roles:Record<string,string[]>={}
for(const action of ['purchase.create','purchase.close','purchase.cancel','sale.create','sale.close','sale.cancel']) roles[action]=['owner','admin','commercial']
for(const action of ['dispatch.quick','dispatch.create','dispatch.depart','dispatch.cancel','dispatch.deliver']) roles[action]=['owner','admin','logistics']
const attestationActions=new Set(['attestation.request','attestation.sign','attestation.decline','attestation.cancel','attestation.expire'])
for(const a of attestationActions)roles[a]=a==='attestation.request'?['owner','admin']:['owner','admin','accountant','logistics']
const externalFiscalActions=new Set(['external_fiscal.prepare','external_fiscal.review'])
for(const a of externalFiscalActions)roles[a]=['owner','admin','accountant']
const fiscalContinuityActions=new Set(['fiscal_identity.prepare','fiscal_identity.review','fiscal_outage.prepare','fiscal_outage.review','fiscal_outage.restore'])
for(const a of fiscalContinuityActions)roles[a]=a.startsWith('fiscal_identity.')||a==='fiscal_outage.restore'?['owner','admin']:['owner','admin','accountant']
const costActions=new Set(['transport_cost.prepare','transport_cost.review','transport_cost.supersede'])
for(const a of costActions)roles[a]=['owner','admin','accountant']
const contingencyActions=new Set(['rndc_contingency.open','rndc_contingency.review','rndc_contingency.restore','rndc_contingency.report','rndc_contingency.report_review'])
for(const a of contingencyActions)roles[a]=['rndc_contingency.open','rndc_contingency.report'].includes(a)?['owner','admin','logistics']:['owner','admin']
const rndcActions=new Set(['rndc.configure','rndc.prepare','rndc.review','rndc.supersede','rndc.close_prepare','rndc.close_review'])
for(const a of rndcActions)roles[a]=['rndc.prepare','rndc.close_prepare'].includes(a)?['owner','admin','logistics']:['owner','admin']
const communicationActions=new Set(['communication.consent','communication.template','communication.template_review','communication.template_retire','communication.prepare','communication.review','communication.cancel','communication.manual','communication.external_status'])
for(const a of communicationActions)roles[a]=['communication.prepare','communication.cancel'].includes(a)?['owner','admin','accountant']:['owner','admin']
const scaleActions=new Set(['scale.configure','scale.capture'])
roles['scale.configure']=['owner','admin']
roles['scale.capture']=['owner','admin','logistics']
const weighingActions=new Set(['weighing.configure','weighing.record','weighing.review'])
for(const a of weighingActions)roles[a]=a==='weighing.record'?['owner','admin','logistics']:['owner','admin']
const transformActions=new Set(['lot.split','lot.merge'])
for(const a of transformActions)roles[a]=['owner','admin']
const qualityActions=new Set(['quality.inspect','quality.release'])
roles['quality.inspect']=['owner','admin','logistics']
roles['quality.release']=['owner','admin']
const warehouseActions=new Set(['warehouse.transfer_start','warehouse.transfer_receive','warehouse.transfer_cancel','warehouse.count_record','warehouse.count_review'])
for(const a of warehouseActions)roles[a]=a==='warehouse.count_review'?['owner','admin']:['owner','admin','logistics']
const fleetActions=new Set(['fleet.configure','fleet.reading','fleet.work_open','fleet.work_complete','fleet.work_cancel','fleet.inspect'])
for(const a of fleetActions)roles[a]=['fleet.configure','fleet.work_cancel'].includes(a)?['owner','admin']:['owner','admin','logistics']
const scheduleActions=new Set(['schedule.block','schedule.release','schedule.reschedule'])
for(const a of scheduleActions)roles[a]=['owner','admin','logistics']
const routeActions=new Set(['destination.create','destination.edit','destination.archive','route.create','route.from_dispatch','route.edit','route.archive'])
for(const a of routeActions)roles[a]=['owner','admin','logistics']
const maintenanceActions=new Set(['party.edit','party.status','driver.status','vehicle.edit','presentation.status'])
for(const a of ['party.edit','party.status'])roles[a]=['owner','admin']
for(const a of ['driver.status','vehicle.edit'])roles[a]=['owner','admin','logistics']
roles['presentation.status']=['owner','admin','commercial']
const catalogActions=new Set(['party.create','party.add_role','driver.configure','vehicle.create','presentation.create'])
for(const a of ['party.create','party.add_role'])roles[a]=['owner','admin','commercial','logistics']
for(const a of ['driver.configure','vehicle.create'])roles[a]=['owner','admin','logistics']
roles['presentation.create']=['owner','admin','commercial']
const sipsaProfileActions=new Set(['sipsa_profile.create','sipsa_profile.review','sipsa_profile.retire'])
for(const a of sipsaProfileActions)roles[a]=['owner','admin']
const sipsaActions=new Set(['sipsa.import','sipsa.approve','sipsa.reject','sipsa.map'])
roles['sipsa.import']=['owner','admin','commercial']
for(const a of ['sipsa.approve','sipsa.reject'])roles[a]=['owner','admin','accountant']
roles['sipsa.map']=['owner','admin']
roles['price.record']=['owner','admin','commercial']
roles['stock.receive']=['owner','admin','commercial','logistics']
const messages:Record<string,string>={
 'MFA session required for attestation':'Necesitas una sesión verificada con MFA de nivel 2 para aceptar.',
 'eligible independent signer required':'Selecciona una persona distinta y autorizada para esta categoría.',
 'explicit document acceptance required':'La frase y huella deben coincidir con la solicitud.',
 'attestation evidence changed':'La evidencia cambió. No se registró la aceptación.',
 'attestation OCR review changed':'La revisión OCR vinculada cambió.',
 'external fiscal counterparty differs':'El tercero no coincide con el documento interno.',
 'external fiscal amount mismatch':'Los valores externos no coinciden con el cálculo aprobado.',
 'external fiscal original mismatch':'Comprueba el identificador, número, fecha y partes del documento original.',
 'external fiscal calculation changed':'El cálculo fiscal cambió o dejó de estar aprobado.',
 'reviewed restored fiscal outage required':'Revisa la contingencia y registra el restablecimiento antes de conciliar.',
 'overlapping approved issuer identity':'Ya existe una identidad fiscal aprobada para el período.',
 'required source header missing':'Completa todos los encabezados requeridos del archivo oficial.',
 'ambiguous source header mapping':'Los encabezados deben ser distintos y los códigos deben configurarse en pareja.',
 'approved acquisition profile required':'El perfil debe estar aprobado.',
 'communication consent changed or revoked':'El consentimiento cambió o fue revocado.',
 'communication consent revision changed':'El consentimiento cambió. Actualiza la página.',
 'communication source state changed':'La operación o los datos de origen cambiaron. Cancela el borrador.',
 'communication contact changed':'El contacto cambió. Registra un nuevo consentimiento.',
 'consent address must match active party contact':'El contacto autorizado debe coincidir con el tercero activo.',
 'recipient not related to dispatch':'El destinatario no pertenece a este despacho.',
 'template requires ordered placeholders 1 through 4':'La plantilla requiere los cuatro parámetros en orden.',
 'scale revision changed or inactive':'La báscula cambió de configuración o fue deshabilitada. Actualiza y captura de nuevo.',
 'scale revision changed':'La configuración cambió. Actualiza la página.',
 'scale verification expired':'La vigencia de verificación registrada expiró.',
 'scale branch mismatch':'La báscula debe pertenecer a la sucursal de la operación.',
 'scale capture session reused':'La sesión de captura ya tiene un comprobante registrado.',
 'invalid or unstable gross scale frame':'La trama no contiene una lectura bruta estable válida en kg.',
 'scale reading exceeds capacity or resolution':'La lectura excede la capacidad o no coincide con la división registrada.',
 'unstable scale sample window':'Las muestras no tienen un peso estable idéntico.',
 'invalid or stale scale sample time':'Las muestras son antiguas o tienen tiempos inválidos.',
 'gross and tare windows overlap':'El bruto y la tara requieren ventanas separadas.',
 'scale capture requires same local business date':'Ambas lecturas deben corresponder a la fecha local actual.',
 'direct agro eligibility evidence required':'La contratación directa requiere propietario registrado, origen rural, destino urbano y productos frescos de servicio público.',
 'direct registration must precede first loading':'El registro externo debe ser anterior al primer cargue y las horas deben ser reales.',
 'direct agro limited to reviewed fresh vegetable classifications':'Comprueba la clasificación oficial de producto fresco y su soporte.',
 'exact direct product mapping required':'Clasifica todos los productos del despacho una sola vez.',
 'direct reference must match trip registration':'La referencia debe corresponder al radicado de contratación directa.',
 'municipal destination outside origin':'El destino municipal debe pertenecer al mismo municipio de origen.',
 'active ministry contingency required':'La contingencia no está activa. Consulta el estado oficial y actualiza el expediente.',
 'reviewed ministry contingency required':'Selecciona una contingencia del Ministerio revisada.',
 'contingency restored; regularize before departure':'El servicio se restableció. Regulariza el expediente antes de salir.',
 'regularization required before official closure review':'Registra y revisa la regularización oficial antes del cierre documental.',
 'ministry outage and both unavailable channels required':'La contingencia exige una falla del Ministerio y ambos canales no disponibles.',
 'official transport reference already registered':'Una referencia oficial ya está registrada.',
 'official transport reference already regularized':'Una referencia oficial ya está regularizada.',
 'amount below reviewed efficient cost':'El flete o el valor a pagar es inferior al costo eficiente consultado.',
 'cost contract amount differs from reviewed value':'El importe del acuerdo no coincide con el valor económico seleccionado.',
 'cost contract changed':'El acuerdo económico cambió. Rechaza y prepara otra revisión.',
 'cost source changed':'El despacho o expediente cambió. Rechaza y prepara otra revisión.',
 'multi-stop official cost requires separate route review':'La consulta para múltiples destinos requiere revisión separada.',
 'invalid dispatch phase for costs':'La fase no corresponde al estado del despacho.',
 'settled contract required for actual comparison':'La comparación final requiere un acuerdo liquidado.',
 'transport packet changed':'El expediente ya no coincide con el despacho. Sustituye o rechaza y prepara otro.',
 'reviewed transport packet required':'Se requiere revisión documental de transporte antes de salir.',
 'transport identity or origin incomplete':'Completa la dirección de la sucursal, identificación y vigencia de licencia.',
 'municipal transport requires separate regulatory workflow':'El transporte municipal requiere tratamiento separado.',
 'private goods ownership requires separate review':'La mercancía en consignación requiere revisión específica de titularidad.',
 'duplicate external remesa reference':'Cada destino requiere una referencia externa de remesa distinta.',
 'invalid weighing measurement':'Verifica la fecha y los pesos. La tara no puede superar el peso bruto.',
 'invalid weighing policy':'Indica una tolerancia válida en kilogramos.',
 'weighing policy changed':'La política de tolerancia cambió. Actualiza la página.',
 'weighing ticket changed':'El comprobante cambió o ya se revisó. Actualiza la página.',
 'weighing review pending':'Resuelve el comprobante pendiente antes de registrar una nueva medición.',
 'weighing evidence not approved or mismatched':'El archivo debe estar aprobado y corresponder al expediente de la operación.',
 'weighing difference exceeds tolerance':'La diferencia supera la tolerancia registrada; no puede conciliarse como conforme.',
 'weighing difference within tolerance':'La diferencia está dentro de la tolerancia registrada.',
 'transformation requires common capital origin and branch':'Los lotes deben compartir origen contable y sucursal.',
 'transformation requires unreserved operable stock':'Solo se transforman existencias libres, sin reservas ni bloqueos.',
 'transformation has unresolved operations':'Resuelve las operaciones, conteos y correcciones pendientes.',
 'transformation requires posted inventory capitalization':'La capitalización original debe estar confirmada.',
 'transformed inventory cost additions unsupported':'No se admiten costos adicionales en existencias transformadas.',
 'merge requires matching quality classification':'Las clasificaciones y estados de calidad deben coincidir.',
 'transformation quantity or weight invalid':'Revisa las cantidades y pesos de origen y remanentes.',
 'split requires a partial quantity':'La división debe dejar existencias en el lote de origen.',
 'merge requires complete input balances':'La consolidación utiliza todos los saldos de cada entrada.',
 'lot quality hold or review overdue':'El lote está en cuarentena o requiere nueva revisión para la fecha del despacho.',
 'quality inspection changed':'La inspección cambió. Actualiza el expediente antes de registrar otra.',
 'quality inspection requires physical stock at warehouse':'La inspección exige mercancía física en almacén, sin traslado pendiente.',
 'quality sample exceeds physical stock':'El peso de la muestra supera las existencias físicas.',
 'current conforming inspection required for release':'Se requiere una inspección conforme vigente pendiente de liberación.',
 'independent quality release required':'Otro administrador debe aprobar la liberación.',
 'invalid quality date':'Verifica la fecha de cosecha y la fecha de próxima revisión.',
 'invalid quality defect percent':'El porcentaje de defectos debe estar entre 0 y 100.',
 'lot has pending warehouse transfer':'El lote está en traslado. Confirma la recepción o cancela el traslado.',
 'transfer requires unreserved operable stock':'El lote debe tener existencias utilizables sin reservas.',
 'lot has unresolved dispatch history':'El lote tiene despachos activos o con excepciones. No se puede trasladar.',
 'lot has pending reconciliation':'Resuelve los conteos o correcciones pendientes antes de trasladar el lote.',
 'count snapshot changed; recount required':'Las existencias cambiaron después del conteo. Rechaza y vuelve a contar.',
 'count loss must reduce quantity and weight':'La merma debe reducir tanto cantidad como peso. Otras diferencias requieren investigación.',
 'warehouse revision changed':'El registro cambió. Actualiza la página.',
 'vehicle has open maintenance order':'Finaliza la orden de mantenimiento abierta antes de desactivar el vehículo.',
 'fleet vehicle technically unavailable':'El vehículo tiene una restricción técnica. Consulta su expediente de flota.',
 'fleet vehicle in transit':'No se puede abrir una orden de mantenimiento con el vehículo en tránsito.',
 'odometer reading decreases or predates latest':'La lectura debe ser igual o superior a la última y no tener fecha anterior.',
 'fleet revision changed':'El registro cambió. Actualiza la página.',
 'invalid maintenance interval':'Configura un intervalo de kilometraje o días válido, o el control documental.',
 'corrective work must be completed':'Una orden correctiva debe completarse; no se puede descartar la avería mediante cancelación.',
 'fleet event must be current':'La inspección o apertura de mantenimiento se registra con la fecha actual.',
 'invalid fleet date':'Revisa la fecha de la operación.',
 'dispatch resource blocked':'El conductor o vehículo tiene un bloqueo para esa fecha.',
 'dispatch resource schedule conflict':'El conductor o vehículo ya tiene un viaje incompatible.',
 'dispatch departure before scheduled date':'No puedes confirmar una salida antes de la fecha programada. Reprograma primero.',
 'resource has scheduled dispatch':'El recurso tiene un viaje reservado o en tránsito. Resuelve el conflicto antes de bloquearlo.',
 'overlapping resource block':'El período coincide con otro bloqueo activo.',
 'schedule revision changed':'La programación cambió. Actualiza la página.',
 'schedule date unchanged':'Selecciona una fecha diferente.',
 'invalid block dates':'El bloqueo debe estar entre hoy y los próximos 365 días.',
 'invalid schedule date':'Selecciona una fecha entre hoy y los próximos 90 días.',
 'destination revision changed':'El destino cambió o está archivado. Actualiza la página.',
 'destination customer immutable':'No se puede cambiar el cliente de un destino; registra uno nuevo.',
 'route revision changed':'La ruta cambió o está archivada. Actualiza la página.',
 'route destination unavailable':'Un destino o su cliente ya no está disponible.',
 'route requires 1 to 20 stops':'La plantilla debe tener entre 1 y 20 destinos.',
 'quick dispatch date out of range':'Programa la salida entre hoy y los próximos 90 días.',
 'driver license expired for dispatch':'La licencia debe estar vigente para la fecha del despacho.',
 'opening inventory capitalization not posted':'Contabiliza primero el inventario de apertura.',
 'unloading rate and unit required together':'Indica conjuntamente la tarifa de descargue y su unidad.',
 'weight inconsistent with presentation':'La cantidad y el peso no coinciden con la presentación.',
 'independent review required':'La revisión debe realizarla otra persona autorizada.',
 'approved source required':'Selecciona una observación publicada.',
 'invalid SIPSA date':'La fecha debe corresponder a un día histórico válido.',
 'invalid SIPSA decimal':'Comprueba el valor decimal en COP/kg.',
 'catalog revision conflict':'Otro usuario modificó este registro. Actualiza la página antes de volver a editar.',
 'catalog has active operations':'El registro tiene operaciones activas, existencias o saldos pendientes. Resuélvelos primero.',
 'driver license or party unavailable':'El conductor necesita un tercero activo y una licencia vigente.',
 'immutable party identity':'Los identificadores originales no se pueden modificar aquí.',
 'immutable vehicle plate':'La placa original no se modifica aquí.',
 'invalid catalog field':'Revisa la longitud y el formato de los datos.',
 'invalid party roles':'Selecciona al menos un rol válido.',
 'invalid party identity':'Comprueba el tipo de persona y el documento.',
 'invalid driver license':'Selecciona una categoría de licencia y su vencimiento.',
 'invalid vehicle capacity or plate':'Verifica la placa y capacidad del vehículo.',
 'invalid vehicle owner':'Selecciona un propietario activo registrado.',
 'invalid nominal weight':'Comprueba el peso nominal de la presentación.',
 'invalid price observation':'Verifica la fecha, el mercado, la fuente y el valor decimal.',
 'positive observation required':'El precio observado debe ser positivo.',
 'invalid active product presentation':'Selecciona un producto y presentación activos que coincidan.',
 'receipt exceeds purchase':'La recepción supera la cantidad contratada.',
 'purchase has pending quantities':'La compra tiene cantidades pendientes de recibir.',
 'purchase already received':'La compra ya recibió mercancía.',
 'sale has pending quantities':'La venta tiene cantidades pendientes de despachar.',
 'sale has undelivered or unresolved quantities':'Existen entregas pendientes o diferencias sin resolver.',
 'sale has allocations':'La venta tiene reservas o cantidades despachadas.',
 'sale is not open':'La venta no está abierta.',
 'purchase is not open':'La compra no está abierta.',
 'invalid supplier':'Selecciona un proveedor o productor activo.',
 'invalid customer':'Selecciona un cliente activo.',
 'invalid branch':'La sucursal no está activa.',
 'invalid quantity':'Revisa la cantidad y precisión de la unidad.',
 'invalid price':'Revisa el valor monetario.',
 'price inconsistent with pricing mode':'El precio fijo requiere un valor; el abierto no admite un valor definitivo.',
 'vehicle capacity is required':'El vehículo debe tener una capacidad definida.',
 'vehicle capacity exceeded':'La carga supera la capacidad del vehículo.',
 'insufficient available stock':'No hay existencias libres suficientes.',
 'allocation would strand quantity or weight':'La asignación dejaría cantidad sin peso o peso sin cantidad.',
 'allocation exceeds order':'La cantidad supera el saldo pendiente.',
 'lot does not match order or branch':'El lote no coincide con la sucursal, producto o presentación.',
 'sale is not open for this customer':'El pedido no corresponde al cliente o está cerrado.',
 'dispatch must be reserved':'El despacho no está reservado.',
 'dispatch must be in transit':'El despacho no está en tránsito.',
 'delivery quantities must reconcile':'Aceptado + rechazado + faltante debe coincidir con lo despachado.',
 'driver unavailable':'El conductor no está disponible o tiene licencia vencida.',
 'vehicle unavailable or capacity changed':'El vehículo no está disponible o cambió su capacidad.',
 'cancellation reason required':'Indica el motivo de cancelación.',
 'idempotency key conflict':'La solicitud ya existe con información diferente.'
}
export async function runOperation(org:string,req:string,act:string,payload:Record<string,unknown>):Promise<CommandResult>{
 const allowed=Object.hasOwn(roles,act)?roles[act]:[]
 if(!allowed.length)return {ok:false,message:'Operación no admitida.',retryable:false}
 return executeMutation({org,req,act,payload,maxBytes:240000,roles:allowed,
 invoke:(client,p)=>attestationActions.has(act)?client.rpc('document_attestation_command',{org,req,act,p}):externalFiscalActions.has(act)?client.rpc('external_fiscal_command',{org,req,act,p}):fiscalContinuityActions.has(act)?client.rpc('fiscal_contingency_command',{org,req,act,p}):communicationActions.has(act)?client.rpc('communication_command',{org,req,act,p}):contingencyActions.has(act)?client.rpc('rndc_contingency_command',{org,req,act,p}):costActions.has(act)?client.rpc('transport_cost_command',{org,req,act,p}):rndcActions.has(act)?client.rpc('transport_compliance_command',{org,req,act,p}):scaleActions.has(act)?client.rpc('scale_device_command',{org,req,act,p}):weighingActions.has(act)?client.rpc('weighing_command',{org,req,act,p}):transformActions.has(act)?client.rpc('lot_transform',{org,req,act,p}):qualityActions.has(act)?client.rpc('lot_quality_command',{org,req,act,p}):warehouseActions.has(act)?client.rpc('warehouse_command',{org,req,act,p}):fleetActions.has(act)?client.rpc('fleet_command',{org,req,act,p}):scheduleActions.has(act)?client.rpc('logistics_schedule_command',{org,req,act,p}):routeActions.has(act)?client.rpc('route_template_command',{org,req,act,p}):act==='dispatch.quick'?client.rpc('quick_dispatch',{org,req,p}):sipsaProfileActions.has(act)?client.rpc('sipsa_profile_command',{org,req,act,p}):sipsaActions.has(act)?client.rpc('sipsa_command',{org,req,act,p}):maintenanceActions.has(act)?client.rpc('catalog_maintain',{org,req,act,p}):catalogActions.has(act)?client.rpc('catalog_command',{org,req,act,p}):act==='price.record'?client.rpc('price_record',{org,req,p}):client.rpc('execute_operation',{org,req,act,p}),
 classify:error=>{
 const message=Object.hasOwn(messages,error.message)?messages[error.message]:undefined
 if(error.code==='42501')return {ok:false,message:message||'Operación no autorizada.',retryable:false}
 if(error.code==='23505')return {ok:false,message:message||'Registro duplicado o conductor/vehículo ya asignado.',retryable:false}
 if(error.code==='23503'||error.code==='P0002')return {ok:false,message:'Un registro relacionado ya no está disponible.',retryable:false}
 if(['23514','23502','22P02','22023','P0001','22003'].includes(error.code))return {ok:false,message:message||'Los datos no cumplen las reglas de esta operación.',retryable:false}
 return {ok:false,message:'No se pudo confirmar el resultado. Reintenta sin modificar los datos.',retryable:true}
 },paths:['/operations','/operations/prices','/operations/sipsa','/operations/sipsa-acquisition','/operations/catalog','/operations/quick','/operations/routes','/operations/agenda','/operations/rndc','/operations/rndc-contingencies','/integration/communications','/operations/transport-costs','/operations/fleet','/operations/warehouse','/operations/quality','/operations/transformations','/operations/weighing','/operations/scales','/operations/costing','/analytics','/','/integration','/integration/automation','/integration/workflow','/integration/processes','/finance','/finance/documents/external','/evidence/attestations','/evidence']})
}
