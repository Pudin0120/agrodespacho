import test from 'node:test'
import assert from 'node:assert/strict'
import {taxonomy} from '../features/financial-intelligence/foundation.mjs'
import {runProjectionLedger} from '../features/financial-intelligence/projection-ledger.mjs'
import {compileOperatingPlan} from '../features/financial-intelligence/operating-plan.mjs'
import {analyzeBreakEven,parseBreakEvenTarget} from '../features/financial-intelligence/break-even.mjs'
import {findPriceThreshold,parsePriceThresholdParams} from '../features/financial-intelligence/price-threshold.mjs'
import {evaluateStressGrid,parseStressGridParams} from '../features/financial-intelligence/stress-grid.mjs'
import {evaluateWeightedGrid,parseWeightedGridParams,validateJointWeights,summarizeWeightedGrid} from '../features/financial-intelligence/weighted-grid.mjs'
import {evaluateJointStress,parseJointStressParams,encodeJointStressState,validateJointStress} from '../features/financial-intelligence/joint-stress.mjs'
import {zeroStress,isStressDomainError,applyOperatingStress} from '../features/financial-intelligence/operating-sensitivity.mjs'
import {ProjectionError} from '../features/financial-intelligence/projection-ledger.mjs'
import {analyzeProbabilityAmbiguity,parseAmbiguityRadius} from '../features/financial-intelligence/probability-ambiguity.mjs'
import {evaluateMonteCarlo,generateMonteCarloVectors,empiricalMoneyDistribution,parseMonteCarloParams,validateMonteCarlo} from '../features/financial-intelligence/monte-carlo.mjs'
import {analyzeSamplingUncertainty,simultaneousSamplingMargin} from '../features/financial-intelligence/sampling-diagnostics.mjs'
import {evaluateMonteCarloFacility,selectSampleCreditLimit,parseMonteCarloFacilityParams,analyzeCreditCoverageBand} from '../features/financial-intelligence/monte-carlo-facility.mjs'
import {simulateLiquidityFacility} from '../features/financial-intelligence/liquidity-facility.mjs'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(1),period=id(2),version=id(3)
const balances=Object.fromEntries(Object.entries(taxonomy).filter(([,c])=>['asset','liability','equity'].includes(c)).map(([k])=>[k,'0.00']))
Object.assign(balances,{cash:'1000',inventory:'500',contributed_capital:'1500'})
const statement={schema_version:1,source:'approved_closed_ledger',organization_id:org,period_id:period,currency_code:'COP',month_start:'2026-11-01',classification:{id:version,organization_id:org,period_id:period,status:'approved'},control:{reconciliation:'reconciled'},projection:{ready:true,classification_version_id:version,opening_month:'2026-12-01',opening_balances:balances}}
const terms=[{lag_days:60,share_bps:10000}]
function fixture(patch={}){
 const plan={id:id(4),organization_id:org,classification_version_id:version,months:2,sales:[{id:id(5),label:'Venta papa',date:'2026-12-20',quantity:'2',unit_price:'100',unit_cost:'40',revenue_bucket:'agricultural_sales',output_tax_bps:0,collection_terms:terms}],purchases:[],expenses:[{id:id(6),label:'Gasto fijo',date:'2026-12-21',amount:'10',expense_bucket:'administrative_expense',payable_bucket:'trade_payables',recoverable_tax_bps:0,payment_terms:[{lag_days:0,share_bps:10000}]}],opening_settlements:[],...patch}
 const compiled=compileOperatingPlan(statement,plan),revision={status:'saved_inputs',organization_id:org,scenario_id:id(7),revision_id:id(8),revision:1,period_id:period,classification_version_id:version,input_sha256:'a'.repeat(64),months:plan.months,title:'Break even',events:compiled.scenario.events,operating_source:{compiler_version:1,plan}}
 const projection=runProjectionLedger(statement,{id:id(7),organization_id:org,classification_version_id:version,months:plan.months,events:revision.events})
 return {plan,replay:{schema_version:1,revision,projection}}
}
test('cost-volume profit uses exact rounded-up break-even sales, not cash receipts',()=>{
 const {replay}=fixture(),r=analyzeBreakEven(replay.projection,'20')
 assert.equal(r.months[0].break_even_revenue,'16.67')
 assert.equal(r.months[0].target_revenue,'50.00')
 assert.equal(r.months[0].safety_margin,'183.33')
 assert.equal(r.months[0].contribution_margin_percent,'60.00')
 assert.equal(r.months[1].status,'unavailable')
 assert.equal(r.summary.target_revenue,'83.34')
 assert.equal(r.summary.target_operating_profit,'40.00')
 assert.equal(r.summary.operating_profit,'110.00')
 assert.equal(replay.projection.summary.cash_flow.closing_cash,'990.00')
})
test('no positive contribution does not produce a misleading threshold',()=>{
 const {plan}=fixture(),{replay}=fixture({sales:[{...plan.sales[0],unit_cost:'100'}]})
 const r=analyzeBreakEven(replay.projection)
 assert.equal(r.summary.reason,'nonpositive_contribution_margin')
 assert.equal(r.summary.break_even_revenue,null)
 assert.throws(()=>parseBreakEvenTarget('-1'),e=>e.code==='INVALID_BREAK_EVEN_TARGET')
})
test('price floor finds smallest bps including row rounding and verifies actual replay',()=>{
 const {replay}=fixture(),r=findPriceThreshold(statement,replay,'0')
 assert.equal(r.status,'threshold_verified')
 assert.equal(r.threshold_bps,-5500)
 assert.equal(r.predecessor.bps,-5501)
 assert.equal(r.predecessor.operating_profit,'-0.02')
 assert.equal(r.candidate.operating_profit,'0.00')
 assert.equal(r.candidate.operating_revenue,'90.00')
 assert.equal(r.candidate.closing_cash,'990.00')
 assert.equal(r.candidate.closing_receivables,'90.00')
 assert.equal(r.required_revenue,'90.00')
 assert.ok(r.evaluations<60)
})
test('target not attainable within explicit bound, no sales, manual events',()=>{
 const {replay,plan}=fixture()
 assert.equal(findPriceThreshold(statement,replay,'600').status,'target_unreachable')
 const empty=fixture({sales:[]})
 assert.equal(findPriceThreshold(statement,empty.replay,'0').status,'no_sales')
 const altered={...replay,revision:{...replay.revision,events:[...replay.revision.events,{id:id(90),business_date:'2026-12-01',sequence:1,kind:'capital_contribution',description:'Extra funds',payload:{amount:'1'}}]}}
 assert.throws(()=>findPriceThreshold(statement,altered,'0'),e=>e.code==='PRICE_THRESHOLD_MANUAL_EVENTS_UNSUPPORTED')
 assert.equal(plan.sales[0].unit_price,'100')
})
test('price domain handles rounding plateaus and lower bound',()=>{
 const {plan}=fixture(),{replay}=fixture({sales:[{...plan.sales[0],quantity:'1',unit_price:'0.01',unit_cost:'0'}],expenses:[]})
 const r=findPriceThreshold(statement,replay,'0')
 assert.equal(r.status,'target_met_at_lower_bound')
 assert.equal(r.threshold_bps,-5000)
 assert.equal(r.candidate.operating_profit,'0.01')
 assert.equal(r.predecessor,null)
 const q=new URLSearchParams({target_profit:'0'})
 assert.deepEqual(parsePriceThresholdParams(q),{target_profit:'0.00'})
 q.append('target_profit','1');assert.throws(()=>parsePriceThresholdParams(q),e=>e.code==='INVALID_PRICE_THRESHOLD_INPUT')
})

