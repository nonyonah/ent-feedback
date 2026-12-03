import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PgDialect,getTableConfig} from 'drizzle-orm/pg-core';
import type {SQL} from 'drizzle-orm';
import type {Queryable} from '../src/server/db/client';
import type {FeedbackActor} from '../src/server/feedback-access';
import {lensReplays,lensSettings} from '../src/server/db/schema';
import {publicLensConfig,lensSettingsInput} from '../src/server/lens/config';
import {canLinkLensReplay,linkLensReplay} from '../src/server/lens/replays';
import {lensFingerprint,lensSubmission,lensVisitorLabel} from '../src/server/lens/reports';

const now=new Date('2026-12-03T00:00:00Z');
const settings={enabled:true,screenshotEnabled:true,consoleEnabled:true,networkEnabled:true,replayEnabled:false,maskSelectors:['[data-private]'],secret:'never-public'};
const actor={user:null,guestId:'guest-a',token:'token-a'} satisfies FeedbackActor;
const pending={workspaceId:'workspace-a',status:'pending',expiresAt:new Date(now.getTime()+86400000),createdAt:now,uploadedByUserId:null,guestActorId:'guest-a'};

test('public Lens config has exactly the allowlisted keys and fails closed',()=>{
  assert.deepEqual(Object.keys(publicLensConfig(true,settings)).sort(),['lens','screenshot','console','network','replay','mask_selectors'].sort());
  assert.deepEqual(publicLensConfig(false,settings),{lens:false,screenshot:false,console:false,network:false,replay:false,mask_selectors:[]});
  assert.deepEqual(publicLensConfig(true),publicLensConfig(false));
  assert.deepEqual(publicLensConfig(true,{...settings,enabled:false}),publicLensConfig(false));
  assert.equal(publicLensConfig(true,settings).replay,false);
  assert.equal(publicLensConfig(true,{...settings,replayEnabled:true}).replay,true);
});

test('replay settings are optional for old clients but invalid retention is rejected',()=>{
  const base={enabled:true,screenshotEnabled:true,consoleEnabled:true,networkEnabled:true,maskSelectors:[],retentionDays:90};
  assert.ok(lensSettingsInput.safeParse(base).success);
  assert.equal(lensSettingsInput.parse(base).replayEnabled,undefined);
  assert.equal(lensSettingsInput.safeParse({...base,replayRetentionDays:0}).success,false);
  assert.equal(lensSettingsInput.safeParse({...base,replayRetentionDays:366}).success,false);
});

test('new table defaults keep replay off and enforce workspace-qualified report references',()=>{
  assert.equal(lensSettings.replayEnabled.default,false);
  assert.equal(lensSettings.replayDefaultChecked.default,false);
  assert.equal(lensSettings.replayRetentionDays.default,30);
  const table=getTableConfig(lensReplays);
  const report=table.foreignKeys.find(key=>key.reference().columns.some(column=>column.name==='lens_report_id'));
  assert.deepEqual(report?.reference().columns.map(column=>column.name),['lens_report_id','workspace_id']);
  assert.equal(report?.onDelete,'cascade');
  assert.ok(table.checks.some(check=>check.name==='lens_replays_size_check'));
});

test('visitor label is the last four hash characters, never a raw token',()=>{
  assert.equal(lensVisitorLabel('test-token'),createHash('sha256').update('test-token').digest('hex').slice(-4));
  assert.equal(lensVisitorLabel(),null);
  assert.match(lensVisitorLabel('test-token')!,/^[0-9a-f]{4}$/);
});

test('fingerprint normalizes IDs and query strings and uses failure path/status rather than method',()=>{
  const first=lensFingerprint({pagePath:'/items/123?token=a',consoleErrors:['Error 123 deadbeef'],networkFailures:[{method:'GET',path:'/api/items/123?token=a',status:500}]});
  const second=lensFingerprint({pagePath:'/items/456?token=b',consoleErrors:['Error 456 abcdef12'],networkFailures:[{method:'POST',path:'/api/items/456?token=b',status:500}]});
  assert.equal(first,second);
});

test('report validation caps names and prevents multiple screenshots',()=>{
  const base={title:'Broken page',description:'Click does nothing',pageUrl:'https://example.test',viewport:{width:800,height:600}};
  assert.ok(lensSubmission.safeParse({...base,name:'x'.repeat(80)}).success);
  assert.equal(lensSubmission.safeParse({...base,name:'x'.repeat(81)}).success,false);
  assert.equal(lensSubmission.safeParse({...base,image:'00000000-0000-4000-8000-000000000001',imageData:'data:image/webp;base64,YQ=='}).success,false);
  assert.equal(lensSubmission.safeParse({...base,replayId:'not-an-id'}).success,false);
});

test('replay links require the same workspace, actor, unexpired pending state and age',()=>{
  assert.ok(canLinkLensReplay(pending,'workspace-a',actor,now));
  assert.equal(canLinkLensReplay(pending,'workspace-b',actor,now),false);
  assert.equal(canLinkLensReplay({...pending,guestActorId:'guest-b'},'workspace-a',actor,now),false);
  assert.equal(canLinkLensReplay({...pending,status:'linked'},'workspace-a',actor,now),false);
  assert.equal(canLinkLensReplay({...pending,expiresAt:now},'workspace-a',actor,now),false);
  assert.equal(canLinkLensReplay({...pending,createdAt:new Date(now.getTime()-86400000)},'workspace-a',actor,now),false);
  assert.equal(canLinkLensReplay(pending,'workspace-a',{user:null,guestId:null},now),false);
});

test('link query scopes both operations to workspace first and clamps retention to report expiry',async()=>{
  const dialect=new PgDialect(),predicates:SQL[]=[],updates:Record<string,unknown>[]=[];
  const db={
    select:()=>({from:()=>({where:(predicate:SQL)=>{predicates.push(predicate);return {for:async()=>[pending]};}})}),
    update:()=>({set:(value:Record<string,unknown>)=>{updates.push(value);return {where:async(predicate:SQL)=>{predicates.push(predicate);}};}}),
  } as unknown as Queryable;
  const reportExpiry=new Date(now.getTime()+2*86400000);
  await linkLensReplay(db,'workspace-a',actor,'replay-id','report-id',30,reportExpiry,now);
  assert.equal(updates[0].status,'linked');
  assert.deepEqual(updates[0].expiresAt,reportExpiry);
  for(const predicate of predicates){const query=dialect.sqlToQuery(predicate);assert.deepEqual(query.params.slice(0,2),['workspace-a','replay-id']);}
});

test('a missing or foreign replay never reaches an update',async()=>{
  for(const row of [undefined,{...pending,workspaceId:'workspace-b'},{...pending,guestActorId:'guest-b'}]){
    let updated=false;
    const db={select:()=>({from:()=>({where:()=>({for:async()=>row?[row]:[]})})}),update:()=>{updated=true;throw Error('Unexpected update');}} as unknown as Queryable;
    await assert.rejects(()=>linkLensReplay(db,'workspace-a',actor,'replay-id','report-id',30,new Date(now.getTime()+86400000),now),/unavailable/);
    assert.equal(updated,false);
  }
});
