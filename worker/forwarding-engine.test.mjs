import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { Query } from 'mingo';
import { forwardingEngine } from './forwarding-engine.mjs';
import { recoveryState, providerFailure, acknowledgementIds, nextSendTime } from './forwarding-core.mjs';
const ids={task:'a'.repeat(24),account:'c'.repeat(24)};
// MongoDB-driver and Telegram adapters below are test-only contracts, not live forwarding certification.
function fixture(options={}){
 let clock=1800000000000;
 const task={_id:new ObjectId(ids.task),schemaVersion:2,ownerTelegramId:123,name:'Worker test contract',sourceChatId:'-100111',targetChatIds:['-100222'],accountIds:[ids.account],messageType:'Custom message',customText:'Unit text',messageLimit:1,delaySec:5,includeMedia:true,automatic:false,prepared:false,status:'queued',nextAttemptAt:new Date(clock),createdAt:new Date(clock),...options.task};
 const account={_id:new ObjectId(ids.account),user_id:123,min_interval_ms:3000,enabled:true,forwarding_enabled:true,account_status:'active',connection_status:'connected',lease_owner:'unit-lease',lease_until:new Date(clock+60000)};
 const data={forwarding_tasks:[task],forwarding_queue:[],forwarding_logs:[],forwarding_settings:[{key:'global',values:{enabled:true,delay:5,maxDelay:86400,speed:1,groupLimit:50,messageLimit:100,autoForward:true,media:true,autoRetry:true,maxRetries:3,stopOnError:true,...options.settings}}],users:[{telegram_id:123,account_status:'active',subscription_id:'free'}],user_authorizations:[{user_id:123,status:options.authStatus??'approved'}],plans:[{code:'free',active:true,limits:{groups:10},features:['Scheduler / Auto Forward']},{code:'pro',active:true,limits:{groups:100},features:['Scheduler / Auto Forward']}],telegram_accounts:[account],system_logs:[]};
 const match=(doc,filter)=>new Query(filter).test(doc);
 const apply=(doc,update)=>{for(const[k,v]of Object.entries(update.$set??{}))doc[k]=v;for(const k of Object.keys(update.$unset??{}))delete doc[k];for(const[k,v]of Object.entries(update.$inc??{}))doc[k]=(doc[k]??0)+v;};
 const db={client:{startSession:()=>({withTransaction:fn=>fn(),endSession:async()=>{}})},collection(name){data[name]??=[];const col=data[name];return{
 findOne:async(filter={})=>{const d=col.find(d=>match(d,filter));return d?{...d}:null;},
 find(filter={}){let found=col.filter(d=>match(d,filter));const chain={sort(order){const[k,dir]=Object.entries(order)[0];found.sort((a,b)=>(a[k]>b[k]?1:a[k]<b[k]?-1:0)*dir);return chain;},limit(n){found=found.slice(0,n);return chain;},toArray:async()=>found.map(d=>({...d}))};return chain;},
 countDocuments:async(filter={})=>col.filter(d=>match(d,filter)).length,
 findOneAndUpdate:async(filter,update)=>{const d=col.find(d=>match(d,filter));if(!d)return null;apply(d,update);return{...d};},
 updateOne:async(filter,update,opts={})=>{const d=col.find(d=>match(d,filter));if(!d){if(opts.upsert&&update.$setOnInsert)col.push({...update.$setOnInsert});return{matchedCount:0,modifiedCount:0};}apply(d,update);return{matchedCount:1,modifiedCount:1};},
 insertOne:async(doc)=>{col.push({...doc,_id:doc._id??new ObjectId()});return{acknowledged:true};},
 bulkWrite:async(ops)=>{for(const op of ops){if(!col.some(d=>match(d,op.updateOne.filter)))col.push({...op.updateOne.update.$setOnInsert});}return{acknowledged:true};},
 };}};
 let calls=0,sourceReads=0,opens=0,closes=0;
 const adapters={taskAccount:async()=>{opens++;return{id:ids.account,lease:'unit-lease',account,close:async()=>{closes++;}};},permittedChat:async()=>({delay_sec:0}),sourceMessages:async()=>{sourceReads++;return[101];},sendAccountMessage:async(db,context,t,chat,message,opts)=>{if(options.before)await options.before({data,db});await opts.beforeSubmit();calls++;if(options.error)throw options.error;return{messageIds:[501],interval:3000};},...options.adapters};
 const engine=forwardingEngine(db,{workerId:'unit-worker',tg:async()=>({ok:true}),clock:()=>clock,stopping:()=>Boolean(options.stopping?.()),adapters});
 const engineFor=id=>forwardingEngine(db,{workerId:id,tg:async()=>({ok:true}),clock:()=>clock,adapters});
 return{db,data,engine,engineFor,get opens(){return opens;},get closes(){return closes;},get calls(){return calls;},get sourceReads(){return sourceReads;},advance:n=>{clock+=n;account.lease_until=new Date(clock+60000);},clock:()=>clock};
}
test('acknowledged messages alone commit sent status and logs',async()=>{const f=fixture();await f.engine.tick();assert.equal(f.calls,1);assert.equal(f.data.forwarding_queue[0].status,'sent');assert.deepEqual(f.data.forwarding_queue[0].sentMessageIds,[501]);assert.equal(f.data.forwarding_tasks[0].status,'completed');assert.equal(f.data.forwarding_logs.some(l=>l.message==='Telegram acknowledged message'),true);});
test('future scheduled tasks are not claimed until their due time',async()=>{const f=fixture({task:{status:'scheduled',nextAttemptAt:new Date(1800000060000)}});assert.equal(await f.engine.claimTask(),null);f.advance(60000);assert.equal((await f.engine.claimTask()).status,'running');});
test('task locking prevents a second claim',async()=>{const f=fixture();assert.ok(await f.engine.claimTask());assert.equal(await f.engine.claimTask(),null);});
test('completed jobs remain deduplicated after restart/recovery',async()=>{const f=fixture();await f.engine.tick();await f.engine.recover();await f.engine.tick();assert.equal(f.calls,1);assert.equal(f.data.forwarding_queue.length,1);});
test('restart recovers unsent claims but pauses uncertain submissions',async()=>{const f=fixture();f.data.forwarding_queue.push({_id:new ObjectId(),taskId:ids.task,ownerTelegramId:123,status:'claimed',leaseUntil:new Date(0)},{_id:new ObjectId(),taskId:ids.task,ownerTelegramId:123,status:'sending',leaseUntil:new Date(0)});await f.engine.recover();assert.equal(f.data.forwarding_queue[0].status,'queued');assert.equal(f.data.forwarding_queue[1].status,'unknown');assert.equal(f.data.forwarding_tasks[0].status,'paused');assert.equal(f.calls,0);});
test('FloodWait persists the exact provider timestamp without claiming a send',async()=>{const f=fixture({error:{seconds:37,errorMessage:'FLOOD_WAIT_37'}});await f.engine.tick();assert.equal(f.data.forwarding_queue[0].status,'retry');assert.equal(f.data.forwarding_queue[0].nextAttemptAt.getTime(),f.clock()+37000);assert.equal(f.data.forwarding_queue[0].sentMessageIds,undefined);});
test('unknown network outcomes are paused and never automatically resent',async()=>{const f=fixture({error:new Error('Connection interrupted')});await f.engine.tick();await f.engine.tick();assert.equal(f.calls,1);assert.equal(f.data.forwarding_queue[0].status,'unknown');assert.equal(f.data.forwarding_tasks[0].status,'paused');});
test('pause before provider submission preserves unsent work',async()=>{const f=fixture({before:async({data})=>{data.forwarding_tasks[0].status='paused';}});await f.engine.tick();assert.equal(f.calls,0);assert.equal(f.data.forwarding_queue[0].status,'queued');assert.equal(f.data.forwarding_tasks[0].status,'paused');});
test('stop before submission cancels the job without sending',async()=>{const f=fixture({before:async({data})=>{data.forwarding_tasks[0].status='stopped';}});await f.engine.tick();assert.equal(f.calls,0);assert.equal(f.data.forwarding_queue[0].status,'cancelled');});
test('Owner disabling forwarding pauses work before any Telegram send',async()=>{const f=fixture({settings:{enabled:false}});await f.engine.tick();assert.equal(f.calls,0);assert.equal(f.data.forwarding_tasks[0].status,'paused');});
test('revoked user authorization pauses work before any Telegram send',async()=>{const f=fixture({authStatus:'revoked'});await f.engine.tick();assert.equal(f.calls,0);assert.equal(f.data.forwarding_tasks[0].status,'paused');assert.match(f.data.forwarding_tasks[0].lastError,/revoked/);});
test('graceful shutdown refuses new task claims',async()=>{const f=fixture({stopping:()=>true});assert.equal(await f.engine.claimTask(),null);assert.equal(f.calls,0);});
test('prepared source snapshot is reused and queue upserts remain unique',async()=>{const f=fixture({task:{messageType:'Recent messages',pendingSourceIds:[101],pendingSourceCursor:101}});await f.engine.tick();assert.equal(f.sourceReads,0);assert.equal(f.data.forwarding_queue.length,1);assert.equal(f.data.forwarding_tasks[0].lastSourceMessageId,101);});
test('recovery rules do not turn sent or unknown jobs into unsent jobs',()=>{assert.equal(recoveryState('sent'),'sent');assert.equal(recoveryState('unknown'),'unknown');});
test('provider acknowledgement parser requires a matching random ID',()=>{assert.deepEqual(acknowledgementIds({updates:[{className:'UpdateMessageID',randomId:'10',id:22}]},'10'),[22]);assert.deepEqual(acknowledgementIds({updates:[{className:'UpdateMessageID',randomId:'11',id:22}]},'10'),[]);assert.deepEqual(acknowledgementIds({ok:true},'10'),[]);});
test('retry policy is bounded and provider waits are never shortened',()=>{assert.equal(providerFailure(new Error('preflight'),false,4,{autoRetry:true,maxRetries:3,stopOnError:true}).status,'failed');assert.equal(providerFailure({seconds:51},true,100,{autoRetry:false,maxRetries:0}).waitMs,51000);});
test('delay combines provider, account, group and requested ceilings',()=>{assert.equal(nextSendTime({now:1000,taskDelay:5,minDelay:2,speed:1,accountInterval:9000,groupDelay:3,lastAttemptAt:1000,floodUntil:50000}),50000);});