const gridInput={price_down_bps:-1000,price_up_bps:1000,quantity_down_bps:-2000,quantity_up_bps:2000}
test('price and quantity grid fully recompiles nine cases with nonlinear joint effects',()=>{
 const {replay,plan}=fixture(),before=JSON.stringify(plan),r=evaluateStressGrid(statement,replay,gridInput)
 assert.equal(r.cells.length,9)
 assert.equal(r.summary.calculated_cells,9)
 assert.equal(r.cells[4].result.operating_profit,'110.00')
 assert.equal(r.cells[0].result.operating_revenue,'144.00')
 assert.equal(r.cells[0].result.operating_profit,'70.00')
 assert.equal(r.cells[0].delta.operating_profit,'-40.00')
 assert.equal(r.cells[8].result.operating_profit,'158.00')
 assert.equal(r.summary.worst_operating_profit.value,'70.00')
 assert.equal(r.cells[8].result.closing_cash,'990.00')
 assert.equal(JSON.stringify(plan),before)
})
test('grid does not hide inventory shortages or invalid rounded quantities',()=>{
 const {plan}=fixture()
 const large=fixture({sales:[{...plan.sales[0],quantity:'10',unit_cost:'40'}]})
 const r=evaluateStressGrid(statement,large.replay,{...gridInput,quantity_up_bps:10000})
 assert.ok(r.summary.operational_issue_cells>0)
 const tiny=fixture({sales:[{...plan.sales[0],quantity:'0.001',unit_price:'100',unit_cost:'0'}]})
 const t=evaluateStressGrid(statement,tiny.replay,{...gridInput,quantity_down_bps:-9000})
 assert.equal(t.summary.invalid_cells,3)
 assert.equal(t.cells[0].error,'STRESS_QUANTITY_OUT_OF_RANGE')
 assert.equal(t.cells[0].result,null)
 assert.equal(t.summary.calculated_cells,6)
})
test('grid rejects duplicate parameters, zero shocks, or missing sales',()=>{
 const q=new URLSearchParams(Object.entries(gridInput).map(([k,v])=>[k,String(v)]))
 assert.deepEqual(parseStressGridParams(q),gridInput)
 q.append('price_down_bps','0');assert.throws(()=>parseStressGridParams(q),e=>e.code==='INVALID_STRESS_GRID_VALUE')
 const {replay}=fixture({sales:[]})
 assert.throws(()=>evaluateStressGrid(statement,replay,gridInput),e=>e.code==='STRESS_GRID_SALES_REQUIRED')
})

