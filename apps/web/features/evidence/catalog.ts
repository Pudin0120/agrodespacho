export const categories=[
 ['dispatch_photo','Fotografía de despacho','logistics'],
 ['delivery_proof','Comprobante de entrega','logistics'],
 ['driver_identity','Identificación del conductor','logistics'],
 ['driver_license','Licencia de conducción','logistics'],
 ['vehicle_registration','Matrícula del vehículo','logistics'],
 ['vehicle_insurance','Seguro del vehículo','logistics'],
 ['vehicle_inspection','Revisión técnico-mecánica','logistics'],
 ['invoice_original','Factura o documento original','accountant'],
 ['payment_proof','Comprobante de pago','accountant'],
 ['unloading_proof','Comprobante de descargue','accountant'],
 ['lot_receipt','Evidencia de recepción del lote','logistics']
] as const
export const categoryLabel=(value:string)=>categories.find(c=>c[0]===value)?.[1]??value
export const expiryRequired=(value:string)=>['driver_license','vehicle_insurance','vehicle_inspection'].includes(value)
