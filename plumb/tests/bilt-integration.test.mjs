import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { localStore } from '../server/account.mjs'
import { seal, unseal, digest } from '../server/bilt-state.mjs'
import { quoteProduct, readQuote } from '../server/checkout-quotes.mjs'
import { hostedStatus } from '../server/hosted.mjs'
import { member } from '../server/member.mjs'
function setup(t) {
  for (const [key,value] of Object.entries({ BILT_SESSION_SECRET:'test-encryption-key-at-least-32-characters', BILT_CHECKOUT_CLIENT_ID:randomUUID(), BILT_CHECKOUT_CLIENT_SECRET:'test-only' })) {
    const old=process.env[key]; process.env[key]=value
    t.after(()=>old===undefined?delete process.env[key]:process.env[key]=old)
  }
  const dir=mkdtempSync(join(tmpdir(),'inlay-bilt-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return localStore(dir)
}
test('quotes enforce ownership, expiry and signed price; tokens encrypted with integrity',t=>{
  setup(t);const user={id:'one'}, product={id:'sku',name:'Twin bed',price:119,sku:'123'}
  const signed=quoteProduct(product,user).checkoutQuote
  assert.equal(readQuote(signed,user).price,119)
  assert.equal(readQuote(signed,{id:'two'}),null)
  assert.equal(readQuote(signed+'x',user),null)
  assert.equal(readQuote(quoteProduct(product,user,Date.now()-86400001).checkoutQuote,user),null)
  const encrypted=seal({accessToken:'private-token'})
  assert.ok(!encrypted.includes('private-token'));assert.equal(unseal(encrypted).accessToken,'private-token')
  assert.equal(unseal(encrypted.slice(0,-8)+'AAAAAAAA'),null)
})
test('checkout status is owner-bound and provider amounts must match; redirect is not proof',async t=>{
  const store=setup(t), attempt=randomUUID(),sessionId=randomUUID(),user={id:'one'}
  await store.setJSON('checkout-'+digest('one:'+attempt),{sessionId,orderId:'order',lineItems:[{title:'Twin bed',quantity:2,unitPriceCents:11900,amountCents:23800}]})
  let amount=23800,status='OPEN'
  t.mock.method(globalThis,'fetch',async url=>url.endsWith('/token')?Response.json({access_token:'fixture',expires_in:900}):Response.json({data:{sessionId,orderId:'order',status,amounts:{currency:'USD',subtotalCents:amount}}}))
  await assert.rejects(hostedStatus({id:'two'},attempt,null,store),e=>e.status===404)
  const result=await hostedStatus(user,attempt,null,store);assert.equal(result.status,'OPEN');assert.equal(result.lines[0].quantity,2)
  amount=1;await assert.rejects(hostedStatus(user,attempt,null,store),e=>e.status===502)
  amount=23800;status='COMPLETED';assert.equal((await hostedStatus(user,attempt,null,store)).status,'COMPLETED')
})
test('Member pairing requires same signed-in user, consumes ticket once and calls only advertised reads',async t=>{
  const store=setup(t),user={id:'member-one'},req=(path,method='GET',body)=>new Request('http://localhost:5184/api/member/'+path,{method,...(body?{body:JSON.stringify(body)}:{})})
  const calls=[]
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    assert.equal(url,'https://mcp.bilt.com/mcp');const body=JSON.parse(init.body);calls.push(body)
    if(body.method==='notifications/initialized')return new Response(null,{status:202})
    const result=body.method==='initialize'?{protocolVersion:'2025-03-26'}:body.method==='tools/list'?{tools:[{name:'freeze_card'},{name:'get_points_balance',inputSchema:{}},{name:'get_offers',inputSchema:{}}]}:body.params.name==='get_points_balance'?{structuredContent:{pointsBalance:456}}:{structuredContent:{offers:[{title:'An actual offer'}]}}
    return Response.json({jsonrpc:'2.0',id:body.id,result})
  })
  const connect=await (await member(req('connect','POST'),user,store)).json(),pair=new URL(connect.url).searchParams.get('pair')
  const {finish}=await (await member(req('complete','POST',{pair,accessToken:'private-access',expiresIn:900}),null,store)).json()
  await assert.rejects(member(req('finish?ticket='+finish),{id:'other'},store),e=>e.status===409)
  await member(req('finish?ticket='+finish),user,store)
  await assert.rejects(member(req('finish?ticket='+finish),user,store),e=>e.status===409)
  await assert.rejects(member(req('complete','POST',{pair,accessToken:'private-access'}),null,store),e=>e.status===409)
  const benefits=await (await member(req('benefits'),user,store)).json();assert.equal(benefits.points.balance,456);assert.equal(benefits.offers.length,1)
  assert.deepEqual(calls.filter(x=>x.method==='tools/call').map(x=>x.params.name),['get_points_balance','get_offers'])
  const stored=await store.get('member-'+digest(user.id));assert.ok(!JSON.stringify(stored).includes('private-access'))
})