test('joint weights produce exact expectations, discrete quantiles and fractional atom tail means',()=>{
 const {replay}=fixture()
 const r=evaluateWeightedGrid(statement,replay,{grid:gridInput,weights:[200,0,0,0,4800,0,0,0,5000]})
 assert.equal(r.status,'complete')
 assert.equal(r.distributions.operating_profit.expected,'133.20')
 assert.equal(r.distributions.operating_profit.p05,'110.00')
 assert.equal(r.distributions.operating_profit.p50,'110.00')
 assert.equal(r.distributions.operating_profit.p95,'158.00')
 assert.equal(r.distributions.operating_profit.lower_tail_mean_5_percent,'94.00')
 assert.equal(r.distributions.operating_profit.upper_tail_mean_5_percent,'158.00')
 assert.equal(r.events.net_loss.exact_bps,0)
 assert.equal(r.coverage.calculated_bps,10000)
})
test('invalid positive-mass assumptions retain uncertainty and block distributions',()=>{
 const {plan}=fixture(),{replay}=fixture({sales:[{...plan.sales[0],quantity:'0.001',unit_price:'100',unit_cost:'0'}]})
 const grid={...gridInput,quantity_down_bps:-9000}
 const r=evaluateWeightedGrid(statement,replay,{grid,weights:[1000,0,0,0,9000,0,0,0,0]})
 assert.equal(r.status,'incomplete_probability_mass')
 assert.equal(r.coverage.invalid_bps,1000)
 assert.equal(r.distributions,null)
 assert.deepEqual(r.events.operating_loss,{known_event_bps:9000,unknown_bps:1000,lower_bps:9000,upper_bps:10000,exact_bps:null})
 const z=evaluateWeightedGrid(statement,replay,{grid,weights:[0,0,0,0,10000,0,0,0,0]})
 assert.equal(z.status,'complete')
 assert.equal(z.distributions.operating_profit.expected,'-9.90')
})
test('weight sums, integer bounds, query order and mismatched cells are checked',()=>{
 assert.throws(()=>validateJointWeights(Array(9).fill(1000)),e=>e.code==='INVALID_JOINT_WEIGHTS')
 assert.throws(()=>validateJointWeights([10000,0,0,0,0,0,0,0,0.1]),e=>e.code==='INVALID_JOINT_WEIGHTS')
 const q=new URLSearchParams(Object.entries(gridInput).map(([k,v])=>[k,String(v)]))
 for(const w of [0,0,0,0,10000,0,0,0,0])q.append('weight',String(w))
 assert.deepEqual(parseWeightedGridParams(q),{grid:gridInput,weights:[0,0,0,0,10000,0,0,0,0]})
 const g=evaluateStressGrid(statement,fixture().replay,gridInput);g.cells.reverse()
 assert.throws(()=>summarizeWeightedGrid(g,parseWeightedGridParams(q).weights),e=>e.code==='WEIGHTED_GRID_CELL_FAILED')
})

