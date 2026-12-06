'use server'
import {executeMutation,type MutationResult} from '../../lib/command-execution'
export type FinanceResult=MutationResult
const allowed=new Set(['transport.create','transport.authorize','transport.calculate','transport.approve','transport.cancel','transport.advance','transport.pay','transport.refund'])
const potatoActions=new Set(['potato.detail','potato.detail_review','potato.packet','potato.packet_review','potato.submit_record','potato.submit_review'])
const customerRefundActions=new Set(['customer_refund.propose','customer_refund.review'])
const salesTaxActions=new Set(['sales_tax.prepare'])
const factusPreparationActions=new Set(['factus_prepare.create','factus_prepare.review','factus_prepare.cancel'])
const productFiscalActions=new Set(['product_tax.create','product_tax.review','fiscal_calc.create','fiscal_calc.review','fiscal_calc.cancel'])
const cashPlanActions=new Set(['cash_plan.create','cash_plan.review','cash_plan.cancel'])
const bankImportActions=new Set(['bank.import'])
const bankGroupActions=new Set(['bank.group_create','bank.group_review'])
const identityActions=new Set(['identity.enqueue','identity.review','identity.cancel'])
const ocrActions=new Set(['ocr.enqueue','ocr.review','ocr.cancel','ocr.enqueue_batch','ocr.recover'])
const evidenceActions=new Set(['evidence.abandon','evidence.approve','evidence.reject'])
const setupActions=new Set(['setup.configure','setup.confirm'])
const integrityActions=new Set(['integrity.open','integrity.note','integrity.resolve'])
const processActions=new Set(['process.publish','process.retire','process.attach','process.assign','process.submit','process.review','process.cancel'])
const workflowActions=new Set(['workflow.assign','workflow.start','workflow.note','workflow.read'])
const automationActions=new Set(['automation.configure','automation.run','automation.acknowledge'])
const incidentActions=new Set(['incident.open','incident.assign','incident.note','incident.propose','incident.review'])
const adapterActions=new Set(['adapter.route'])
const preflightActions=new Set(['preflight.create','preflight.decide','preflight.cancel'])
const providerActions=new Set(['provider.create','provider.revise','provider.review','provider.retire'])
const simulationActions=new Set(['simulation.create','simulation.run','simulation.reconcile','simulation.cancel'])
const documentActions=new Set(['document.series.create','document.series.approve','document.series.reject','document.create','document.note','document.prepare','document.reject','document.queue','document.queue.cancel'])
const fiscalActions=new Set(['fiscal.create','fiscal.approve','fiscal.reject','fiscal.remit'])
const taxActions=new Set(['tax.profile.create','tax.profile.approve','tax.profile.reject','tax.unit.create','tax.unit.approve','tax.unit.reject','tax.rule.create','tax.rule.approve','tax.rule.reject','tax.assess.create','tax.assess.approve','tax.assess.reject'])
const stockActions=new Set(['correction.create','correction.approve','correction.reject','cost.create','cost.approve','cost.reject'])
const ledgerActions=new Set(['ledger.account','ledger.center','ledger.period','ledger.rule','ledger.cash_map','ledger.manual','ledger.source','ledger.reverse','ledger.post','ledger.reject','ledger.close'])
const treasuryActions=new Set(['cash.create','cash.opening','cash.transfer','cash.link_producer','cash.link_transport','receivable.create','receivable.approve','receivable.reject','customer.receive','advance.create','advance.apply','advance.refund','bank.add','bank.match'])
const producerActions=new Set(['valuation.propose','valuation.approve','valuation.reject','terms.propose','terms.approve','terms.reject','producer.create','producer.approve','producer.reject','producer.pay'])
const messages:Record<string,string>={
 'potato register contains unresolved assessments':'Existen evaluaciones de la cuota con datos pendientes o alcance no soportado.',
 'levy due dates differ from reviewed deadline':'Los vencimientos registrados no coinciden con el plazo revisado.',
 'monthly packet changed; reject and prepare again':'Cambió el registro; rechaza y vuelve a preparar el expediente.',
 'independent potato review required':'Otro usuario financiero debe revisar este registro.',
 'refund split changed; reject and prepare again':'Cambió el reparto entre cartera y devolución; rechaza y prepara nuevamente.',
 'insufficient recorded cash for refund':'Saldo disponible insuficiente para registrar la devolución.',
 'invalid refund amount date or support':'Revisa el valor pendiente, fecha y soporte del reintegro.',
 'independent refund review required':'Otro usuario debe revisar el reintegro.',
 'credit exceeds unpaid balance; refund workflow required':'El crédito supera el saldo pendiente; requiere flujo de devolución al cliente.',
 'original VAT reclassification must be posted first':'Contabiliza primero la reclasificación del IVA original.',
 'post earlier credit adjustments first':'Contabiliza primero las notas crédito anteriores del mismo original.',
 'posted original direct sale required':'Primero debe contabilizarse la cartera de la venta propia original.',
 'tax accounting support required':'Se requiere un soporte y una justificación verificables.',
 'commercial fiscal identity changed':'La identificación o el total comercial no coincide con el documento congelado.',
 'invalid fiscal customer mapping':'Revisa la identificación, municipio, tributo y tipo de persona.',
 'invalid fiscal payment mapping':'La forma de pago no coincide con el vencimiento registrado.',
 'provider precision cannot reproduce commercial totals':'La precisión del proveedor no permite representar exactamente las cantidades y valores registrados.',
 'fiscal unit mapping missing or incompatible':'Falta una unidad de medida compatible con la presentación.',
 'provider preparation changed':'Los datos o el perfil cambiaron; revisa y prepara de nuevo.',
 'approved product fiscal rule missing':'Falta una regla fiscal aprobada y vigente para un producto.',
 'overlapping approved fiscal rules':'Ya existe una regla aprobada para este intervalo.',
 'independent fiscal review required':'Otro usuario financiero debe revisar la propuesta.',
 'fiscal calculation source changed':'El documento o las reglas cambiaron; prepara una nueva revisión.',
 'active fiscal calculation exists':'Ya existe un cálculo fiscal activo.',
 'commercial tax-inclusive confirmation required':'Confirma que el total comercial incluye el IVA aplicable.',
 'cash plan already active':'La obligación ya tiene una programación activa.',
 'cash plan date or amount invalid':'La fecha o el importe supera el límite permitido.',
 'cash plan source changed':'El saldo o la fecha cambió; rechaza la propuesta y vuelve a programar.',
 'independent cash plan review required':'Otro usuario financiero debe revisar la propuesta.',
 'duplicate bank import reference':'Una referencia del archivo está repetida o ya existe en esta cuenta.',
 'invalid bank import row':'Revisa el formato de cada línea del extracto.',
 'invalid bank import date or amount':'La fecha o el valor del extracto no es válido.',
 'bank reconciliation already assigned':'Un movimiento o extracto ya pertenece a una conciliación.',
 'reconciliation group totals or direction mismatch':'Los totales y el sentido de ambas selecciones deben coincidir.',
 'reconciliation requires unique same-direction bank lines':'Selecciona registros únicos del mismo sentido.',
 'independent reconciliation review required':'La revisión requiere una persona diferente a quien preparó el grupo.',
 'reconciliation group already reviewed':'El grupo ya fue revisado.',
 'identity authorization required':'Confirma la autorización y finalidad del tratamiento.',
 'driver identity reference incomplete':'El conductor debe tener identificación registrada.',
 'driver license reference incomplete':'Registra la categoría y vigencia de la licencia en el catálogo.',
 'identity check already exists':'Ya existe una verificación para este documento o versión del expediente.',
 'independent identity reviewer required':'Otro administrador debe revisar el original.',
 'identity source changed':'El expediente cambió. Rechaza la verificación y solicita una nueva.',
 'manual identity confirmation required':'Confirma las comprobaciones manuales requeridas.',
 'identity queue limit reached':'La cola protegida alcanzó su límite.',
 'setup revision changed':'La configuración cambió. Actualiza la página.',
 'setup core incomplete':'Completa primero los requisitos operativos.',
 'invalid setup date':'Revisa la fecha prevista de inicio.',
 'integrity finding unavailable':'La diferencia ya no aparece en la comprobación actual.',
 'integrity revision changed':'El expediente cambió o fue resuelto.',
 'independent integrity reviewer required':'Otro administrador debe confirmar la resolución.',
 'integrity finding persists':'La diferencia todavía existe en los registros originales.',
 'workflow template version changed':'La plantilla cambió. Actualiza la consulta.',
 'workflow dependencies incomplete':'Completa los pasos anteriores requeridos.',
 'independent workflow reviewer required':'Otro administrador debe revisar el paso.',
 'workflow step revision changed':'El paso cambió. Actualiza el proceso.',
 'workflow process not active':'El proceso ya no está activo.',
 'workflow process revision changed':'El proceso cambió. Actualiza la consulta.',
 'workflow template unavailable':'No existe una plantilla activa para esta tarea.',
 'workflow revision changed or resolved':'La tarea cambió o fue resuelta. Actualiza la pantalla.',
 'workflow assignee unavailable':'El responsable no pertenece al equipo autorizado.',
 'workflow already assigned':'La tarea ya tiene ese responsable.',
 'assigned workflow investigator required':'Esta operación requiere autorización del responsable.',
 'automation revision changed':'La regla o alerta cambió. Actualiza la pantalla.',
 'automation rule disabled':'La regla está deshabilitada.',
 'automation run cooldown':'Espera 30 segundos desde la última ejecución.',
 'incident source not eligible':'El estado del ensayo ya no permite abrir esta incidencia.',
 'incident already recorded for source':'Ya se registró una incidencia para este resultado.',
 'incident revision changed or closed':'La incidencia cambió o fue cerrada. Actualiza la consulta.',
 'incident source still unresolved':'Resuelve o documenta primero el estado real del ensayo.',
 'assigned investigator required':'La propuesta corresponde al responsable asignado.',
 'independent incident administrator required':'Se requiere otro administrador para revisar el cierre.',
 'incident assignee unavailable':'El responsable no tiene una membresía financiera activa.',
 'adapter route invalidated':'El manifiesto o proveedor dejó de estar vigente. No se ejecutó el ensayo.',
 'adapter not installed':'No existe un adaptador instalado para este perfil.',
 'reviewed manifest required':'Se requiere un manifiesto revisado y vigente.',
 'queue already has simulation':'Este documento ya tiene un ensayo. No se puede atribuir retroactivamente a un proveedor.',
 'provider capability mismatch':'El proveedor no admite este tipo de documento.',
 'document snapshot mismatch':'La instantánea no coincide con el documento preparado.',
 'document line total mismatch':'Las líneas no coinciden con la base documentada.',
 'document preflight incomplete':'El documento no cumple los requisitos internos.',
 'preflight revision changed':'La revisión cambió. Actualiza la pantalla.',
 'independent preflight review required':'Otro usuario financiero debe realizar la revisión.',
 'preflight snapshot changed':'La configuración o la instantánea cambió; cancela y prepara nuevamente.',
 'provider revision changed':'La configuración cambió. Actualiza y revisa la versión vigente.',
 'independent provider review required':'Otro administrador debe revisar la configuración.',
 'invalid provider configuration':'Revisa el perfil y sus capacidades.',
 'only draft provider may be revised':'Solo se pueden editar perfiles en borrador.',
 'simulation not runnable':'El ensayo no admite otro intento en su estado actual o se canceló su origen.',
 'simulation retry not due':'Aún no ha llegado el momento del siguiente intento.',
 'simulation not reconcilable':'El resultado simulado no puede conciliarse en su estado actual.',
 'independent simulation reconciliation required':'Otro usuario financiero debe conciliar el resultado incierto.',
 'simulation not cancellable':'No se puede cancelar el ensayo en este estado.',
 'invalid sandbox payload':'La instantánea interna no supera la comprobación de integridad.',
 'independent OCR review required':'Otro usuario debe revisar el resultado OCR.',
 'OCR result not ready':'El resultado todavía no está disponible para revisión.',
 'OCR queue limit reached':'La cola alcanzó su límite de trabajos pendientes.',
 'invalid OCR decimal':'Usa un importe decimal sin separadores de miles.',
 'invalid OCR date':'Revisa la fecha de la extracción.',
 'invalid OCR review decision':'La decisión o los campos revisados no son válidos.',
 'verified upload required':'El archivo todavía no fue verificado por el servidor.',
 'invalid evidence replacement':'Selecciona una versión anterior vigente del mismo expediente.',
 'evidence storage quota reached':'Se alcanzó la cuota documental de esta empresa.',
 'document party identification required':'Completa el tipo y número de identificación del tercero.',
 'invalid document date':'Revisa la fecha del documento y su origen.',
 'document series exhausted':'La serie interna agotó sus consecutivos.',
 'document fiscal snapshot changed':'Las evaluaciones fiscales cambiaron. Rechaza y vuelve a preparar el borrador.',
 'pending fiscal review':'Resuelve primero las evaluaciones fiscales pendientes.',
 'cumulative notes exceed original base':'Las notas de disminución superan la base original.',
 'invalid supplier invoice date':'Revisa la fecha de emisión del proveedor.',
 'fiscal deduction exceeds producer balance':'El descuento supera el saldo disponible del productor.',
 'fiscal obligation must be posted first':'Contabiliza primero la obligación fiscal.',
 'remittance exceeds fiscal balance':'El pago supera la obligación fiscal pendiente.',
 'invalid collection authority':'Selecciona un tercero jurídico recaudador válido.',
 'unposted fiscal obligations exist':'Hay obligaciones fiscales pendientes de aprobación o contabilización.',
 'overlapping approved fiscal profile':'Ya existe un perfil aprobado con vigencia superpuesta.',
 'overlapping approved fiscal rule':'Existe una regla fiscal aprobada para el mismo concepto, jurisdicción, fuente y vigencia.',
 'incomplete fiscal profile':'Completa los perfiles fiscales antes de aplicar el cálculo.',
 'potato levy requires origin, stage and prior collection review':'Verifica el origen, etapa de recaudo y recaudo previo de la cuota de papa.',
 'overlapping document and line assessment':'El concepto ya se evaluó en el documento o en sus líneas.',
 'invalid fiscal decimal':'Revisa el formato decimal del importe o tarifa.',
 'COP organization required':'El motor fiscal inicial requiere moneda COP.',
 'producer voucher required':'Contabiliza primero la liquidación del productor.',
 'receivable vouchers required':'Contabiliza primero la cartera de todas las entregas de esta liquidación.',
 'review pending inventory voucher first':'Aprueba o rechaza primero el comprobante pendiente del lote.',
 'unposted inventory sources exist':'Hay fuentes de inventario pendientes de contabilización o regularización.',
 'unposted commission sources exist':'Existen comisiones pendientes de contabilización.',
 'loss exceeds available stock':'La merma supera las existencias no reservadas.',
 'correction would strand quantity or weight':'La corrección dejaría cantidades sin peso o peso sin cantidades.',
 'return exceeds rejected quantity or lot capacity':'El retorno supera lo rechazado o la capacidad del lote.',
 'correction exceeds delivery differences':'La cantidad supera las diferencias pendientes de resolución.',
 'voucher is not balanced':'El comprobante debe tener débitos y créditos iguales y positivos.',
 'manual posting to controlled account forbidden':'Esta cuenta auxiliar solo admite registros originados en el módulo correspondiente.',
 'accounting source date is locked':'La fecha pertenece a un período contable cerrado.',
 'accounting period is not open':'El período contable no está abierto.',
 'ledger mapping class mismatch':'La clasificación de la cuenta no corresponde a la regla.',
 'mapping requires unused account':'La parametrización requiere una cuenta sin movimientos contables.',
 'missing cash ledger mapping':'Configura primero la cuenta contable de caja o banco.',
 'unposted accounting sources exist':'Existen operaciones pendientes de contabilización.',
 'unposted treasury payments exist':'Hay pagos sin vincular a tesorería.',
 'period contains draft vouchers':'Hay comprobantes pendientes de aprobación.',
 'earlier accounting period remains open':'Cierra primero los períodos anteriores.',
 'insufficient cash account balance':'No hay saldo disponible suficiente en la cuenta.',
 'receipt allocations must equal received amount':'El valor recibido debe coincidir exactamente con la suma de las aplicaciones.',
 'collection exceeds receivable balance':'El cobro supera el saldo de cartera.',
 'advance exceeds available or payable balance':'El anticipo supera el saldo disponible o la obligación pendiente.',
 'advance and settlement do not match':'La liquidación no pertenece a la misma compra y productor.',
 'refund exceeds unused advance':'El reintegro supera el anticipo no aplicado.',
 'bank statement and movement do not match':'El extracto y el movimiento no coinciden en cuenta, signo o importe.',
 'bank date outside matching window':'La fecha está fuera del intervalo de conciliación.',
 'opening requires unused account and documented balance':'El saldo inicial solo se registra en una cuenta sin movimientos y con justificación.',
 'payment account mismatch':'La cuenta no corresponde al medio de pago o moneda.',
 'no accepted quantity to collect':'No existe mercancía aceptada para generar cartera.',
 'invalid treasury date':'La fecha del movimiento no es válida.',
 'independent review required':'Se requiere revisión de un usuario diferente.',
 'approved valuation required':'Se necesita una valoración aprobada.',
 'negative producer settlement':'Los descuentos no pueden superar el valor neto.',
 'commission exceeds gross amount':'La comisión supera el valor bruto.',
 'per-unit commission requires homogeneous presentation units':'La comisión por unidad requiere presentaciones homogéneas.',
 'invalid settlement date':'La fecha de liquidación no es válida.',
 'invalid payment date':'La fecha de pago no es válida.',
 'approved settlement required':'Se requiere liquidación aprobada.',
 'no accepted quantity to settle':'No hay cantidad aceptada para liquidar.',
 'independent authorization required':'Otro usuario financiero debe autorizar el acuerdo.',
 'independent approval required':'Otro usuario financiero debe aprobar la liquidación.',
 'invalid freight beneficiary':'El beneficiario debe ser el conductor asignado, el propietario del vehículo o un transportador.',
 'invalid unloading beneficiary':'El beneficiario debe estar registrado como descargador.',
 'mixed presentation units require a weight or trip rate':'La carga mezcla unidades. Usa una tarifa por peso o viaje.',
 'actual unloaded weight not captured':'No hay peso real descargado. Usa la base despachada o una unidad compatible.',
 'advance exceeds authorized balance':'El anticipo supera el saldo autorizado o el estado no lo permite.',
 'payment exceeds approved balance':'El pago supera el saldo aprobado o aún no existe liquidación aprobada.',
 'refund exceeds recoverable amount':'El reintegro supera el valor por recuperar.',
 'completed dispatch and authorized contract required':'Se requiere un despacho terminado y un acuerdo autorizado.',
 'contract cannot be authorized':'El acuerdo no se puede autorizar en su estado actual.',
 'negative settlement':'Los descuentos no pueden superar el importe base.',
 'invalid adjustment direction':'Revisa el signo del concepto de ajuste.',
 'payment date cannot be in the future':'La fecha del movimiento no puede estar en el futuro.',
 'idempotency key conflict':'La solicitud ya existe con otros datos.'
}
export async function financeOperation(org:string,req:string,act:string,p:Record<string,unknown>):Promise<FinanceResult>{
 const admitted=allowed.has(act)||producerActions.has(act)||treasuryActions.has(act)||ledgerActions.has(act)||stockActions.has(act)||taxActions.has(act)||fiscalActions.has(act)||documentActions.has(act)||simulationActions.has(act)||providerActions.has(act)||preflightActions.has(act)||adapterActions.has(act)||incidentActions.has(act)||automationActions.has(act)||workflowActions.has(act)||processActions.has(act)||integrityActions.has(act)||setupActions.has(act)||evidenceActions.has(act)||ocrActions.has(act)||identityActions.has(act)||bankGroupActions.has(act)||bankImportActions.has(act)||cashPlanActions.has(act)||productFiscalActions.has(act)||factusPreparationActions.has(act)||salesTaxActions.has(act)||customerRefundActions.has(act)||potatoActions.has(act)
 if(!admitted)return{ok:false,message:'Operación no admitida.',retryable:false}
 const roles=(identityActions.has(act)||setupActions.has(act)||act==='integrity.resolve'||['process.publish','process.retire','process.cancel','process.review'].includes(act)||providerActions.has(act)||(automationActions.has(act)&&act!=='automation.acknowledge'))?['owner','admin']:(evidenceActions.has(act)||ocrActions.has(act))?['owner','admin','accountant','logistics']:act==='correction.create'?['owner','admin','logistics']:act.startsWith('correction.')?['owner','admin']:['owner','admin','accountant']
 const rpc=potatoActions.has(act)?(act.startsWith('potato.submit_')?'potato_submission_command':'potato_collection_command'):customerRefundActions.has(act)?'customer_refund_command':salesTaxActions.has(act)?'sales_tax_posting_command':factusPreparationActions.has(act)?'factus_preparation_command':productFiscalActions.has(act)?'product_fiscal_command':cashPlanActions.has(act)?'cash_plan_command':bankImportActions.has(act)?'bank_import_command':bankGroupActions.has(act)?'bank_group_command':identityActions.has(act)?'driver_document_command':setupActions.has(act)?'company_setup_command':integrityActions.has(act)?'integrity_command':processActions.has(act)?'workflow_process_command':workflowActions.has(act)?'workflow_command':automationActions.has(act)?'automation_command':incidentActions.has(act)?'fiscal_incident_command':adapterActions.has(act)?'fiscal_adapter_route_command':preflightActions.has(act)?'fiscal_preflight_command':providerActions.has(act)?'fiscal_provider_command':simulationActions.has(act)?'fiscal_simulation_command':ocrActions.has(act)?'ocr_command':evidenceActions.has(act)?'evidence_command':documentActions.has(act)?'document_command':fiscalActions.has(act)?'fiscal_execution_command':taxActions.has(act)?'tax_command':stockActions.has(act)?'stock_cost_command':ledgerActions.has(act)?'ledger_command':treasuryActions.has(act)?'treasury_command':producerActions.has(act)?'producer_command':'finance_command'
 return executeMutation({org,req,act,payload:p,maxBytes:60000,roles,invoke:(client,payload)=>client.rpc(rpc,{org,req,act,p:payload}),classify:error=>{
 const message=error.message.startsWith('missing ledger mapping:')?'Falta parametrizar la cuenta: '+error.message.split(':')[1].trim():Object.hasOwn(messages,error.message)?messages[error.message]:undefined
 if(message)return{ok:false,message,retryable:false}
 if(['42501','23505','23503','23514','23502','22023','22P02','P0001','P0002','22003'].includes(error.code))return{ok:false,message:error.code==='23505'?'Acuerdo, referencia de pago o solicitud duplicada.':'La operación no cumple las condiciones financieras.',retryable:false}
 return{ok:false,message:'No se confirmó el resultado. Reintenta la misma solicitud.',retryable:true}
 },paths:['/finance','/finance/producers','/finance/treasury','/finance/reconciliation','/finance/liquidity','/finance/ledger','/finance/ledger/closing','/finance/ledger/sales-tax','/finance/ledger/customer-refunds','/finance/ledger/inventory','/finance/tax','/finance/tax/obligations','/finance/tax/potato','/finance/documents','/finance/documents/simulation','/finance/documents/providers','/finance/documents/preflight','/finance/documents/fiscal','/finance/documents/factus-preparation','/finance/documents/incidents','/integration','/integration/automation','/integration/workflow','/integration/processes','/integration/integrity','/admin/setup','/finance/documents/simulation/worklist','/evidence','/evidence/ocr','/evidence/identity','/operations/costing','/operations','/analytics','/']})
}
