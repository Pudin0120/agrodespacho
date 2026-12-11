import {moneyToMinor as money,minorToMoney as fmt} from './foundation.mjs'
import {analyzeOperatingMaturities} from './operating-maturities.mjs'
import {analyzeSourceEconomics} from './source-economics.mjs'
const check=(ok,code)=>{if(!ok)throw Error(code)}
const cashKeys=['sales_collections','purchase_payments','expense_payments','opening_collections','opening_payments','manual_operating','manual_investing','manual_financing']
const inventoryKeys=['generated_purchases','generated_cost_of_sale','manual_net']
const zero=keys=>Object.fromEntries(keys.map(k=>[k,0n]))
const encode=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,fmt(v)]))
const sum=(o,keys)=>keys.reduce((n,k)=>n+o[k],0n)
const lineEffect=(v,bucket)=>v.lines.filter(l=>l.bucket===bucket).reduce((n,l)=>n+money(l.debit)-money(l.credit),0n)
const add=(a,b,keys)=>{for(const k of keys)a[k]+=b[k]}
const directKeys=['agricultural_goods_cost','direct_logistics_cost','inventory_loss_cost','other_direct_cost']
function monthState(){return {cash:zero(cashKeys),inventory:zero(inventoryKeys),manual_direct:zero(directKeys),generated_direct:zero(directKeys),tail:{collections:0n,payments:0n}}}
function sourceCash(c){return c.sales_collections-c.purchase_payments-c.expense_payments+c.opening_collections-c.opening_payments}
function detail(state,openingCash,closingCash,openingInventory,closingInventory,ec){
 const generated=sourceCash(state.cash),manual=state.cash.manual_operating+state.cash.manual_investing+state.cash.manual_financing
 check(openingCash+generated+manual===closingCash,'AGRO_CASH_BRIDGE_MISMATCH')
 check(openingInventory+state.inventory.generated_purchases-state.inventory.generated_cost_of_sale+state.inventory.manual_net===closingInventory,'AGRO_INVENTORY_BRIDGE_MISMATCH')
 check(sum(state.generated_direct,directKeys)===money(ec.source.direct_costs)&&sum(state.manual_direct,directKeys)===money(ec.manual.direct_costs),'AGRO_DIRECT_COST_BRIDGE_MISMATCH')
 const direct=money(ec.projected.direct_contribution),operating=money(ec.projected.operating_profit)
 return {cash:{opening:fmt(openingCash),closing:fmt(closingCash),...encode(state.cash),generated_net:fmt(generated),manual_net:fmt(manual),net_movement:fmt(generated+manual)},inventory:{opening:fmt(openingInventory),closing:fmt(closingInventory),...encode(state.inventory)},direct_costs:directKeys.map(bucket=>({bucket,generated:fmt(state.generated_direct[bucket]),manual:fmt(state.manual_direct[bucket]),total:fmt(state.generated_direct[bucket]+state.manual_direct[bucket])})),contribution:{generated:ec.source.direct_contribution,manual:ec.manual.direct_contribution,total:fmt(direct),operating_profit:fmt(operating)},after_horizon:encode(state.tail)}
}
export function analyzeAgriculturalPlanBridge(replay){
 const maturity=analyzeOperatingMaturities(replay),economics=analyzeSourceEconomics(replay)
 const p=replay.projection,r=replay.revision,v=replay.operating_source,plan=r.operating_source.plan
 const categories=new Map()
 for(const group of ['sales','purchases','expenses','opening_settlements'])for(const row of plan[group]){
  check(!categories.has(row.id),'AGRO_DUPLICATE_DRIVER');categories.set(row.id,group)
 }
 const generated=new Map(v.trace.map(t=>[t.event_id.toLowerCase(),t])),manual=new Set(v.manual_event_ids.map(id=>id.toLowerCase()))
 const scheduled=new Map(maturity.schedule.filter(m=>m.timing==='in_horizon').map(m=>[m.event_id.toLowerCase(),m]))
 const months=new Map(p.months.map(m=>[m.month_start,monthState()])),total=monthState(),seen=new Set()
 for(const voucher of p.vouchers){
  const id=voucher.id.toLowerCase(),s=months.get(voucher.business_date.slice(0,7)+'-01')
  check(s&&!seen.has(id)&&generated.has(id)!==manual.has(id),'AGRO_VOUCHER_SCOPE_MISMATCH')
  seen.add(id)
  const cash=money(voucher.cash_effect),inventory=lineEffect(voucher,'inventory'),flow=voucher.cash_flow
  check(cash===money(flow.operating)+money(flow.investing)+money(flow.financing),'AGRO_VOUCHER_CASH_MISMATCH')
  if(manual.has(id)){
   s.cash.manual_operating+=money(flow.operating);s.cash.manual_investing+=money(flow.investing);s.cash.manual_financing+=money(flow.financing)
   s.inventory.manual_net+=inventory
   for(const k of directKeys)s.manual_direct[k]+=lineEffect(voucher,k)
   continue
  }
  const t=generated.get(id),kind=categories.get(t.source_id),m=scheduled.get(id)
  check(kind,'AGRO_DRIVER_SCOPE_MISMATCH')
  for(const k of directKeys)s.generated_direct[k]+=lineEffect(voucher,k)
  if(t.stage==='purchase'){check(kind==='purchases'&&inventory>0n,'AGRO_PURCHASE_MISMATCH');s.inventory.generated_purchases+=inventory}
  else if(t.stage==='cost_of_sale'){check(kind==='sales'&&inventory<0n&&-inventory===money(t.amount),'AGRO_GOODS_COST_MISMATCH');s.inventory.generated_cost_of_sale-=inventory}
  else check(inventory===0n,'AGRO_UNEXPECTED_INVENTORY_MOVEMENT')
  if(m){
   const a=money(m.amount),incoming=m.direction==='collection'
   check(m.source_id===t.source_id&&cash===(incoming?a:-a)&&money(flow.operating)===cash&&money(flow.investing)===0n&&money(flow.financing)===0n,'AGRO_MATURITY_CASH_MISMATCH')
   if(kind==='sales'&&incoming)s.cash.sales_collections+=a
   else if(kind==='purchases'&&!incoming)s.cash.purchase_payments+=a
   else if(kind==='expenses'&&!incoming)s.cash.expense_payments+=a
   else if(kind==='opening_settlements')s.cash[incoming?'opening_collections':'opening_payments']+=a
   else throw Error('AGRO_MATURITY_CATEGORY_MISMATCH')
   scheduled.delete(id)
  }else check(cash===0n,'AGRO_UNEXPECTED_GENERATED_CASH')
 }
 check(seen.size===generated.size+manual.size&&!scheduled.size,'AGRO_VOUCHER_COVERAGE_MISMATCH')
 // Tail is grouped by originating driver month, not due month. This links
 // each purchase/sale assumption to the cash not received/paid in the horizon.
 const origins=new Map([...plan.sales,...plan.purchases,...plan.expenses,...plan.opening_settlements].map(row=>[row.id,row.date.slice(0,7)+'-01']))
 const unassignedTail={collections:0n,payments:0n}
 for(const m of maturity.schedule.filter(m=>m.timing==='after_horizon')){
  const k=m.direction==='collection'?'collections':'payments',s=months.get(origins.get(m.source_id)),a=money(m.amount)
  if(s)s.tail[k]+=a;else{check(m.origin==='opening','AGRO_TAIL_ORIGIN_MISMATCH');unassignedTail[k]+=a}
 }
 const rows=p.months.map((m,i)=>{
  const s=months.get(m.month_start),ec=economics.months[i]
  check(ec?.month_start===m.month_start,'AGRO_MONTH_SCOPE_MISMATCH')
  check(sourceCash(s.cash)+s.cash.manual_operating===money(m.cash_flow.operating)&&s.cash.manual_investing===money(m.cash_flow.investing)&&s.cash.manual_financing===money(m.cash_flow.financing),'AGRO_MONTH_CASH_FLOW_MISMATCH')
  add(total.cash,s.cash,cashKeys);add(total.inventory,s.inventory,inventoryKeys);add(total.manual_direct,s.manual_direct,directKeys);add(total.generated_direct,s.generated_direct,directKeys);add(total.tail,s.tail,['collections','payments'])
  return {month_start:m.month_start,...detail(s,money(m.cash_flow.opening_cash),money(m.cash_flow.closing_cash),money(m.opening_balance_sheet.buckets.inventory),money(m.balance_sheet.buckets.inventory),ec)}
 })
 add(total.tail,unassignedTail,['collections','payments'])
 check(total.cash.sales_collections===money(economics.sales_summary.collections_in_horizon)&&total.tail.collections===money(maturity.concentration.after_horizon.collection.total)&&total.tail.payments===money(maturity.concentration.after_horizon.payment.total),'AGRO_HORIZON_COVERAGE_MISMATCH')
 const summary=detail(total,money(p.summary.cash_flow.opening_cash),money(p.summary.cash_flow.closing_cash),money(p.summary.opening_balance_sheet.buckets.inventory),money(p.summary.closing_balance_sheet.buckets.inventory),economics.summary)
 check(sourceCash(total.cash)+total.cash.manual_operating===money(p.summary.cash_flow.operating)&&total.cash.manual_investing===money(p.summary.cash_flow.investing)&&total.cash.manual_financing===money(p.summary.cash_flow.financing),'AGRO_HORIZON_CASH_FLOW_MISMATCH')
 const accruals=new Map(v.accruals.map(a=>[a.source_id,a])),maturities=new Map()
 for(const item of maturity.schedule){if(!maturities.has(item.source_id))maturities.set(item.source_id,[]);maturities.get(item.source_id).push(item)}
 const drivers=plan.purchases.map(row=>{
  const a=accruals.get(row.id),schedule=maturities.get(row.id)??[]
  check(a&&a.bucket===row.payable_bucket&&a.cost_of_sale===null&&schedule.every(m=>m.direction==='payment'&&m.origin==='new'),'AGRO_PURCHASE_DRIVER_MISMATCH')
  const paid=schedule.filter(m=>m.timing==='in_horizon').reduce((n,m)=>n+money(m.amount),0n),tail=schedule.filter(m=>m.timing==='after_horizon').reduce((n,m)=>n+money(m.amount),0n)
  check(paid+tail===money(a.gross_amount)&&money(a.net_amount)+money(a.tax)===money(a.gross_amount),'AGRO_PURCHASE_DRIVER_PAYMENT_MISMATCH')
  return {source_id:row.id,label:row.label,date:row.date,quantity:row.quantity,unit_cost:row.unit_cost,payable_bucket:row.payable_bucket,net:a.net_amount,recoverable_tax:a.tax,gross:a.gross_amount,paid:fmt(paid),after_horizon:fmt(tail)}
 }).sort((a,b)=>a.date.localeCompare(b.date)||a.source_id.localeCompare(b.source_id))
 check(drivers.reduce((n,d)=>n+money(d.net),0n)===total.inventory.generated_purchases&&drivers.reduce((n,d)=>n+money(d.paid),0n)===total.cash.purchase_payments,'AGRO_PURCHASE_DRIVER_TOTAL_MISMATCH')
 return {schema_version:1,source:'verified_agricultural_plan_cash_inventory_bridge',organization_id:r.organization_id,scenario_id:r.scenario_id,revision_id:r.revision_id,input_sha256:r.input_sha256,currency_code:p.currency_code,start_month:p.start_month,end_month_exclusive:p.end_month_exclusive,summary,months:rows,purchases:drivers,opening_settlements_outside_origin_months:encode(unassignedTail),policies:{scope:'saved_revision_with_verified_operating_source; all_manual_vouchers_separate',cash:'actual_projected_voucher_cash_not_accrued_revenue; generated_cash_by_driver_kind; opening_settlements_separate',inventory:'aggregate_monetary_inventory_not_physical_quantities_or_fifo; manual_net_includes_explicit_loss_and_other_adjustments',direct_costs:'signed_account_effects; manual_logistics_not_automatically_attributed_to_sales_or_products',tail:'grouped_by_driver_origin_month; opening_settlement_rows_dated_after_horizon_have_separate_tail; no_new_future_cash_forecast',official_ledger_writes:0}}
}