const jointInput={rules:{minimum_cash:'995'},states:[{label:'Base',weight_bps:6000,stress:{...zeroStress}},{label:'Choque conjunto',weight_bps:4000,stress:{...zeroStress,sales_price_bps:-1000,sales_quantity_bps:2000,sales_unit_cost_bps:1000,expense_bps:1000,collection_delay_days:30}}]}
test('joint six-driver states preserve nonlinear effects and reproducibility',()=>{
 const {replay,plan}=fixture(),before=JSON.stringify(plan),r=evaluateJointStress(statement,replay,jointInput)
 assert.equal(r.status,'complete')
 assert.equal(r.states[1].result.operating_profit,'99.40')
 assert.equal(r.distributions.net_profit.expected,'105.76')
 assert.equal(r.states[1].result.closing_cash,'989.00')
 assert.equal(r.events.any_risk_breach.exact_bps,10000)
 assert.equal(r.months[0].risk_breach.exact_bps,10000)
 assert.match(r.assumption_sha256,/^[0-9a-f]{64}$/)
 assert.equal(evaluateJointStress(statement,replay,jointInput).assumption_sha256,r.assumption_sha256)
 assert.notEqual(evaluateJointStress(statement,replay,{...jointInput,rules:{minimum_cash:'0'}}).assumption_sha256,r.assumption_sha256)
 assert.equal(JSON.stringify(plan),before)
 const q=new URLSearchParams({minimum_cash:'995'})
 for(const s of jointInput.states)q.append('state',encodeJointStressState(s))
 assert.deepEqual(parseJointStressParams(q),validateJointStress(jointInput))
})
test('invalid driver state retains its entire mass and never renormalizes',()=>{
 const {plan}=fixture(),{replay}=fixture({sales:[{...plan.sales[0],quantity:'0.001',unit_price:'100',unit_cost:'0'}]})
 const r=evaluateJointStress(statement,replay,{rules:{net_margin:'0'},states:[{label:'Base',weight_bps:7000,stress:{...zeroStress}},{label:'Invalid',weight_bps:3000,stress:{...zeroStress,sales_quantity_bps:-9000}}]})
 assert.equal(r.status,'incomplete_probability_mass')
 assert.equal(r.coverage.invalid_bps,3000)
 assert.equal(r.distributions,null)
 assert.equal(r.months[0].distributions,null)
 assert.equal(r.events.net_loss.lower_bps,7000)
 assert.equal(r.events.net_loss.upper_bps,10000)
 assert.equal(r.states[1].error,'STRESS_QUANTITY_OUT_OF_RANGE')
})
test('joint stress refuses duplicate states, labels, invalid mass and malformed tuples',()=>{
 assert.throws(()=>validateJointStress({...jointInput,states:[jointInput.states[0],{...jointInput.states[1],stress:{...zeroStress}}]}),e=>e.code==='DUPLICATE_JOINT_STRESS_STATE')
 assert.throws(()=>validateJointStress({...jointInput,states:[jointInput.states[0],{...jointInput.states[1],weight_bps:1}]}),e=>e.code==='INVALID_JOINT_STRESS_MASS')
 const q=new URLSearchParams({minimum_cash:'0'});q.append('state','[1]');q.append('state','not json')
 assert.throws(()=>parseJointStressParams(q),e=>e.code==='INVALID_JOINT_STRESS_STATE')
})

test('native form vectors and canonical tuples parse identically, mixed formats rejected',()=>{
 const q=new URLSearchParams({minimum_cash:'995'})
 for(const s of jointInput.states){
  q.append('state_label',s.label);q.append('state_weight',String(s.weight_bps))
  for(const [k,v] of Object.entries(s.stress))q.append('state_'+k,String(v))
 }
 assert.deepEqual(parseJointStressParams(q),validateJointStress(jointInput))
 q.append('state',encodeJointStressState(jointInput.states[0]))
 assert.throws(()=>parseJointStressParams(q),e=>e.code==='INVALID_JOINT_STRESS')
})

test('stress error classification never treats an invariant failure as a stochastic outcome',()=>{
 for(const code of ['STRESS_QUANTITY_OUT_OF_RANGE','PLAN_AMOUNT_OVERFLOW','PLAN_NET_ROUNDS_TO_ZERO','OPERATING_PLAN_EVENT_LIMIT','INVALID_PLAN_MONEY'])assert.equal(isStressDomainError(new ProjectionError(code)),true)
 for(const code of ['PROJECTED_EQUATION_MISMATCH','INVALID_LIQUIDITY_VOUCHER','RISK_COVERAGE_MISMATCH','INVALID_OPERATING_PLAN_SCOPE','UNKNOWN_NEW_INTERNAL_ERROR'])assert.equal(isStressDomainError(new ProjectionError(code)),false)
 assert.equal(isStressDomainError(new Error('PLAN_AMOUNT_OVERFLOW')),false)
})

