/** Deterministic change detector for local configuration data. Never authenticates input. */
export function digest(data: unknown) {
  const ordered=JSON.stringify(data,(_,v:unknown)=>v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)) : v)
  let a=2166136261,b=5381
  for(let i=0;i<ordered.length;i++){
    const k=ordered.charCodeAt(i)
    a=Math.imul(a^k,16777619)
    b=Math.imul(b,33)^k
  }
  return [a,b].map(x=>(x>>>0).toString(16).padStart(8,'0')).join('')
}
