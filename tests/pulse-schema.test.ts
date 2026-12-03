import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getTableConfig} from 'drizzle-orm/pg-core';
import {lensReports,pulseClusters,pulseClusterMembers,pulseScoreSnapshots,pulseDigests,pulseOverrides,pulseLlmLogs,workspaceAiSettings} from '../src/server/db/schema';

test('Pulse tables are workspace scoped and RLS enabled',()=>{
 for(const table of [pulseClusters,pulseClusterMembers,pulseScoreSnapshots,pulseDigests,pulseOverrides,pulseLlmLogs]){
  const config=getTableConfig(table);
  assert.equal(config.enableRLS,true);
  assert.equal(table.workspaceId.notNull,true);
  assert.ok(config.foreignKeys.some(key=>key.reference().foreignColumns[0].name==='id'&&key.reference().columns[0].name==='workspace_id'));
 }
 assert.equal(workspaceAiSettings.pulseEnabled.default,false);
 assert.equal(lensReports.reporterKey.notNull,false);
});

test('Pulse child references include workspace in every source or parent relation',()=>{
 for(const table of [pulseClusterMembers,pulseScoreSnapshots,pulseOverrides,pulseLlmLogs]){
  for(const key of getTableConfig(table).foreignKeys){
   const reference=key.reference();
   if(reference.columns[0].name==='workspace_id')continue;
   assert.deepEqual(reference.columns.map(column=>column.name).slice(1),['workspace_id']);
   assert.deepEqual(reference.foreignColumns.map(column=>column.name).slice(1),['workspace_id']);
  }
 }
 assert.equal(getTableConfig(pulseClusterMembers).foreignKeys.length,4);
});

test('Pulse constraints cover source exclusivity, effort, statuses and token reservations',()=>{
 const names=(table:Parameters<typeof getTableConfig>[0])=>getTableConfig(table).checks.map(check=>check.name);
 assert.ok(names(pulseClusterMembers).includes('pulse_cluster_member_source_check'));
 assert.ok(names(pulseOverrides).includes('pulse_override_effort_check'));
 assert.ok(names(pulseLlmLogs).includes('pulse_llm_log_tokens_check'));
 assert.ok(names(pulseLlmLogs).includes('pulse_llm_log_month_check'));
 assert.ok(names(pulseLlmLogs).includes('pulse_llm_log_status_check'));
 assert.ok(names(lensReports).includes('lens_reports_reporter_key_check'));
 assert.equal(pulseLlmLogs.status.default,'reserved');
 assert.equal(pulseOverrides.effort.default,2);
});