test('bounded probability redistribution produces exact monetary extrema and witnesses',()=>{
 const j=evaluateJointStress(statement,fixture().replay,jointInput),r=analyzeProbabilityAmbiguity(j,1000)
 const p=r.expectations.net_profit
 assert.equal(p.nominal,'105.76')
 assert.equal(p.minimum.expected,'104.70')
 assert.equal(p.maximum.expected,'106.82')
 assert.deepEqual(p.minimum.weights_bps,[5000,5000])
 assert.deepEqual(p.maximum.weights_bps,[7000,3000])
 assert.equal(p.minimum.total_variation_bps,1000)
 assert.equal(p.minimum.numerator_minor_bps,'104700000')
 assert.equal(r.events.any_risk_breach.minimum.probability_bps,10000)
 assert.equal(r.events.net_loss.maximum.probability_bps,0)
 const zero=analyzeProbabilityAmbiguity(j,0)
 assert.equal(zero.expectations.net_profit.minimum.expected,p.nominal)
 assert.equal(zero.expectations.net_profit.maximum.expected,p.nominal)
 assert.notEqual(zero.analysis_sha256,r.analysis_sha256)
 const full=analyzeProbabilityAmbiguity(j,10000)
 assert.equal(full.expectations.net_profit.minimum.expected,'99.40')
 assert.equal(full.expectations.net_profit.maximum.expected,'110.00')
})
test('unknown support can gain or lose mass without imputation',()=>{
 const {plan}=fixture(),{replay}=fixture({sales:[{...plan.sales[0],quantity:'0.001',unit_price:'100',unit_cost:'0'}]})
 const j=evaluateJointStress(statement,replay,{rules:{net_margin:'0'},states:[{label:'Base',weight_bps:7000,stress:{...zeroStress}},{label:'Invalid',weight_bps:3000,stress:{...zeroStress,sales_quantity_bps:-9000}}]})
 const r=analyzeProbabilityAmbiguity(j,1000)
 assert.equal(r.expectations,null)
 assert.equal(r.invalid_mass.minimum.probability_bps,2000)
 assert.equal(r.invalid_mass.maximum.probability_bps,4000)
 assert.equal(r.events.net_loss.minimum.probability_bps,6000)
 assert.equal(r.events.net_loss.maximum.probability_bps,10000)
 assert.equal(r.months[0].expectations,null)
})
test('mass transfer greedily crosses several states and agrees with exhaustive local search',()=>{
 const states=[{label:'Lower',weight_bps:1000,stress:{...zeroStress,sales_price_bps:-1000}},{label:'Base',weight_bps:3000,stress:{...zeroStress}},{label:'Higher',weight_bps:6000,stress:{...zeroStress,sales_price_bps:1000}}]
 const j=evaluateJointStress(statement,fixture().replay,{rules:{minimum_cash:'0'},states})
 const r=analyzeProbabilityAmbiguity(j,2000)
 assert.deepEqual(r.expectations.net_profit.maximum.weights_bps,[0,2000,8000])
 assert.equal(r.expectations.net_profit.maximum.expected,'126.00')
 const small=analyzeProbabilityAmbiguity(j,3),values=j.states.map(s=>BigInt(s.result.net_profit.replace('.','')))
 let min=null,max=null
 for(let a=-3;a<=3;a++)for(let b=-3;b<=3;b++){const c=-a-b;if(Math.abs(a)+Math.abs(b)+Math.abs(c)>6)continue;const n=values[0]*BigInt(1000+a)+values[1]*BigInt(3000+b)+values[2]*BigInt(6000+c);if(min===null||n<min)min=n;if(max===null||n>max)max=n}
 assert.equal(small.expectations.net_profit.minimum.numerator_minor_bps,String(min))
 assert.equal(small.expectations.net_profit.maximum.numerator_minor_bps,String(max))
 const q=new URLSearchParams({ambiguity_bps:'1000'})
 assert.equal(parseAmbiguityRadius(q),1000)
 q.append('ambiguity_bps','0');assert.throws(()=>parseAmbiguityRadius(q),e=>e.code==='INVALID_AMBIGUITY_RADIUS')
})