test('source preparation FloodWait stays queued until provider wait elapses',async()=>{const f=fixture({task:{messageType:'Recent messages'},adapters:{sourceMessages:async()=>{throw{seconds:41};}}});await f.engine.tick();assert.equal(f.data.forwarding_tasks[0].status,'queued');assert.equal(f.data.forwarding_tasks[0].nextAttemptAt.getTime(),f.clock()+41000);assert.equal(f.calls,0);});
test('source preflight retries stop at the configured limit',async()=>{const f=fixture({task:{messageType:'Recent messages',prepareAttempts:3},adapters:{sourceMessages:async()=>{throw new Error('Read failure');}}});await f.engine.tick();assert.equal(f.data.forwarding_tasks[0].status,'paused');assert.equal(f.calls,0);});
test('submitted RPC failures without an explicit rejection remain uncertain',()=>{assert.equal(providerFailure({errorMessage:'RPC_CALL_FAIL'},true,1,{maxRetries:3,autoRetry:true}).status,'unknown');});

test('queue cannot send to a destination absent from the saved task',async()=>{
 const f=fixture({task:{prepared:true}});
 f.data.forwarding_queue.push({_id:new ObjectId(),taskId:ids.task,ownerTelegramId:123,accountId:ids.account,targetChatId:'-100999',sourceMessageId:0,status:'queued',nextAttemptAt:new Date(f.clock())});
 await f.engine.tick();assert.equal(f.calls,0);assert.notEqual(f.data.forwarding_queue[0].status,'sent');
});
test('queue cannot use a different authorized account than the saved task',async()=>{
 const f=fixture({task:{prepared:true}});
 f.data.forwarding_queue.push({_id:new ObjectId(),taskId:ids.task,ownerTelegramId:123,accountId:'e'.repeat(24),targetChatId:'-100222',sourceMessageId:0,status:'queued',nextAttemptAt:new Date(f.clock())});
 await f.engine.tick();assert.equal(f.calls,0);assert.notEqual(f.data.forwarding_queue[0].status,'sent');
});

