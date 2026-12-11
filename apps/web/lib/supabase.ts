import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

export async function supabase(options:{writeCookies?:boolean}={}) {
  const jar = await cookies()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) throw new Error('Configura la URL y la clave publicable de Supabase.')
  return createServerClient(url, key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (items) => {
        try { items.forEach(({name,value,options}) => jar.set(name,value,options)) }
        catch(error) { if(options.writeCookies)throw error /* Server Components are read-only; proxy refreshes sessions. */ }
      }
    }
  })
}
