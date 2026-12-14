import {moneyToMinor,minorToMoney,reconcileClosedBaseline,taxonomy} from './foundation.mjs'
import {nextMonth,FinancialReadError} from './closed-ledger.mjs'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const assetCurrent=['cash','trade_receivables','producer_advances','inventory','tax_receivables','other_current_assets']
const assetNoncurrent=['property_plant_equipment','intangible_assets','other_noncurrent_assets']
const liabilityCurrent=['trade_payables','producer_payables','transport_payables','tax_payables','short_term_debt','other_current_liabilities']
const liabilityNoncurrent=['long_term_debt','other_noncurrent_liabilities']
const equityKeys=['contributed_capital','retained_earnings','other_equity']
const operatingIncome=['agricultural_sales','commission_revenue','other_operating_revenue']
const directCosts=['agricultural_goods_cost','direct_logistics_cost','inventory_loss_cost','other_direct_cost']
const operatingExpenses=['personnel_expense','administrative_expense','commercial_expense','depreciation_amortization','other_expense']
const keys=Object.keys(taxonomy)
function check(ok,code){if(!ok)throw new FinancialReadError(code)}
const sum=(values,names)=>names.reduce((total,k)=>total+values[k],0n)
const amounts=values=>Object.fromEntries(Object.entries(values).map(([k,v])=>[k,minorToMoney(v)]))

