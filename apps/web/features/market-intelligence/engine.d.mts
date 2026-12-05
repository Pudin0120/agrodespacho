export type Observation={date:string;price:string}
export type Point={date:string;price:number;ma7:number|null;changePct:number|null;gapDays:number|null;anomaly:boolean|null;score:number|null}
export type Analysis={points:Point[];summary:{count:number;start:string|null;end:string|null;latest:number|null;changePct:number|null;minimum:number|null;maximum:number|null;mean:number|null;median:number|null;dayCoverage:number|null;maxGap:number|null;dailyVolatilityPct:number|null;dailyReturnCount:number;flagged:number;anomalyEvaluable:number};metrics:{method:string;count:number;mae:number|null;rmse:number|null;mape:number|null}[];predictions:Record<string,string|number>[];forecast:{date:string;naive:number;mean7:number;median7:number}|null}
export function analyzeSeries(rows:Observation[]):Analysis
export type ScenarioInput={loadedKg:string;soldKg:string;buyPrice:string;sellPrice:string;freight:string;unloading:string;other:string;salesFeePct:string}
export type ScenarioResult={purchase:string;gross:string;commission:string;totalCost:string;net:string;breakEven:string|null;lossKg:string;marginPct:string|null}
export function scenario(p:ScenarioInput):ScenarioResult