test('repeat text tasks queue the next round per group only after Telegram acknowledges and stop on Stop',async()=>{
 const f=fixture({task:{repeat:true,repeatEverySec:10,sourceChatId:'',targetChatIds:['-100222','-100333'],delaySec:5}});
 await f.engine.tick();assert.equal(f.calls,1);
 const next=f.data.forwarding_queue.find(j=>j.sourceMessageKey==='custom:1');assert.ok(next);assert.equal(next.targetChatId,'-100222');assert.equal(next.nextAttemptAt.getTime(),f.clock()+10000);
 f.advance(5000);await f.engine.tick();assert.equal(f.calls,2);assert.equal(f.data.forwarding_queue.filter(j=>j.status==='sent').map(j=>j.targetChatId).join(),'-100222,-100333');
 f.data.forwarding_tasks[0].status='stopped';f.advance(5000);await f.engine.tick();assert.equal(f.calls,2);
});
test('failed repeat sends do not queue another round',async()=>{const f=fixture({task:{repeat:true,sourceChatId:''},error:{errorMessage:'CHAT_WRITE_FORBIDDEN'}});await f.engine.tick();assert.equal(f.data.forwarding_queue.some(j=>j.sourceMessageKey==='custom:1'),false);});

// Batch contract: one account session serves several sends, every interval is waited out, and controls end the batch.
const three={task:{targetChatIds:['-100222','-100333','-100444'],sourceChatId:''}};
test('a batch reuses one account session, waits the required interval between sends and stops at batchSize',async()=>{const f=fixture({...three,settings:{batchSize:2}});const waits=[];const task=await f.engine.claimTask();await f.engine.run(task,{sleep:async ms=>{waits.push(ms);f.advance(ms);}});assert.equal(f.calls,2);assert.equal(f.opens,1);assert.equal(f.closes,1);assert.equal(waits.every(ms=>ms>=5000),true);assert.equal(f.data.forwarding_queue.filter(j=>j.status==='sent').length,2);assert.equal(f.data.forwarding_queue.filter(j=>j.status==='queued').length,1);assert.equal(f.data.forwarding_tasks[0].lockedBy,undefined);});
test('a batch never sends two messages without waiting, even when sleep returns early',async()=>{const f=fixture({...three,settings:{batchSize:5}});const task=await f.engine.claimTask();await f.engine.run(task,{sleep:async()=>{}});assert.equal(f.calls,1);assert.equal(f.data.forwarding_queue.filter(j=>j.status==='sent').length,1);});
test('pausing during a batch stops further sends and releases the session',async()=>{const f=fixture({...three,settings:{batchSize:5}});const task=await f.engine.claimTask();await f.engine.run(task,{sleep:async ms=>{f.advance(ms);f.data.forwarding_tasks[0].status='paused';}});assert.equal(f.calls,1);assert.equal(f.closes,1);assert.equal(f.data.forwarding_queue.filter(j=>j.status==='queued').length,2);});
test('a FloodWait ends the batch and schedules the retry after the full wait',async()=>{const f=fixture({...three,settings:{batchSize:5},error:Object.assign(new Error('FLOOD_WAIT_120'),{seconds:120,errorMessage:'FLOOD_WAIT_120'})});const start=f.clock();const task=await f.engine.claimTask();await f.engine.run(task,{sleep:async ms=>f.advance(ms)});assert.equal(f.calls,1);assert.equal(f.data.forwarding_queue.filter(j=>j.status==='sent').length,0);assert.equal(new Date(f.data.forwarding_tasks[0].nextAttemptAt).getTime()>=start+120000,true);});
test('an uncertain submission pauses the batch and is never resent',async()=>{const f=fixture({...three,settings:{batchSize:5},error:new Error('socket closed')});const task=await f.engine.claimTask();await f.engine.run(task,{sleep:async ms=>f.advance(ms)});assert.equal(f.calls,1);assert.equal(f.data.forwarding_queue.filter(j=>j.status==='unknown').length,1);assert.equal(f.data.forwarding_tasks[0].status,'paused');});