export function buildApprovedStatements(envelope,org,period,version=null){
 check(uuid.test(org)&&uuid.test(period)&&(version===null||uuid.test(version)),'INVALID_SCOPE')
 check(envelope?.schema_version===1&&envelope.classification?.status==='approved','APPROVED_CLASSIFICATION_REQUIRED')
 const c=envelope.classification,s=envelope.snapshot,rows=envelope.accounts,mappings=envelope.mappings
 check(uuid.test(c.id)&&c.organization_id===org&&c.period_id===period&&(version===null||c.id===version)&&Number.isSafeInteger(c.revision)&&c.revision>0,'APPROVED_VERSION_SCOPE_MISMATCH')
 check(uuid.test(c.created_by)&&uuid.test(c.reviewed_by)&&c.created_by!==c.reviewed_by&&typeof c.reviewed_at==='string'&&Number.isFinite(Date.parse(c.reviewed_at)),'INVALID_REVIEW')
 check(s?.organization_id===org&&s.period_id===period&&typeof s.voucher_count==='string'&&/^\d{1,20}$/.test(s.voucher_count),'INVALID_SNAPSHOT_SCOPE')
 check(Date.parse(c.reviewed_at)>=Date.parse(s.closed_at),'REVIEW_PRECEDES_CLOSE')
 check(Array.isArray(rows)&&Array.isArray(mappings)&&rows.length<=2000&&mappings.length===rows.length,'INCOMPLETE_FROZEN_ACCOUNTS')
 const accountIds=new Set(rows.map(r=>r?.account_id))
 check(accountIds.size===rows.length&&rows.every(r=>uuid.test(r?.account_id))&&mappings.every(m=>accountIds.has(m?.account_id)),'FROZEN_ACCOUNT_MISMATCH')
 const rec=reconcileClosedBaseline(s,rows,mappings)
 check(rec.status==='reconciled','APPROVED_BASELINE_NOT_RECONCILED')
 check(Date.parse(s.closed_at)>=Date.parse(s.month_start+'T00:00:00Z'),'INVALID_CLOSE_DATE')
 check(BigInt(s.voucher_count)>0n||moneyToMinor(s.debit_total)===0n,'MISSING_CLOSED_VOUCHERS')
 const byAccount=new Map(mappings.map(m=>[m.account_id,m.bucket]))
 const closing=Object.fromEntries(keys.map(k=>[k,0n])),monthly=Object.fromEntries(keys.map(k=>[k,0n]))
 for(const r of rows){
  const k=byAccount.get(r.account_id)
  check(Object.hasOwn(taxonomy,k)&&taxonomy[k]===r.account_class,'FROZEN_ACCOUNT_MISMATCH')
  const sign=['asset','cost','expense'].includes(r.account_class)?1n:-1n
  const d=moneyToMinor(r.cumulative_debit),cr=moneyToMinor(r.cumulative_credit)
  check(d>0n||cr>0n,'EMPTY_FROZEN_ACCOUNT')
  closing[k]+=sign*(d-cr)
  monthly[k]+=sign*(moneyToMinor(r.month_debit)-moneyToMinor(r.month_credit))
 }
 const currentAssets=sum(closing,assetCurrent),noncurrentAssets=sum(closing,assetNoncurrent),totalAssets=currentAssets+noncurrentAssets
 const currentLiabilities=sum(closing,liabilityCurrent),noncurrentLiabilities=sum(closing,liabilityNoncurrent),totalLiabilities=currentLiabilities+noncurrentLiabilities
 const bookEquity=sum(closing,equityKeys),cumulativeResult=moneyToMinor(s.cumulative_result),totalEquity=bookEquity+cumulativeResult
 const totalIncome=sum(monthly,keys.filter(k=>taxonomy[k]==='income')),totalCosts=sum(monthly,directCosts),totalExpenses=sum(monthly,keys.filter(k=>taxonomy[k]==='expense'))
 const revenue=sum(monthly,operatingIncome),contribution=revenue-totalCosts,opExpenses=sum(monthly,operatingExpenses)
 const operatingProfit=contribution-opExpenses,financeNet=monthly.finance_income-monthly.finance_expense
 const beforeTax=operatingProfit+financeNet+monthly.other_income,netProfit=beforeTax-monthly.income_tax_expense
 check(totalAssets===totalLiabilities+totalEquity&&netProfit===totalIncome-totalCosts-totalExpenses,'STATEMENT_EQUATION_MISMATCH')
 check(totalIncome===moneyToMinor(s.monthly_income)&&totalCosts===moneyToMinor(s.monthly_cost)&&totalExpenses===moneyToMinor(s.monthly_expense),'MONTHLY_STATEMENT_MISMATCH')
 const blockers=[]
 if(moneyToMinor(s.purchase_clearing_balance)!==0n)blockers.push('purchase_clearing_unresolved')
 if(moneyToMinor(s.consignment_clearing_balance)!==0n)blockers.push('consignment_clearing_unresolved')
 if(rows.length===0)blockers.push('no_closed_account_activity')
 if(closing.cash<0n)blockers.push('negative_cash_requires_reclassification')
 const warnings=[]
 for(const k of [...assetCurrent,...assetNoncurrent,...liabilityCurrent,...liabilityNoncurrent]){
  if(k!=='cash'&&closing[k]<0n)warnings.push({code:'negative_classified_balance',bucket:k,amount:minorToMoney(closing[k])})
 }
 // This transfer is a simulation-only opening bridge; it never posts a ledger entry.
 const opening=Object.fromEntries(keys.filter(k=>['asset','liability','equity'].includes(taxonomy[k])).map(k=>[k,closing[k]]))
 opening.retained_earnings+=cumulativeResult
 check(sum(opening,[...assetCurrent,...assetNoncurrent])===sum(opening,[...liabilityCurrent,...liabilityNoncurrent,...equityKeys]),'OPENING_EQUATION_MISMATCH')
 return {
  schema_version:1,source:'approved_closed_ledger',classification:{...c},organization_id:org,period_id:period,month_start:s.month_start,currency_code:s.currency_code,
  balance_sheet:{...amounts({current_assets:currentAssets,noncurrent_assets:noncurrentAssets,total_assets:totalAssets,current_liabilities:currentLiabilities,noncurrent_liabilities:noncurrentLiabilities,total_liabilities:totalLiabilities,book_equity:bookEquity,cumulative_result:cumulativeResult,total_equity:totalEquity,working_capital:currentAssets-currentLiabilities,equation_difference:totalAssets-totalLiabilities-totalEquity}),buckets:amounts(Object.fromEntries(keys.filter(k=>['asset','liability','equity'].includes(taxonomy[k])).map(k=>[k,closing[k]])))},
  income_statement:{...amounts({operating_revenue:revenue,direct_costs:totalCosts,direct_contribution:contribution,operating_expenses:opExpenses,operating_profit:operatingProfit,operating_profit_before_depreciation_amortization:operatingProfit+monthly.depreciation_amortization,finance_net:financeNet,other_income:monthly.other_income,profit_before_income_tax:beforeTax,income_tax:monthly.income_tax_expense,net_profit:netProfit,total_income:totalIncome,total_costs:totalCosts,total_expenses:totalExpenses}),buckets:amounts(Object.fromEntries(keys.filter(k=>['income','cost','expense'].includes(taxonomy[k])).map(k=>[k,monthly[k]])))},
  control:{reconciliation:'reconciled',voucher_count:s.voucher_count,account_count:rows.length,clearing:{purchase:rec.clearing.purchase,consignment:rec.clearing.consignment},warnings},
  projection:{ready:blockers.length===0,blockers,opening_month:nextMonth(s.month_start),classification_version_id:c.id,opening_balances:blockers.length===0?amounts(opening):null,retained_earnings_bridge:{official_retained_earnings:minorToMoney(closing.retained_earnings),official_cumulative_result:minorToMoney(cumulativeResult),simulated_opening_retained_earnings:minorToMoney(opening.retained_earnings)}}
 }
}
export async function loadApprovedStatements(client,org,period,version=null){
 check(uuid.test(org)&&uuid.test(period)&&(version===null||uuid.test(version)),'INVALID_SCOPE')
 const response=await client.rpc('fi_read_approved_baseline',{org,period,version})
 if(response?.error){
  if(response.error.code==='42501')throw new FinancialReadError('FORBIDDEN')
  throw new FinancialReadError('APPROVED_BASELINE_UNAVAILABLE')
 }
 if(!response||!Object.hasOwn(response,'data'))throw new FinancialReadError('APPROVED_BASELINE_UNAVAILABLE')
 if(response.data===null)return null
 return buildApprovedStatements(response.data,org,period,version)
}
