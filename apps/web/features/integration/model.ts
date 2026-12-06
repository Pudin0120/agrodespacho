export const tasks:Record<string,{label:string;path:string;tab?:string}>={
 valuation:{label:'Valorar precio abierto',path:'/finance/producers',tab:'valuations'},
 producer_terms:{label:'Definir términos de intermediación',path:'/finance/producers',tab:'terms'},
 producer_create:{label:'Preparar liquidación de productor',path:'/finance/producers',tab:'settlements'},
 producer_review:{label:'Revisar liquidación de productor',path:'/finance/producers',tab:'settlements'},
 receivable_create:{label:'Preparar cuenta por cobrar',path:'/finance/treasury',tab:'receivables'},
 receivable_review:{label:'Revisar cuenta por cobrar',path:'/finance/treasury',tab:'receivables'},
 transport_review:{label:'Revisar contrato de transporte',path:'/finance'},
 delivery_difference:{label:'Resolver diferencias de entrega',path:'/operations/costing'},
 stock_correction:{label:'Revisar corrección de inventario',path:'/operations/costing'},
 cash_posting:{label:'Vincular movimiento de tesorería',path:'/finance/treasury',tab:'posting'},
 bank_match:{label:'Conciliar extracto bancario',path:'/finance/treasury',tab:'reconciliation'},
 ledger_review:{label:'Revisar comprobante contable',path:'/finance/ledger',tab:'vouchers'},
 inventory_posting:{label:'Contabilizar inventario',path:'/finance/ledger/inventory'},
 commission_posting:{label:'Contabilizar comisión',path:'/finance/ledger/inventory'},
 tax_review:{label:'Revisar evaluación fiscal',path:'/finance/tax',tab:'assessments'},
 fiscal_posting:{label:'Contabilizar obligación fiscal',path:'/finance/tax/obligations'},
 fiscal_deduction:{label:'Revisar deducción fiscal',path:'/finance/tax/obligations'},
 document_create:{label:'Preparar documento comercial',path:'/finance/documents',tab:'sources'},
 document_review:{label:'Revisar documento comercial',path:'/finance/documents',tab:'documents'},
 document_adapter:{label:'Integración externa pendiente',path:'/finance/documents',tab:'queue'},
 evidence_review:{label:'Revisar evidencia',path:'/evidence'},
 ocr_review:{label:'Revisar extracción OCR',path:'/evidence/ocr'}
}
export const priorityLabels:Record<string,string>={blocking:'Requiere resolver dependencia',review:'Requiere revisión',external:'Integración externa pendiente'}
export function taskHref(kind:string,org:string){const task=tasks[kind];return task?task.path+'?'+new URLSearchParams({org,...(task.tab?{tab:task.tab}:{})}):'/integration?org='+encodeURIComponent(org)}
export type Task={task_kind:string;source_id:string;business_date:string|null;priority:string;label:string|null}
export type Trace={dispatch:{id:string;status:string;reference:string|null;scheduled_date:string;vehicle_plate:string|null;departed_at:string|null;completed_at:string|null};items:{id:string;lot_id:string;lot_code:string;purchase_id:string|null;modality:string|null;root_lot_id:string;root_lot_code:string;opening_batch_id:string|null;lot_origin:'purchase'|'opening'|'derived';profitability_available:boolean;sale_id:string;product_name:string;presentation_name:string;unit:string;quantity:number;weight_kg:number;destination:string;sequence_no:number;accepted_qty:number|null;rejected_qty:number|null;missing_qty:number|null;returned_qty:number|null;loss_qty:number|null;unresolved_qty:number|null;provisional_contribution:number|null}[];receivables:Record<string,unknown>[];producer_settlements:Record<string,unknown>[];transport_contracts:Record<string,unknown>[];documents:Record<string,unknown>[];vouchers:Record<string,unknown>[];evidence_count:number|null;item_count:number;trace_item_count:number}

export const followupKinds:Record<string,{label:string;path:string}>={
 rndc_regularization:{label:'Regularización RNDC',path:'/operations/rndc-contingencies'},
 transport_cost:{label:'Revisión de costos de transporte',path:'/operations/transport-costs'},
 weighing_review:{label:'Conciliación de pesajes',path:'/operations/weighing'},
 fiscal_calculation:{label:'Cálculo fiscal',path:'/finance/documents/fiscal'},
 external_fiscal_review:{label:'Conciliación fiscal externa',path:'/finance/documents/external'},
 fiscal_contingency:{label:'Contingencia fiscal',path:'/finance/documents/external'},
 communication_followup:{label:'Seguimiento de comunicación',path:'/integration/communications'},
 sipsa_review:{label:'Adquisición SIPSA',path:'/operations/sipsa-acquisition'}
}
export const followupStates:Record<string,string>={overdue:'Plazo vencido',reported_late:'Reporte tardío',review_pending:'Revisión pendiente',awaiting_report:'Pendiente de reporte',outage_active:'Interrupción activa',source_changed:'Origen cambiado',contract_changed:'Contrato cambiado',pending:'Por revisar',missing_product_rule:'Falta regla de producto',missing_original_calculation:'Falta cálculo original',multi_line_adjustment_pending:'Ajuste multilínea pendiente',support_tax_review_pending:'Revisión fiscal de soporte',calculation_pending:'Cálculo pendiente',matched:'Importes coincidentes',calculation_changed:'Cálculo cambiado',evidence_changed:'Evidencia cambiada',amount_difference:'Diferencia monetaria',draft:'Borrador',awaiting_restoration:'Pendiente de restablecimiento',awaiting_external_validation:'Validación externa pendiente',transmitted_after_reference:'Transmisión fuera de plazo',ready:'Listo para envío',uncertain:'Resultado incierto',failed:'Fallido',rejected_batches:'Lotes rechazados'}
export type DispatchSummary={trace:Trace;compliance:Record<string,unknown>|null;costs:Record<string,unknown>[];cost_count:number;weighings:Record<string,unknown>[];weighing_count:number;fiscal:Record<string,unknown>[];fiscal_count:number;communications:Record<string,unknown>[];communication_count:number;evidence:Record<string,unknown>[];evidence_count_visible:number;attestation_count_visible:number}
