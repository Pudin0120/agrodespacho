export const headers=['product_code','product_name','market_code','market_name','price_date','min_cop_kg','max_cop_kg','avg_cop_kg']
export function parseSipsaCsv(input){
 if(typeof input!=='string'||input.length>262144)throw Error('Archivo demasiado grande.')
 const records=[];let row=[],field='',quoted=false,closed=false
 const pushField=()=>{row.push(field.trim());field='';closed=false}
 const pushRow=()=>{pushField();if(row.some(Boolean))records.push(row);row=[];if(records.length>251)throw Error('Máximo 250 observaciones por lote.')}
 const s=input.replace(/^\uFEFF/,'')
 for(let i=0;i<s.length;i++){
  const c=s[i]
  if(quoted){if(c==='"'){if(s[i+1]==='"'){field+='"';i++}else{quoted=false;closed=true}}else field+=c;continue}
  if(c===';'){pushField();continue}
  if(c==='\n'||c==='\r'){if(c==='\r'&&s[i+1]==='\n')i++;pushRow();continue}
  if(closed)throw Error('Texto después de comillas de cierre.')
  if(c==='"'){if(field)throw Error('Comillas en campo no delimitado.');quoted=true;continue}
  field+=c
 }
 if(quoted)throw Error('Campo entre comillas incompleto.')
 if(field||row.length||closed)pushRow()
 if(records.length<2||records[0].join(';')!==headers.join(';'))throw Error('Encabezados no válidos. Usa la plantilla normalizada.')
 return records.slice(1).map((r,i)=>{
  if(r.length!==headers.length)throw Error('Número de campos incorrecto en fila '+(i+2))
  const [product_code,product_name,market_code,market_name,price_date,min,max,avg]=r
  if(![product_code,market_code].every(v=>/^[A-Za-z0-9_-]{1,40}$/.test(v))||![product_name,market_name].every(v=>v.length>0&&v.length<=180&&!/[\u0000-\u001f]/.test(v))||!/^\d{4}-\d{2}-\d{2}$/.test(price_date)||!avg||Boolean(min)!==Boolean(max)||[min,max,avg].some(v=>v&&!/^\d{1,10}(\.\d{1,40})?$/.test(v)))throw Error('Formato no válido en fila '+(i+2))
  return {product_code,product_name,market_code,market_name,price_date,min_cop_kg:min||null,max_cop_kg:max||null,avg_cop_kg:avg}
 })
}