const mcPolicy={seed:42,samples:32,dependence:'independent',ranges:Object.fromEntries(Object.keys(zeroStress).map(k=>[k,[0,0]])),rules:{minimum_cash:'995'}}
test('constant Monte Carlo state compiles once and preserves all observations',()=>{
 const r=evaluateMonteCarlo(statement,fixture().replay,mcPolicy)
 assert.equal(r.coverage.unique_vectors,1)
 assert.equal(r.coverage.calculated_samples,32)
 assert.equal(r.distributions.net_profit.expected,'110.00')
 assert.equal(r.events.any_risk_breach.exact_count,32)
 assert.equal(r.outcomes[0].count,32)
 assert.equal(r.months[0].risk_breach.exact_count,32)
 assert.match(r.sample_sha256,/^[0-9a-f]{64}$/)
})
test('seeded joint vectors reproduce exactly and common factor couples identical ranges',()=>{
 const ranges={...mcPolicy.ranges,sales_price_bps:[-1000,1000],sales_quantity_bps:[-1000,1000]}
 const p={...mcPolicy,ranges,dependence:'common_factor'}
 const a=generateMonteCarloVectors(p)
 assert.deepEqual(a,generateMonteCarloVectors(p))
 assert.ok(a.every(x=>x.sales_price_bps===x.sales_quantity_bps&&x.sales_price_bps>=-1000&&x.sales_price_bps<=1000))
 assert.notDeepEqual(a,generateMonteCarloVectors({...p,seed:43}))
 const independent=generateMonteCarloVectors({...p,dependence:'independent'})
 assert.ok(independent.some(x=>x.sales_price_bps!==x.sales_quantity_bps))
 const r=evaluateMonteCarlo(statement,fixture().replay,p)
 assert.equal(r.coverage.samples,32)
 assert.equal(r.coverage.invalid_samples,0)
 assert.equal(r.sample_sha256,evaluateMonteCarlo(statement,fixture().replay,p).sample_sha256)
})
test('empirical quantiles and exact fractional tails preserve observation multiplicity',()=>{
 const r=empiricalMoneyDistribution([{amount:'-20',count:1},{amount:'10',count:30},{amount:'100',count:1}])
 assert.equal(r.expected,'11.88')
 assert.equal(r.p05,'10.00')
 assert.equal(r.p95,'10.00')
 assert.equal(r.lower_tail_mean_5_percent,'-8.75')
 assert.equal(r.upper_tail_mean_5_percent,'66.25')
 assert.equal(r.observations,32)
})
test('invalid samples remain unknown and do not get silently renormalized',()=>{
 const {plan}=fixture(),{replay}=fixture({sales:[{...plan.sales[0],quantity:'0.001',unit_price:'100',unit_cost:'0'}]})
 const r=evaluateMonteCarlo(statement,replay,{...mcPolicy,ranges:{...mcPolicy.ranges,sales_quantity_bps:[-9000,-9000]}})
 assert.equal(r.status,'incomplete_samples')
 assert.equal(r.coverage.invalid_samples,32)
 assert.equal(r.distributions,null)
 assert.equal(r.events.net_loss.lower_count,0)
 assert.equal(r.events.net_loss.upper_count,32)
 assert.equal(r.events.net_loss.exact_count,null)
})
test('Monte Carlo rejects malformed, duplicate, excessive and reversed input',()=>{
 const q=new URLSearchParams({seed:'42',samples:'32',dependence:'independent',minimum_cash:'995'})
 for(const [k,[lo,hi]] of Object.entries(mcPolicy.ranges)){q.set(k+'_low',String(lo));q.set(k+'_high',String(hi))}
 assert.deepEqual(parseMonteCarloParams(q),validateMonteCarlo(mcPolicy))
 q.append('seed','43');assert.throws(()=>parseMonteCarloParams(q),e=>e.code==='INVALID_MONTE_CARLO_PARAMETER')
 assert.throws(()=>validateMonteCarlo({...mcPolicy,samples:129}),e=>e.code==='INVALID_MONTE_CARLO_POLICY')
 assert.throws(()=>validateMonteCarlo({...mcPolicy,ranges:{...mcPolicy.ranges,expense_bps:[1,0]}}),e=>e.code==='INVALID_MONTE_CARLO_RANGE')
})

test('simultaneous sampling bounds are conservative and narrower for more observations',()=>{
 const m32=simultaneousSamplingMargin(32,5),m128=simultaneousSamplingMargin(128,5)
 assert.equal(m32,2878)
 assert.equal(m128,1439)
 assert.ok(m128<m32)
 assert.ok(simultaneousSamplingMargin(32,15)>m32)
 assert.ok(simultaneousSamplingMargin(32,5,9900)>m32)
 const r=evaluateMonteCarlo(statement,fixture().replay,mcPolicy)
 const d=r.sampling_diagnostics
 assert.equal(d.event_family_size,5)
 assert.equal(d.confidence_bps,9500)
 assert.equal(d.events.any_risk_breach.empirical_lower_bps,10000)
 assert.equal(d.events.any_risk_breach.sampling_lower_bps,10000-m32)
 assert.equal(d.events.net_loss.sampling_upper_bps,m32)
 assert.deepEqual(analyzeSamplingUncertainty(r),d)
})
test('unknown samples widen sampling bounds without imputing a breach or pass',()=>{
 const {plan}=fixture(),{replay}=fixture({sales:[{...plan.sales[0],quantity:'0.001',unit_price:'100',unit_cost:'0'}]})
 const r=evaluateMonteCarlo(statement,replay,{...mcPolicy,ranges:{...mcPolicy.ranges,sales_quantity_bps:[-9000,-9000]}})
 const d=r.sampling_diagnostics.events.net_loss
 assert.equal(d.unknown_count,32)
 assert.equal(d.sampling_lower_bps,0)
 assert.equal(d.sampling_upper_bps,10000)
 const bad=structuredClone(r);bad.events.net_loss.unknown_count=33
 assert.throws(()=>analyzeSamplingUncertainty(bad),e=>e.code==='INVALID_SAMPLING_EXPOSURE')
})

