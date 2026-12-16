import {useId} from 'react';
/** Local vector brand mark; no remote assets or customer identity. */
export default function SmartVyaparLogo({className='',size=64}:{className?:string;size?:number}){
 const gradient=useId();
 return <svg className={className} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
 <defs><linearGradient id={gradient} x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stopColor="#2563EB"/><stop offset="100%" stopColor="#142B65"/></linearGradient></defs>
 <rect width="100" height="100" rx="24" fill={'url(#'+gradient+')'}/>
 <path d="M47 25 H31 Q20 25 20 37 Q20 48 32 48 H36 Q48 48 48 60 Q48 73 35 73 H20" stroke="#FFFFFF" strokeWidth="9" fill="none" strokeLinecap="round"/>
 <path d="M53 40 L66 73 L82 29" stroke="#FFFFFF" strokeWidth="9" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
 <path d="M69 30 L82 29 L85 43" stroke="#93C5FD" strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
 </svg>;
}
