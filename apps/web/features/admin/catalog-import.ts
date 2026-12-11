export const MAX_ROWS=200,MAX_COLUMNS=60,MAX_CELL=1000,MAX_FILE_BYTES=512000
export function parseCSV(input:string,delimiter:','|';'|'\t'):string[][]{
 const source=input.replace(/^\uFEFF/,'')
 if(source.includes('\0'))throw Error('El archivo contiene caracteres no admitidos.')
 const rows:string[][]=[];let row:string[]=[],field='',quoted=false,closed=false
 const fieldEnd=()=>{if(field.length>MAX_CELL)throw Error('Una celda supera el límite permitido.');row.push(field);if(row.length>MAX_COLUMNS)throw Error('Hay demasiadas columnas.');field='';closed=false}
 const rowEnd=()=>{fieldEnd();if(row.some(v=>v.trim()!=='')){rows.push(row);if(rows.length>MAX_ROWS+1)throw Error('Divide el archivo en lotes de máximo 200 registros.')}row=[]}
 for(let i=0;i<source.length;i++){
  const c=source[i]
  if(quoted){if(c==='"'){if(source[i+1]==='"'){field+='"';i++}else{quoted=false;closed=true}}else field+=c}
  else if(c===delimiter)fieldEnd()
  else if(c==='\n'||c==='\r'){if(c==='\r'&&source[i+1]==='\n')i++;rowEnd()}
  else if(closed)throw Error('Hay caracteres después de una comilla de cierre.')
  else if(c==='"'){if(field!=='')throw Error('Hay comillas sin escapar.');quoted=true}
  else field+=c
  if(field.length>MAX_CELL)throw Error('Una celda supera el límite permitido.')
 }
 if(quoted)throw Error('Hay una celda entre comillas sin cerrar.')
 if(row.length||field.length||closed)rowEnd()
 if(rows.length<2)throw Error('Se necesita una cabecera y al menos una fila.')
 const width=rows[0].length
 if(width<1||rows.some(r=>r.length!==width))throw Error('Las filas no tienen el mismo número de columnas. Revisa el separador.')
 if(rows[0].some(v=>!v.trim()))throw Error('Cada columna debe tener un encabezado.')
 const headers=rows[0].map(v=>normalizeHeader(v))
 if(new Set(headers).size!==headers.length)throw Error('Hay encabezados repetidos.')
 return rows
}
export function normalizeHeader(value:string){return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'')}
export const catalogFields={
 products:[['sku','Código SKU',true,['codigo','codigo_producto']],['name','Nombre',true,['nombre','producto']],['family','Familia',true,['familia','categoria']],['variety','Variedad',false,['variedad']],['grade','Calidad',false,['calidad']]],
 parties:[['display_name','Nombre o razón social',true,['nombre','razon_social']],['person_type','Tipo de persona',true,['tipo_persona']],['document_type','Tipo de documento',true,['tipo_documento']],['document_number','Número de documento',true,['documento','cedula','nit','numero_documento']],['roles','Roles separados por |',true,['roles','rol']],['phone','Teléfono',false,['telefono','celular']],['email','Correo',false,['correo']],['municipality','Municipio',false,['municipio']],['license_category','Categoría licencia',false,['categoria_licencia']],['license_expires_on','Vencimiento licencia AAAA-MM-DD',false,['vencimiento_licencia']]],
 vehicles:[['plate','Placa',true,['placa']],['vehicle_type','Tipo vehículo',true,['tipo_vehiculo']],['capacity_kg','Capacidad kg',true,['capacidad_kg','capacidad']],['brand','Marca',false,['marca']],['model_year','Año modelo',false,['modelo','ano_modelo']]],
 presentations:[['sku','SKU producto existente',true,['codigo_producto','codigo']],['name','Nombre presentación',true,['presentacion','nombre']],['unit','Unidad',true,['unidad']],['nominal_kg','Peso nominal kg',false,['peso_nominal','peso_kg']]]
} as const
export type CatalogKind=keyof typeof catalogFields
export function autoMap(kind:CatalogKind,headers:string[]):Record<string,number>{
 const names=headers.map(normalizeHeader),used=new Set<number>(),result:Record<string,number>={}
 for(const [key,, ,aliases] of catalogFields[kind]){const index=names.findIndex((h,i)=>!used.has(i)&&(h===key||(aliases as readonly string[]).includes(h)));if(index>=0){result[key]=index;used.add(index)}}
 return result
}
export function mappedRows(kind:CatalogKind,rows:string[][],mapping:Record<string,number>):Record<string,string>[]{
 const fields=catalogFields[kind],indices=Object.values(mapping).filter(i=>i>=0)
 if(new Set(indices).size!==indices.length)throw Error('Cada campo debe utilizar una columna diferente.')
 if(fields.some(([k,,required])=>required&&!(mapping[k]>=0)))throw Error('Asigna todas las columnas obligatorias.')
 return rows.slice(1).map(row=>Object.fromEntries(fields.filter(([k])=>mapping[k]>=0).map(([k])=>[k,row[mapping[k]]?.trim()??''])))
}

export function decimalTotal(values:readonly string[],precision:number,digits:number):number|null{
 if(!Number.isInteger(precision)||precision<0||precision>4||!Number.isInteger(digits)||digits<1||digits>12||!values.length)return null
 const pattern=new RegExp('^\\d{1,'+digits+'}'+(precision?'(\\.\\d{1,'+precision+'})?':'')+'$')
 let sum=0
 for(const value of values){const s=value.trim();if(!pattern.test(s))return null;const [integer,fraction='']=s.split('.'),units=Number(integer)*10**precision+Number(fraction.padEnd(precision,'0')||'0');if(!Number.isSafeInteger(units)||!Number.isSafeInteger(sum+units))return null;sum+=units}
 return sum
}