// Background persistence contracts: nothing below involves a browser or the Mini App; state lives only in the (stand-in) MongoDB collections.
const sentTo=f=>f.data.forwarding_queue.filter(j=>j.status==='sent').map(j=>j.targetChatId).sort().join();
const spin=async(f,engine,rounds=6)=>{for(let i=0;i<rounds;i++){await engine.tick();f.advance(5000);}};
test('a new Worker process finishes a half-done task from MongoDB and never resends a delivered group',async()=>{
 const f=fixture({...three});await f.engine.tick();assert.equal(f.calls,1);
 // The first Worker dies holding the task lock; no client is connected at any point.
 Object.assign(f.data.forwarding_tasks[0],{status:'running',lockedBy:'dead-worker',lockedUntil:new Date(f.clock()+60000)});
 const next=f.engineFor('worker-after-restart');assert.equal(await next.claimTask(),null);
 f.advance(61000);await spin(f,next);
 assert.equal(f.calls,3);assert.equal(sentTo(f),'-100222,-100333,-100444');assert.equal(f.data.forwarding_tasks[0].status,'completed');
 await spin(f,f.engineFor('third-worker'),3);assert.equal(f.calls,3);assert.equal(f.data.forwarding_queue.length,3);
});
test('a recurring task continues its rounds after a Worker restart without repeating a confirmed round',async()=>{
 const f=fixture({task:{repeat:true,repeatEverySec:10,sourceChatId:''}});await f.engine.tick();assert.equal(f.calls,1);
 const next=f.engineFor('worker-after-restart');f.advance(10000);await next.tick();assert.equal(f.calls,2);
 const keys=f.data.forwarding_queue.map(j=>j.sourceMessageKey);assert.equal(new Set(keys).size,keys.length);
 assert.deepEqual(f.data.forwarding_queue.filter(j=>j.status==='sent').map(j=>j.sourceMessageKey).sort(),['custom','custom:1']);
});
test('a submission interrupted by a restart stays uncertain and is not sent again by the next Worker',async()=>{
 const f=fixture({task:{prepared:true}});
 f.data.forwarding_queue.push({_id:new ObjectId(),taskId:ids.task,ownerTelegramId:123,accountId:ids.account,targetChatId:'-100222',sourceMessageId:0,sourceMessageKey:'custom',status:'sending',leaseOwner:'dead',leaseUntil:new Date(0),nextAttemptAt:new Date(0)});
 const next=f.engineFor('worker-after-restart');await spin(f,next,3);
 assert.equal(f.calls,0);assert.equal(f.data.forwarding_queue[0].status,'unknown');assert.equal(f.data.forwarding_tasks[0].status,'paused');
});
test('subscription expiry stops the task before any send and names the reason',async()=>{
 const f=fixture();Object.assign(f.data.users[0],{subscription_id:'pro',subscription_expires_at:new Date(f.clock()-1000)});
 await f.engine.tick();assert.equal(f.calls,0);assert.equal(f.data.forwarding_tasks[0].status,'paused');assert.match(f.data.forwarding_tasks[0].lastError,/Subscription expired/);
});
test('expiry in the middle of a task keeps the destination pending, and it is delivered once after renewal and Resume',async()=>{
 let expire=true;
 const f=fixture({before:async({data})=>{if(expire)data.users[0].subscription_expires_at=new Date(1800000000000-1);}});
 Object.assign(f.data.users[0],{subscription_id:'pro',subscription_expires_at:new Date(f.clock()+3600000)});
 await f.engine.tick();
 assert.equal(f.calls,0);assert.equal(f.data.forwarding_tasks[0].status,'paused');assert.equal(f.data.forwarding_queue[0].status,'queued');assert.equal(f.data.forwarding_queue[0].attempts,0);
 await spin(f,f.engine,2);assert.equal(f.calls,0);
 expire=false;f.data.users[0].subscription_expires_at=new Date(f.clock()+86400000);f.data.forwarding_tasks[0].status='queued';
 await f.engine.tick();assert.equal(f.calls,1);assert.equal(f.data.forwarding_queue[0].status,'sent');assert.equal(f.data.forwarding_queue.length,1);
});
test('a task created under a paid plan stops once its owner is back on the free plan',async()=>{
 const f=fixture({task:{planCode:'pro'}});await f.engine.tick();
 assert.equal(f.calls,0);assert.equal(f.data.forwarding_tasks[0].status,'paused');assert.match(f.data.forwarding_tasks[0].lastError,/Subscription expired/);
});
test('the Owner disabling the account stops the task without failing or sending the remaining groups',async()=>{
 const f=fixture({...three});await f.engine.tick();assert.equal(f.calls,1);
 f.data.telegram_accounts[0].owner_enabled=false;f.advance(5000);await spin(f,f.engine,3);
 assert.equal(f.calls,1);assert.equal(f.data.forwarding_tasks[0].status,'paused');assert.match(f.data.forwarding_tasks[0].lastError,/disabled/);
 assert.equal(f.data.forwarding_queue.filter(j=>j.status==='queued').length,2);assert.equal(f.data.forwarding_queue.some(j=>j.status==='failed'),false);
});
test('authorization revoked while a send is being prepared stops the task and keeps the destination pending',async()=>{
 const f=fixture({before:async({data})=>{data.user_authorizations[0].status='revoked';}});await f.engine.tick();
 assert.equal(f.calls,0);assert.equal(f.data.forwarding_tasks[0].status,'paused');assert.match(f.data.forwarding_tasks[0].lastError,/revoked/);assert.equal(f.data.forwarding_queue[0].status,'queued');
});
test('a reached daily limit waits for the next day instead of failing destinations or retrying early',async()=>{
 const until=1800000000000+7200000;
 const f=fixture({...three,adapters:{sendAccountMessage:async()=>{throw Object.assign(new Error('Account daily sending limit reached; continues automatically after 00:00 UTC'),{limitUntil:until});}}});
 await f.engine.tick();
 const t=f.data.forwarding_tasks[0];assert.equal(t.status,'queued');assert.equal(new Date(t.nextAttemptAt).getTime(),until);assert.match(t.lastError,/daily sending limit/);
 assert.equal(f.data.forwarding_queue.some(j=>['failed','retry'].includes(j.status)),false);assert.equal(f.data.forwarding_queue.every(j=>j.attempts===0),true);
 f.advance(3600000);assert.equal(await f.engine.claimTask(),null);
});
test('Stop during a batch ends sending at once; delivered groups stay delivered and nothing else is sent',async()=>{
 const f=fixture({...three,settings:{batchSize:5}});const task=await f.engine.claimTask();
 await f.engine.run(task,{sleep:async ms=>{f.advance(ms);f.data.forwarding_tasks[0].status='stopped';}});
 await spin(f,f.engine,3);await spin(f,f.engineFor('worker-after-restart'),3);
 assert.equal(f.calls,1);assert.equal(sentTo(f),'-100222');assert.equal(f.data.forwarding_tasks[0].status,'stopped');
});

