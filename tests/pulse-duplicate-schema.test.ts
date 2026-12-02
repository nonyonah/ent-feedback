import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getTableConfig} from 'drizzle-orm/pg-core';
import {pulseDuplicateHints} from '../src/server/db/schema';

test('duplicate hints anchor two workspace-scoped feedback versions and prohibit self links',()=>{
 const config=getTableConfig(pulseDuplicateHints);
 assert.equal(config.enableRLS,true);
 assert.deepEqual(config.primaryKeys[0].columns.map(column=>column.name),['workspace_id','source_feedback_id','target_feedback_id']);
 const links=config.foreignKeys.map(key=>key.reference()).filter(key=>key.foreignColumns[0].name==='id'&&key.columns.length===2);
 assert.equal(links.length,2);
 for(const link of links){
  assert.equal(link.columns[1].name,'workspace_id');
  assert.deepEqual(link.foreignColumns.map(column=>column.name),['id','workspace_id']);
 }
 assert.ok(config.checks.some(check=>check.name==='pulse_duplicate_hint_not_self_check'));
 assert.equal(pulseDuplicateHints.sourceUpdatedAt.notNull,true);
 assert.equal(pulseDuplicateHints.targetUpdatedAt.notNull,true);
 assert.equal(pulseDuplicateHints.sourceUpdatedAt.dataType,'string');
});
