import { describe, it, expect } from 'vitest';
import { forwardCreate, forwardingSettingsSchema, nextTaskStatus, effectiveDelayMs, forwardScope, publicTask, safeForwardingDefaults } from './forwarding';
const id='a'.repeat(24),target='b'.repeat(24),account='c'.repeat(24);
const draft={name:'Unit test task',sourceId:id,targetIds:[target],accountId:account,messageType:'Custom message',message:'Unit text',idempotencyKey:'test-task-123'};
describe('forwarding safety and task rules',()=>{
 it('accepts validated text tasks without accepting a forged status',()=>{expect(forwardCreate.parse(draft).message).toBe('Unit text');expect(()=>forwardCreate.parse({...draft,status:'completed'})).toThrow();});
 it('rejects source-as-target and duplicate destinations',()=>{expect(()=>forwardCreate.parse({...draft,targetIds:[id]})).toThrow();expect(()=>forwardCreate.parse({...draft,targetIds:[target,target]})).toThrow();});
 it('rejects empty custom text and recurring custom spam',()=>{expect(()=>forwardCreate.parse({...draft,message:''})).toThrow();expect(()=>forwardCreate.parse({...draft,automatic:true})).toThrow();});
 it('bounds source message snapshots and rejects duplicate IDs',()=>{expect(()=>forwardCreate.parse({...draft,messageType:'Recent messages',messageIds:[5,5]})).toThrow();expect(()=>forwardCreate.parse({...draft,messageIds:[1,2],messageLimit:1})).toThrow();});
 it('requires at least one second and never allows duplicate protection off',()=>{expect(()=>forwardingSettingsSchema.parse({...safeForwardingDefaults,delay:0})).toThrow();expect(()=>forwardingSettingsSchema.parse({...safeForwardingDefaults,skipDuplicates:false})).toThrow();expect(()=>forwardingSettingsSchema.parse({...safeForwardingDefaults,speed:1000})).toThrow();});
 it('does not let maximum delay fall below minimum delay',()=>{expect(()=>forwardingSettingsSchema.parse({...safeForwardingDefaults,delay:10,maxDelay:5})).toThrow();});
 it('starts drafts and pauses running tasks',()=>{expect(nextTaskStatus('draft','start')).toBe('queued');expect(nextTaskStatus('running','pause')).toBe('paused');});
 it('resumes paused tasks and stops queued tasks',()=>{expect(nextTaskStatus('paused','resume')).toBe('queued');expect(nextTaskStatus('queued','stop')).toBe('stopped');});
 it('never resumes stopped or cancelled tasks',()=>{expect(()=>nextTaskStatus('stopped','resume')).toThrow();expect(()=>nextTaskStatus('cancelled','retry')).toThrow();});
 it('respects actual provider waits and the slowest configured interval',()=>{expect(effectiveDelayMs(5,safeForwardingDefaults,3000,10,45000,1000,2000)).toBe(45000);expect(effectiveDelayMs(5,safeForwardingDefaults,15000,0,0,1000,2000)).toBe(16000);});
 it('scopes histories to the signed-in user unless verified Owner',()=>{expect(forwardScope({tgId:123,isOwner:false})).toEqual({ownerTelegramId:123});expect(forwardScope({tgId:1000000001,isOwner:true})).toEqual({});});
 it('counts provider acknowledgements, not processing as delivery',()=>{const t=publicTask({_id:id,ownerTelegramId:123,status:'running',session:'private'},{sent:3,failed:1,unknown:2,queued:4});expect(t.sent).toBe(3);expect(t.unknown).toBe(2);expect(t.progress).toBe(40);expect(JSON.stringify(t)).not.toContain('private');});
});
import { groupLimitFor, forwardingSettingsSchema as upgradeSchema, publicTask as upgradeTask, destinationTypes } from './forwarding';
import { unifyGroups, selectWithinLimit, perAccountCounts } from '../forward-targets';
describe('forwarding upgrade rules', () => {
  it('has no 50-group default: the Owner limit defaults to 1,000 and stays configurable', () => { expect(upgradeSchema.parse({}).groupLimit).toBe(1000); expect(upgradeSchema.parse({ groupLimit: 120 }).groupLimit).toBe(120); expect(() => upgradeSchema.parse({ groupLimit: 1001 })).toThrow(); });
  it('names the limit that applies', () => { expect(groupLimitFor(1000, 200).max).toBe(200); expect(groupLimitFor(50, 200).source).toContain('Owner'); expect(groupLimitFor(1000, 5000).max).toBe(1000); });
  it('keeps batch and concurrency inside safe bounds', () => { expect(upgradeSchema.parse({}).batchSize).toBe(10); expect(() => upgradeSchema.parse({ batchSize: 26 })).toThrow(); expect(() => upgradeSchema.parse({ concurrency: 6 })).toThrow(); expect(upgradeSchema.parse({ speed: 1 }).speed).toBe(1); expect(() => upgradeSchema.parse({ speed: 2 })).toThrow(); });
  it('counts pending deliveries separately from acknowledged, failed and uncertain', () => { const t = upgradeTask({ _id: 'x', status: 'running' }, { sent: 3, failed: 1, unknown: 1, queued: 4, retry: 1, claimed: 1, sending: 1 }); expect([t.sent, t.failed, t.unknown, t.pending, t.total]).toEqual([3, 1, 1, 7, 12]); });
  it('channels are destinations only when the Owner allows them', () => { expect(destinationTypes(false)).not.toContain('channel'); expect(destinationTypes(true)).toContain('channel'); const row = { id: 'd1', account_id: 'a', telegram_chat_id: '-1', title: 'C', member_count: null, username: null, type: 'channel', access_status: 'accessible', send_permission: 'allowed' as const, send_reason: '', membership: 'member', source: false, owner_role: 'member' as const, source_unverified: false, last_synced_at: null }; expect(unifyGroups([row])).toHaveLength(0); expect(unifyGroups([row], true)).toHaveLength(1); });
  it('Select All fills each sending account up to the limit and reports the rest', () => { const groups = Array.from({ length: 5 }, (_, i) => ({ chatId: `-${i}`, title: `g${i}`, type: 'group', members: null, links: [{ accountId: i < 3 ? 'a' : 'b', dialogId: `d${i}`, permission: 'allowed' as const, reason: '', membership: 'member' }] })); const r = selectWithinLimit([], groups, groups, ['a', 'b'], 2); expect(r.next.size).toBe(4); expect(r.skipped).toBe(1); expect(perAccountCounts(r.next, groups, ['a', 'b']).get('a')).toBe(2); });
});

