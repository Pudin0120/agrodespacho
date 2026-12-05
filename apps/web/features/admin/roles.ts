export const roles=[['owner','Propietario'],['admin','Administrador'],['commercial','Comercial'],['logistics','Logística'],['accountant','Contabilidad'],['viewer','Consulta']] as const
export const roleLabel=(r:string)=>roles.find(x=>x[0]===r)?.[1]??r
