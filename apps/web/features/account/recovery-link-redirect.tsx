'use client'
import {useEffect} from 'react'

// The dashboard may issue a default recovery email targeting Site URL (/).
// Move only an explicit recovery fragment to the dedicated form; never log it,
// place it in a query string or establish an ERP session here.
export function RecoveryLinkRedirect(){
 useEffect(()=>{
  function inspect(){
   if(window.location.pathname!=='/')return
   const hash=new URLSearchParams(window.location.hash.slice(1))
   if(hash.get('type')==='recovery'||(hash.has('error_code')&&hash.has('error'))){
    window.location.replace('/recover'+window.location.hash)
   }
  }
  inspect()
  window.addEventListener('hashchange',inspect)
  return ()=>window.removeEventListener('hashchange',inspect)
 },[])
 return null
}