describe('100-group selection and finite repeats', () => {
 it('selects exactly 100 eligible groups when limits allow, without selecting unverified groups', () => {
   const groups = Array.from({length:101},(_,i)=>({chatId:`-${i}`,title:`g${i}`,type:'group',members:null,links:[{accountId:'a',dialogId:i.toString(16).padStart(24,'0'),permission:i===100?'unverified' as const:'allowed' as const,reason:'',membership:'member'}]}));
   const r = selectWithinLimit([],groups,groups,['a'],100); expect(r.next.size).toBe(100);expect(r.next.has('-100')).toBe(false);
   expect(perAccountCounts(r.next,groups,['a']).get('a')).toBe(100);
   expect(forwardCreate.parse({...draft,sourceId:'',targetIds:groups.slice(0,100).map(g=>g.links[0]!.dialogId)}).targetIds).toHaveLength(100);
 });
 it('requires a finite positive integer count up to 1000 and stores the chosen count', () => {
   expect(forwardCreate.parse({...draft,sourceId:'',repeat:true,repeatCount:2}).repeatCount).toBe(2);
   for (const repeatCount of [0,-1,1.5,1001,Infinity]) expect(()=>forwardCreate.parse({...draft,sourceId:'',repeat:true,repeatCount})).toThrow();
 });
});
