'use client'
import {useState,type ReactNode} from 'react'
import {FinanceForm} from '../finance/forms'
export type Account={id:string;name:string;account_kind:string;currency_code:string;active:boolean}
export type AccountBalance={account_id:string;balance:number}
export type Receivable={id:string;customer_id:string;sale_id:string;dispatch_item_id:string;quantity:number;unit_price:number;gross_amount:number;status:string;currency_code:string;business_date:string;due_date:string;created_by:string;review_note:string|null}
export type ReceivableBalance={receivable_id:string;customer_id:string;amount_due:number|null;paid:number}
export type Candidate={dispatch_item_id:string;customer_id:string;reference:string|null;quantity:number;product_name:string;presentation_name:string;gross_amount:number;currency_code:string}
export type Purchase={id:string;supplier_id:string;reference:string|null;business_date:string;modality:string}
export type Advance={advance_id:string;purchase_id:string;supplier_id:string;amount:number;applied:number;refunded:number;available:number}
export type Payable={settlement_id:string;purchase_id:string;supplier_id:string;amount_due:number|null;currency_code:string}
export type Journal={movement_id:string;account_id:string;account_name:string;account_kind:string;event_id:string;kind:string;business_date:string;external_reference:string;currency_code:string;direction:'in'|'out';amount:number;reconciled:boolean}
export type Statement={statement_id:string;account_id:string;external_id:string;business_date:string;signed_amount:number;description:string;reconciled:boolean}
export type Unposted={source_id:string;source_kind:'producer'|'transport';amount:number;direction:string;method:string;external_reference:string;business_date:string;beneficiary_id:string;currency_code:string}
const val=(f:FormData,k:string)=>String(f.get(k)??'').trim()
const num=(v:number)=>new Intl.NumberFormat('es-CO',{maximumFractionDigits:2}).format(v)
type Option={value:string;label:string}
function Select({name,label,options,required=true}:{name:string;label:string;options:Option[];required?:boolean}){
 return <label>{label}<select name={name} defaultValue="" required={required}><option value="">Seleccionar</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
}
function Amount({name='amount',label='Valor',max}:{name?:string;label?:string;max?:number}){
 return <label>{label}<input name={name} type="number" required min="0.01" step="0.01" max={max??999999999999}/></label>
}
function EventFields({today,notesRequired=false}:{today:string;notesRequired?:boolean}){
 return <><label>Fecha real<input name="date" type="date" defaultValue={today} max={today} required/></label><label>Referencia única del soporte<input name="reference" minLength={3} maxLength={150} required/></label><label>Observaciones<input name="notes" required={notesRequired} minLength={notesRequired?3:undefined} maxLength={500}/></label></>
}
const event=(f:FormData)=>({account_id:val(f,'account'),amount:val(f,'amount'),business_date:val(f,'date'),external_reference:val(f,'reference'),notes:val(f,'notes')||null})
const accountOptions=(a:Account[])=>a.filter(x=>x.active).map(x=>({value:x.id,label:x.name+' · '+x.currency_code}))
const confirm=<label className="confirm"><input type="checkbox" required/>Confirmo que los datos corresponden a un movimiento real o soporte verificado.</label>
export function AccountCreate({org,branches}:{org:string;branches:Option[]}){
 return <FinanceForm org={org} action="cash.create" label="Crear cuenta de tesorería" build={f=>({name:val(f,'name'),account_kind:val(f,'kind'),branch_id:val(f,'branch')||null})}><div className="op-grid"><label>Nombre<input name="name" minLength={2} maxLength={120} required/></label><label>Tipo<select name="kind"><option value="cash">Caja</option><option value="bank">Banco</option></select></label><Select name="branch" label="Sucursal (opcional)" options={branches} required={false}/></div></FinanceForm>
}
export function OpeningForm({org,accounts,today}:{org:string;accounts:Account[];today:string}){
 return <FinanceForm org={org} action="cash.opening" label="Registrar saldo inicial" disabled={!accounts.length} build={event}><div className="op-grid"><Select name="account" label="Cuenta sin movimientos" options={accountOptions(accounts)}/><Amount/><EventFields today={today} notesRequired/></div>{confirm}</FinanceForm>
}
export function TransferForm({org,accounts,today}:{org:string;accounts:Account[];today:string}){
 return <FinanceForm org={org} action="cash.transfer" label="Registrar traslado entre cuentas" disabled={accounts.filter(x=>x.active).length<2} build={f=>({...event(f),target_account_id:val(f,'target')})}><div className="op-grid"><Select name="account" label="Origen" options={accountOptions(accounts)}/><Select name="target" label="Destino" options={accountOptions(accounts)}/><Amount/><EventFields today={today}/></div>{confirm}</FinanceForm>
}
export function ReceivableCreate({org,candidates,names,today}:{org:string;candidates:Candidate[];names:Record<string,string>;today:string}){
 return <FinanceForm org={org} action="receivable.create" label="Generar cuenta por cobrar" disabled={!candidates.length} build={f=>({dispatch_item_id:val(f,'source'),business_date:val(f,'date'),due_date:val(f,'due')})}><div className="op-grid"><Select name="source" label="Entrega aceptada y valorada" options={candidates.map(c=>({value:c.dispatch_item_id,label:(names[c.customer_id]??c.customer_id.slice(0,8))+' · '+c.product_name+' · '+c.quantity+' '+c.presentation_name+' · '+num(c.gross_amount)+' '+c.currency_code}))}/><label>Fecha de reconocimiento<input name="date" type="date" defaultValue={today} max={today} required/></label><label>Vencimiento<input name="due" type="date" defaultValue={today} required/></label></div><p className="muted">Cartera interna, no equivale a una factura electrónica.</p></FinanceForm>
}
export function CollectionForm({org,accounts,receivables,names,today}:{org:string;accounts:Account[];receivables:(Receivable&{due:number})[];names:Record<string,string>;today:string}){
 const [customer,setCustomer]=useState(''),[rows,setRows]=useState<string[]>([''])
 const eligible=receivables.filter(r=>r.customer_id===customer&&r.due>0)
 const customers=Array.from(new Set(receivables.filter(r=>r.due>0).map(r=>r.customer_id)))
 return <FinanceForm org={org} action="customer.receive" label="Registrar cobro y aplicar a cartera" disabled={!accounts.length||!customer||rows.some(r=>!eligible.some(e=>e.id===r))} build={f=>({...event(f),customer_id:customer,allocations:rows.map((id,i)=>({receivable_id:id,amount:val(f,'allocation'+i)}))})}><div className="op-grid"><label>Cliente<select required value={customer} onChange={e=>{setCustomer(e.target.value);setRows([''])}}><option value="">Seleccionar</option>{customers.map(id=><option key={id} value={id}>{names[id]??id.slice(0,8)}</option>)}</select></label><Select name="account" label="Cuenta receptora" options={accountOptions(accounts)}/><Amount label="Total recibido"/><EventFields today={today}/></div>{rows.map((id,i)=><div key={i} className="op-line"><label>Obligación<select value={id} required onChange={e=>setRows(prev=>prev.map((x,j)=>j===i?e.target.value:x))}><option value="">Seleccionar</option>{eligible.filter(r=>r.id===id||!rows.includes(r.id)).map(r=><option key={r.id} value={r.id}>{r.id.slice(0,8)} · vence {r.due_date} · saldo {num(r.due)}</option>)}</select></label><Amount name={'allocation'+i} label="Valor aplicado" max={eligible.find(r=>r.id===id)?.due}/></div>)}<div className="op-buttons"><button type="button" className="secondary" disabled={rows.length>=Math.min(100,eligible.length)} onClick={()=>setRows(x=>[...x,''])}>Agregar aplicación</button><button type="button" className="secondary" disabled={rows.length<=1} onClick={()=>setRows(x=>x.slice(0,-1))}>Quitar última</button></div>{confirm}</FinanceForm>
}
export function AdvanceCreate({org,accounts,purchases,names,today}:{org:string;accounts:Account[];purchases:Purchase[];names:Record<string,string>;today:string}){
 return <FinanceForm org={org} action="advance.create" label="Registrar anticipo a productor" disabled={!accounts.length||!purchases.length} build={f=>({...event(f),purchase_id:val(f,'purchase')})}><div className="op-grid"><Select name="purchase" label="Negociación de origen" options={purchases.map(p=>({value:p.id,label:(names[p.supplier_id]??p.supplier_id.slice(0,8))+' · '+(p.reference??p.id.slice(0,8))+' · '+p.business_date}))}/><Select name="account" label="Cuenta de salida" options={accountOptions(accounts)}/><Amount/><EventFields today={today} notesRequired/></div>{confirm}</FinanceForm>
}
export function AdvanceApply({org,advance,payables}:{org:string;advance:Advance;payables:Payable[]}){
 const available=payables.filter(p=>p.purchase_id===advance.purchase_id&&p.supplier_id===advance.supplier_id&&Number(p.amount_due??0)>0)
 return <FinanceForm org={org} action="advance.apply" label="Aplicar anticipo a liquidación" disabled={!available.length||advance.available<=0} build={f=>({advance_id:advance.advance_id,settlement_id:val(f,'settlement'),amount:val(f,'amount')})}><div className="op-grid"><Select name="settlement" label="Liquidación aprobada" options={available.map(p=>({value:p.settlement_id,label:p.settlement_id.slice(0,8)+' · saldo '+num(Number(p.amount_due))+' '+p.currency_code}))}/><Amount max={advance.available}/></div><p className="muted">Aplicar un anticipo reduce la deuda sin volver a descontar dinero de caja o banco.</p></FinanceForm>
}
export function AdvanceRefund({org,advance,accounts,today}:{org:string;advance:Advance;accounts:Account[];today:string}){
 return <FinanceForm org={org} action="advance.refund" label="Registrar devolución de anticipo" disabled={!accounts.length||advance.available<=0} build={f=>({...event(f),advance_id:advance.advance_id})}><div className="op-grid"><Select name="account" label="Cuenta receptora" options={accountOptions(accounts)}/><Amount max={advance.available}/><EventFields today={today}/></div>{confirm}</FinanceForm>
}
export function PostSource({org,source,accounts}:{org:string;source:Unposted;accounts:Account[]}){
 const eligible=accounts.filter(a=>a.currency_code===source.currency_code&&(source.method==='cash'?a.account_kind==='cash':source.method==='transfer'?a.account_kind==='bank':true))
 return <FinanceForm org={org} action={source.source_kind==='producer'?'cash.link_producer':'cash.link_transport'} label="Vincular movimiento a tesorería" disabled={!eligible.length} build={f=>({account_id:val(f,'account'),[source.source_kind==='producer'?'payment_id':'transport_cash_id']:source.source_id})}><Select name="account" label="Cuenta del movimiento original" options={accountOptions(eligible)}/>{confirm}</FinanceForm>
}
export function StatementAdd({org,accounts,today}:{org:string;accounts:Account[];today:string}){
 const bank=accounts.filter(a=>a.account_kind==='bank')
 return <FinanceForm org={org} action="bank.add" label="Registrar línea de extracto" disabled={!bank.length} build={f=>({account_id:val(f,'account'),external_id:val(f,'external'),business_date:val(f,'date'),amount:val(f,'amount'),direction:val(f,'direction'),description:val(f,'description')})}><div className="op-grid"><Select name="account" label="Banco" options={accountOptions(bank)}/><label>Identificador bancario<input name="external" required maxLength={150}/></label><label>Fecha<input name="date" type="date" defaultValue={today} max={today} required/></label><label>Sentido<select name="direction"><option value="in">Entrada</option><option value="out">Salida</option></select></label><Amount/><label>Descripción del extracto<input name="description" required maxLength={500}/></label></div></FinanceForm>
}
export function MatchStatement({org,statement,journal}:{org:string;statement:Statement;journal:Journal[]}){
 const matches=journal.filter(m=>m.account_id===statement.account_id&&!m.reconciled&&m.kind!=='opening'&&(m.direction==='in'?Number(m.amount):-Number(m.amount))===Number(statement.signed_amount)&&Math.abs(Date.parse(m.business_date)-Date.parse(statement.business_date))<=7*86400000)
 return <FinanceForm org={org} action="bank.match" label="Conciliar movimiento" disabled={!matches.length} build={f=>({statement_id:statement.statement_id,movement_id:val(f,'movement')})}><Select name="movement" label="Movimiento coincidente" options={matches.map(m=>({value:m.movement_id,label:m.business_date+' · '+m.external_reference+' · '+num(m.amount)}))}/>{!matches.length&&<p className="muted">No hay coincidencias exactas pendientes en los movimientos cargados.</p>}{confirm}</FinanceForm>
}
