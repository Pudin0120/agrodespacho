export type Contract={id:string;dispatch_id:string;stop_id:string|null;beneficiary_id:string;kind:string;currency_code:string;rate_unit:string;quantity_basis:string;unit_rate:number;estimated_quantity:number;estimated_amount:number;status:string;created_by:string;calculated_by:string|null;final_quantity:number|null;final_amount:number|null;base_amount:number|null;adjustment_total:number|null}
export type Balance={contract_id:string;advances:number;payments:number;refunds:number;net_paid:number;amount_due:number|null;amount_recoverable:number|null}
export type Trip={id:string;driver_id:string;vehicle_id:string;driver_name_snapshot:string;vehicle_plate_snapshot:string;status:string;scheduled_date:string;reference:string|null}
export type Stop={id:string;dispatch_id:string;sequence_no:number;destination:string;unloading_rate:number|null;unloading_unit:string|null}
export type Beneficiary={id:string;display_name:string;roles:string[]}
export type VehicleOwner={id:string;owner_party_id:string|null}
export type CashEntry={id:string;contract_id:string;kind:string;amount:number;method:string;external_reference:string;business_date:string}
export type Adjustment={id:string;contract_id:string;concept:string;amount:number;reason:string}