const mcCredit={simulation:mcPolicy,facility:{reserve:'1000',credit_limit:'100',annual_rate_bps:0,repay_surplus:true},target_coverage_bps:10000}
test('sample credit minimum reuses exactly the same seeded trajectories and verifies cent boundary',()=>{
 const {replay}=fixture(),r=evaluateMonteCarloFacility(statement,replay,mcCredit)
 assert.equal(r.sample_sha256,evaluateMonteCarlo(statement,replay,mcPolicy).sample_sha256)
 assert.equal(r.selection.status,'target_verified')
 assert.equal(r.selection.minimum_limit,'10.00')
 assert.equal(r.selection.at_minimum.verified_covered,32)
 assert.equal(r.selection.predecessor.credit_limit,'9.99')
 assert.equal(r.selection.predecessor.verified_covered,0)
 assert.equal(r.minimum_limit_distribution.expected,'10.00')
 assert.equal(r.ceiling_distributions.total_interest.expected,'0.00')
 assert.equal(r.selected_limit_distributions.closing_cash.expected,'1000.00')
 assert.equal(r.selected_minus_ceiling_distributions.closing_cash.expected,'0.00')
 assert.equal(r.coverage.reused_verified_paths,1)
 assert.equal(r.coverage.selected_limit_replays,0)
 assert.equal(r.months[0].selected.distributions.draws.expected,'10.00')
 assert.equal(r.months[1].selected.distributions.draws.expected,'0.00')
 assert.equal(r.months[1].selected.distributions.closing_principal.expected,'10.00')
 assert.equal(r.months[0].selected.verified_covered,32)
 assert.equal(r.outcomes[0].predecessor.maximum_reserve_gap,'0.01')
 assert.equal(r.coverage.unique_vectors,1)
 assert.ok(r.coverage.facility_evaluations<=3)
})
test('credit sizing uses exact weighted order statistic with ties and unknown counts',()=>{
 const rows=[{count:7,status:'minimum_verified',minimum_limit:'2.00'},{count:4,status:'minimum_verified',minimum_limit:'10.00'},{count:3,status:'minimum_verified',minimum_limit:'10.00'},{count:1,status:'ceiling_insufficient',minimum_limit:null},{count:1,status:'invalid_assumption',minimum_limit:null}]
 const r=selectSampleCreditLimit(rows,16,'20',6250)
 assert.equal(r.required_samples,10)
 assert.equal(r.minimum_limit,'10.00')
 assert.equal(r.at_minimum.verified_covered,14)
 assert.equal(r.at_minimum.upper_count,15)
 assert.equal(r.predecessor.verified_covered,7)
 assert.equal(selectSampleCreditLimit(rows,16,'20',9375).status,'target_unknown')
 assert.equal(selectSampleCreditLimit(rows,16,'20',10000).status,'ceiling_insufficient')
 const zero=selectSampleCreditLimit([{count:16,status:'minimum_verified',minimum_limit:'0'}],16,'0',10000)
 assert.equal(zero.minimum_limit,'0.00')
 assert.equal(zero.predecessor,null)
 assert.throws(()=>selectSampleCreditLimit(rows,17,'20',10000),e=>e.code==='CREDIT_SAMPLE_MASS_FAILED')
})
test('ceiling insufficiency censors credit need but retains observed ceiling costs',()=>{
 const r=evaluateMonteCarloFacility(statement,fixture().replay,{...mcCredit,facility:{...mcCredit.facility,credit_limit:'5'}})
 assert.equal(r.selection.status,'ceiling_insufficient')
 assert.equal(r.selection.minimum_limit,null)
 assert.equal(r.minimum_limit_distribution,null)
 assert.equal(r.ceiling_distributions.maximum_reserve_gap.expected,'5.00')
 assert.equal(r.selection.at_ceiling.verified_uncovered,32)
})
test('invalid sampled operating assumptions remain unknown in financing evaluation',()=>{
 const {plan}=fixture(),{replay}=fixture({sales:[{...plan.sales[0],quantity:'0.001',unit_price:'100',unit_cost:'0'}]})
 const r=evaluateMonteCarloFacility(statement,replay,{...mcCredit,simulation:{...mcPolicy,ranges:{...mcPolicy.ranges,sales_quantity_bps:[-9000,-9000]}}})
 assert.equal(r.selection.status,'target_unknown')
 assert.equal(r.selection.at_ceiling.unknown,32)
 assert.equal(r.selection.at_ceiling.verified_covered,0)
 assert.equal(r.ceiling_distributions,null)
 assert.equal(r.minimum_limit_distribution,null)
 assert.equal(r.coverage.facility_evaluations,0)
 assert.equal(r.months[0].ceiling.unknown,32)
 assert.equal(r.months[0].ceiling.distributions,null)
 assert.equal(r.months[0].selected,null)
})
test('credit sample parameters reject duplicates and malformed coverage',()=>{
 const q=new URLSearchParams({seed:'42',samples:'32',dependence:'independent',minimum_cash:'995',reserve:'1000',credit_limit:'100',annual_rate_bps:'0',repay_surplus:'true',target_coverage_bps:'10000'})
 for(const [k,[lo,hi]] of Object.entries(mcPolicy.ranges)){q.set(k+'_low',String(lo));q.set(k+'_high',String(hi))}
 assert.equal(parseMonteCarloFacilityParams(q).target_coverage_bps,10000)
 q.append('target_coverage_bps','1')
 assert.throws(()=>parseMonteCarloFacilityParams(q),e=>e.code==='INVALID_CREDIT_COVERAGE_TARGET')
})

