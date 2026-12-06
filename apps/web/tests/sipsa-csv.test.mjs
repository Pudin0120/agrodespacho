import test from 'node:test'
import assert from 'node:assert/strict'
import {headers,parseSipsaCsv} from '../features/sipsa/csv.mjs'
const header=headers.join(';')+'\n'
test('preserves codes, decimals, semicolons and escaped quotations',()=>{
 const rows=parseSipsaCsv('\ufeff'+header+'0001;"Papa; ""especial""";001;Tunja;2026-01-02;1000;2000;1234.12345678901234567890\r\n')
 assert.deepEqual(rows,[{product_code:'0001',product_name:'Papa; "especial"',market_code:'001',market_name:'Tunja',price_date:'2026-01-02',min_cop_kg:'1000',max_cop_kg:'2000',avg_cop_kg:'1234.12345678901234567890'}])
})
test('accepts absent range but rejects malformed CSV and incomplete range',()=>{
 assert.equal(parseSipsaCsv(header+'A;Papa;B;Tunja;2026-01-02;;;1234')[0].min_cop_kg,null)
 for(const row of ['A;Papa;B;Tunja;2026-01-02;1000;;1234','A;Papa;B;Tunja;2026-01-02;;;1,234','A;"Papa;B;Tunja;2026-01-02;;;1234','A;Papa;B;Tunja;2026-01-02;;;1e3','A;Papa;B;Tunja;2026-01-02;;;1234;extra'])assert.throws(()=>parseSipsaCsv(header+row))
 assert.throws(()=>parseSipsaCsv(header+'A;Papa;B;Tunja;2026-01-02;;;1234\n'.repeat(251)))
})
