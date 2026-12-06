export type ScaleProtocol='stable_gross_csv'|'stable_gross_ascii'
export type ScaleSample={raw:string;at_ms:number}
export type ScaleProfile={protocol:ScaleProtocol;capacity_kg:number|string;division_kg:number|string}
export function parseScaleFrame(protocol:string,raw:string):number|null
export function createScaleFramer(onFrame:(line:string)=>void,onInvalid:()=>void):{push(chunk:string):void;reset():void}
export function addScaleSample(window:ScaleSample[],raw:string,at:number,config:ScaleProfile):{frames:ScaleSample[];weight:number|null;stable:boolean}
