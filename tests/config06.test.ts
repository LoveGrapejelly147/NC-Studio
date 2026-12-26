import {it,expect} from 'vitest'
import {readdirSync} from 'node:fs'
import {controlConfig,machineConfig} from './helpers/configs'
import {digest} from '../src/core/compat/digest'
import {scan} from '../src/core/compat/scan'
import baseline from '../src/core/compat/baseline.json'
import cases from './words06.json'
it('known V0.5 aliases match the locked profile fingerprints',()=>{
 const pins=Object.fromEntries(['controls','machines'].flatMap(kind=>readdirSync('configs/'+kind).filter(x=>x.endsWith('.json')).map(file=>{
  const id=file.slice(0,-5)
  return [kind+'/'+id,digest(kind==='controls'?controlConfig(id):machineConfig(id))]
 })))
 expect(pins).toEqual(baseline)
 expect(Object.keys(pins)).toHaveLength(25)
})
for(const {text,expected} of cases)it('source span '+text.slice(0,25),()=>{
 const words=scan(text)
 expect(words.map(w=>[w.line,w.column,w.raw,w.letter,w.value])).toEqual(expected)
 for(const w of words)expect(text.slice(w.start,w.end)).toBe(w.raw)
})