test('partial coverage replays uncovered paths and reconciles paired cost distributions',()=>{
 const p={...mcCredit,simulation:{...mcPolicy,ranges:{...mcPolicy.ranges,expense_bps:[-1000,2000]}},facility:{...mcCredit.facility,annual_rate_bps:1200},target_coverage_bps:5000}
 const {replay,plan}=fixture(),r=evaluateMonteCarloFacility(statement,replay,p)
 assert.equal(r.selection.status,'target_verified')
 assert.ok(r.selection.at_minimum.verified_uncovered>0)
 assert.ok(r.coverage.selected_limit_replays>0)
 assert.equal(r.coverage.reused_verified_paths+r.coverage.selected_limit_replays,r.coverage.unique_vectors)
 for(const row of r.outcomes){
  const projected=compileOperatingPlan(statement,applyOperatingStress(plan,row.stress)).projection
  const expected=simulateLiquidityFacility(projected,{...p.facility,credit_limit:r.selection.minimum_limit})
  assert.deepEqual(row.selected_summary,expected.summary)
  assert.deepEqual(row.selected_months,expected.months)
 }
 assert.equal(r.selected_limit_distributions.maximum_reserve_gap.minimum,'0.00')
 assert.ok(BigInt(r.selected_limit_distributions.maximum_reserve_gap.maximum.replace('.',''))>0n)
 assert.equal(r.selected_minus_ceiling_distributions.maximum_reserve_gap.minimum,'0.00')
})

test('uniform credit band protects all cent thresholds, including data-selected limits',()=>{
 const rows=[{count:64,status:'minimum_verified',minimum_limit:'2.00'},{count:64,status:'minimum_verified',minimum_limit:'10.00'}]
 const r=analyzeCreditCoverageBand(rows,128,'20',7500)
 assert.equal(r.status,'conditional_target_met')
 assert.equal(r.minimum_limit,'10.00')
 assert.equal(r.at_minimum.conditional_lower_bps,10000-r.margin_bps)
 assert.equal(r.predecessor.credit_limit,'9.99')
 assert.equal(r.predecessor.conditional_lower_bps,5000-r.margin_bps)
 assert.equal(r.curve.length,4)
 assert.equal(r.curve[0].credit_limit,'0.00')
 assert.equal(r.at_ceiling.credit_limit,'20.00')
 assert.equal(analyzeCreditCoverageBand(rows,128,'20',10000).status,'conditional_target_not_demonstrated')
})
test('credit band distinguishes unknown outcomes and known insufficient ceiling',()=>{
 const rows=[{count:16,status:'minimum_verified',minimum_limit:'2.00'},{count:80,status:'ceiling_insufficient',minimum_limit:null},{count:32,status:'invalid_assumption',minimum_limit:null}]
 const r=analyzeCreditCoverageBand(rows,128,'10',9000)
 assert.equal(r.status,'conditional_ceiling_below_target')
 assert.equal(r.at_ceiling.empirical_lower_bps,1250)
 assert.equal(r.at_ceiling.empirical_upper_bps,3750)
 assert.equal(r.at_ceiling.conditional_upper_bps,3750+r.margin_bps)
 assert.equal(r.minimum_limit,null)
 assert.equal(r.curve[0].conditional_lower_bps,0)
})
