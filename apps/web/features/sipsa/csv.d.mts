export type SipsaRow={product_code:string;product_name:string;market_code:string;market_name:string;price_date:string;min_cop_kg:string|null;max_cop_kg:string|null;avg_cop_kg:string}
export const headers:string[]
export function parseSipsaCsv(input:string):SipsaRow[]