test('one rejected group fails separately while remaining authorized groups are sent once', async () => {
 let attempts = [];
 const f = fixture({ ...three, adapters: { sendAccountMessage: async (db, context, task, chat, message, opts) => {
   await opts.beforeSubmit(); attempts.push(chat);
   if (chat === '-100222') throw { code: 403, errorMessage: 'CHAT_WRITE_FORBIDDEN' };
   return { messageIds: [502], note: 'Inline buttons kept', interval: 3000 };
 } } });
 await spin(f, f.engine, 10);
 assert.deepEqual(attempts, ['-100222', '-100333', '-100444']);
 assert.equal(f.data.forwarding_queue.filter(j => j.status === 'failed').length, 1);
 assert.equal(f.data.forwarding_queue.filter(j => j.status === 'sent').length, 2);
 assert.equal(f.data.forwarding_queue.filter(j => j.status === 'sent').every(j => j.note === 'Inline buttons kept'), true);
 assert.equal(f.data.forwarding_tasks[0].status, 'failed');
 await spin(f, f.engineFor('next-worker'), 3); assert.equal(attempts.length, 3);
});
test('a finite repeat ends after the configured sends per group and stays completed after restart', async () => {
 const f = fixture({task:{repeat:true,repeatCount:2,repeatEverySec:10,sourceChatId:'',targetChatIds:['-100222','-100333']}});
 await spin(f,f.engine,15); assert.equal(f.calls,4);
 assert.equal(f.data.forwarding_queue.length,4); assert.equal(f.data.forwarding_tasks[0].status,'completed');
 await spin(f,f.engineFor('after-restart'),5); assert.equal(f.calls,4);
});
test('a repeat count of one is exactly one pass', async () => {
 const f = fixture({task:{repeat:true,repeatCount:1,sourceChatId:''}});await spin(f,f.engine,5);
 assert.equal(f.calls,1);assert.equal(f.data.forwarding_queue.length,1);assert.equal(f.data.forwarding_tasks[0].status,'completed');
});
