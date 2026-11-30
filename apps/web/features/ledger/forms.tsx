'use client'
import {useState} from 'react'
import {FinanceForm} from '../finance/forms'
export type LedgerAccount={id:string;parent_id:string|null;code:string;name:string;account_class:string;normal_side:string;is_postable:boolean;active:boolean}
export type Center={id:string;code:string;name:string;active:boolean}
export type Option={value:string;label:string}
export const classes=[['asset','Activo'],['liability','Pasivo'],['equity','Patrimonio'],['income','Ingreso'],['expense','Gasto'],['cost','Costo']] as const
export const purposes=[['opening_equity','Contrapartida de apertura','equity'],['customer_ar','Cartera clientes','asset'],['direct_sales','Ingresos venta propia','income'],['consignment_clearing','Cuenta puente consignaciones','liability'],['purchase_clearing','Cuenta puente compras','asset'],['producer_ap','Obligaciones productores','liability'],['producer_advance','Anticipos productores','asset'],['transport_ap','Obligaciones transporte','liability'],['transport_advance','Anticipos transporte','asset'],['transport_expense','Gasto transporte','expense']] as const
const get=(f:FormData,k:string)=>String(f.get(k)??'').trim()
const opts=(a:LedgerAccount[])=>a.map(x=>({value:x.id,label:x.code+' · '+x.name}))
function Select({name,label,options,required=true}:{name:string;label:string;options:Option[];required?:boolean}){
 return <label>{label}<select name={name} defaultValue="" required={required}><option value="">Seleccionar</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
}
export function AccountForm({org,accounts}:{org:string;accounts:LedgerAccount[]}){
 const [cls,setClass]=useState<string>('asset')
 return <FinanceForm org={org} action="ledger.account" label="Crear cuenta contable" build={f=>({code:get(f,'code'),name:get(f,'name'),account_class:cls,normal_side:get(f,'side'),is_postable:get(f,'postable')==='yes',parent_id:get(f,'parent')||null})}>
 <div className="op-grid"><label>Código<input name="code" required maxLength={30}/></label><label>Nombre<input name="name" required minLength={2} maxLength={150}/></label><label>Clase<select value={cls} onChange={e=>setClass(e.target.value)}>{classes.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><label>Naturaleza<select name="side" key={cls} defaultValue={['asset','expense','cost'].includes(cls)?'debit':'credit'}><option value="debit">Débito</option><option value="credit">Crédito</option></select></label><label>Tipo<select name="postable"><option value="yes">Movimiento</option><option value="no">Agrupadora</option></select></label><Select key={cls} name="parent" label="Cuenta superior (opcional)" options={opts(accounts.filter(a=>!a.is_postable&&a.active&&a.account_class===cls))} required={false}/></div></FinanceForm>
}
export function CenterForm({org,branches}:{org:string;branches:Option[]}){
 return <FinanceForm org={org} action="ledger.center" label="Crear centro de costos" build={f=>({code:get(f,'code'),name:get(f,'name'),branch_id:get(f,'branch')||null})}><div className="op-grid"><label>Código<input name="code" required maxLength={30}/></label><label>Nombre<input name="name" required minLength={2} maxLength={150}/></label><Select name="branch" label="Sucursal (opcional)" required={false} options={branches}/></div></FinanceForm>
}
export function PeriodForm({org,today}:{org:string;today:string}){
 return <FinanceForm org={org} action="ledger.period" label="Abrir período mensual" build={f=>({month_start:get(f,'month')+'-01'})}><label>Mes<input type="month" name="month" required defaultValue={today.slice(0,7)}/></label></FinanceForm>
}
export function RuleForm({org,accounts,configured}:{org:string;accounts:LedgerAccount[];configured:string[]}){
 const [purpose,setPurpose]=useState('')
 const options=purposes.filter(([k])=>!configured.includes(k)),cls=options.find(([k])=>k===purpose)?.[2]
 return <FinanceForm org={org} action="ledger.rule" label="Guardar parametrización" disabled={!purpose} build={f=>({purpose,account_id:get(f,'account')})}><div className="op-grid"><label>Concepto contable<select required value={purpose} onChange={e=>setPurpose(e.target.value)}><option value="">Seleccionar</option>{options.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><Select key={purpose} name="account" label="Cuenta de movimiento" options={opts(accounts.filter(a=>a.active&&a.is_postable&&a.account_class===cls))}/></div><p className="muted">Las reglas son únicas y requieren cuentas sin movimientos previos.</p></FinanceForm>
}
export function CashMapForm({org,accounts,cashAccounts}:{org:string;accounts:LedgerAccount[];cashAccounts:Option[]}){
 return <FinanceForm org={org} action="ledger.cash_map" label="Vincular cuenta contable" disabled={!cashAccounts.length} build={f=>({cash_account_id:get(f,'cash'),account_id:get(f,'account')})}><div className="op-grid"><Select name="cash" label="Caja o banco de tesorería" options={cashAccounts}/><Select name="account" label="Cuenta contable de activo" options={opts(accounts.filter(a=>a.active&&a.is_postable&&a.account_class==='asset'&&a.normal_side==='debit'))}/></div></FinanceForm>
}
export function ManualVoucher({org,accounts,centers,parties,today}:{org:string;accounts:LedgerAccount[];centers:Center[];parties:Option[];today:string}){
 const [rows,setRows]=useState(2)
 return <FinanceForm org={org} action="ledger.manual" label="Crear comprobante borrador" disabled={!accounts.length} build={f=>({business_date:get(f,'date'),description:get(f,'description'),lines:Array.from({length:rows},(_,i)=>({account_id:get(f,'account'+i),debit:get(f,'debit'+i)||'0',credit:get(f,'credit'+i)||'0',party_id:get(f,'party'+i)||null,cost_center_id:get(f,'center'+i)||null,memo:get(f,'memo'+i)||null}))})}>
 <div className="op-grid"><label>Fecha contable<input name="date" type="date" required max={today} defaultValue={today}/></label><label>Concepto<input name="description" required minLength={3} maxLength={500}/></label></div>
 {Array.from({length:rows},(_,i)=><section className="op-stop" key={i}><h3>Movimiento {i+1}</h3><div className="op-grid"><Select name={'account'+i} label="Cuenta" options={opts(accounts)}/><label>Débito<input name={'debit'+i} type="number" min="0" max="999999999999999" step="0.01" defaultValue="0"/></label><label>Crédito<input name={'credit'+i} type="number" min="0" max="999999999999999" step="0.01" defaultValue="0"/></label><Select name={'party'+i} label="Tercero" required={false} options={parties}/><Select name={'center'+i} label="Centro de costos" required={false} options={centers.filter(c=>c.active).map(c=>({value:c.id,label:c.code+' · '+c.name}))}/><label>Detalle<input name={'memo'+i} maxLength={500}/></label></div></section>)}
 <div className="op-buttons"><button type="button" className="secondary" disabled={rows>=100} onClick={()=>setRows(n=>n+1)}>Agregar movimiento</button><button type="button" className="secondary" disabled={rows<=2} onClick={()=>setRows(n=>n-1)}>Quitar último</button></div><p className="muted">La base de datos verifica la igualdad exacta y bloquea cuentas de control.</p></FinanceForm>
}
export function SourceVoucher({org,sourceKind,sourceId}:{org:string;sourceKind:string;sourceId:string}){
 return <FinanceForm org={org} action="ledger.source" label="Generar comprobante" build={()=>({source_kind:sourceKind,source_id:sourceId})}><label className="confirm"><input type="checkbox" required/>Confirmo el origen y la parametrización contable.</label></FinanceForm>
}
export function ReverseVoucher({org,id,today}:{org:string;id:string;today:string}){
 return <FinanceForm org={org} action="ledger.reverse" label="Generar reversión" build={f=>({id,business_date:get(f,'date'),description:get(f,'reason')})}><div className="op-grid"><label>Fecha de reversión<input type="date" name="date" defaultValue={today} max={today} required/></label><label>Motivo<input name="reason" minLength={3} maxLength={500} required/></label></div><label className="confirm"><input type="checkbox" required/>Confirmo la reversión del asiento manual.</label></FinanceForm>
}
