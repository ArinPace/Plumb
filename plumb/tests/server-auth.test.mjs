import test from 'node:test'
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { requireUser } from '../server/account.mjs'

test('Netlify Server authenticates with its request-local cookie and site URL when Function globals are absent',async t=>{
  const key=Symbol.for('@netlify/functions/request-context-store'),old=globalThis[key], priorUrl=process.env.URL
  delete process.env.URL
  const storage=new AsyncLocalStorage();globalThis[key]=storage
  t.after(()=>{globalThis[key]=old;if(priorUrl!==undefined)process.env.URL=priorUrl})
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    assert.equal(String(url),'https://plumb-0zde.netlify.app/.netlify/identity/user')
    assert.equal(init.headers.Authorization,'Bearer eyJ.test.signature')
    return Response.json({id:'verified-member',email:'private@example.test',confirmed_at:'2026-12-01'})
  })
  await storage.run({context:{site:{url:'https://plumb-0zde.netlify.app'},cookies:{get:name=>name==='nf_jwt'?'eyJ.test.signature':null}}},async()=>{
    const user=await requireUser(new Request('https://plumb-0zde.netlify.app/api/member/status'))
    assert.equal(user.email,'private@example.test')
  })
  await storage.run({context:{site:{url:'https://plumb-0zde.netlify.app'},cookies:{get:()=>null}}},async()=>{
    const user=await requireUser(new Request('https://plumb-0zde.netlify.app/api/member/status',{headers:{Authorization:'Bearer eyJ.test.signature'}}))
    assert.equal(user.email,'private@example.test')
  })
})
