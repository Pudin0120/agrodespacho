import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  // The isolated field shell is anonymous and must never refresh auth or set cookies.
  if (request.nextUrl.pathname.startsWith('/field/')) return NextResponse.next()
  let response = NextResponse.next({request})
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return response
  const client = createServerClient(url,key,{cookies:{
    getAll: () => request.cookies.getAll(),
    setAll(items) {
      items.forEach(({name,value}) => request.cookies.set(name,value))
      const previousCookies = response.cookies.getAll()
      response = NextResponse.next({request})
      previousCookies.forEach(cookie => response.cookies.set(cookie))
      items.forEach(({name,value,options}) => response.cookies.set(name,value,options))
    }
  }})
  await client.auth.getClaims()
  // A personalized response must not be cached by shared infrastructure.
  response.headers.set('Cache-Control','private, no-store, max-age=0')
  return response
}
export const config = {matcher:['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)']}
