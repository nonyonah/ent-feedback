import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMaintenanceStage,maintenanceStages,maintenanceProgress} from '../src/lib/maintenance-stages';
test('maintenance stage selection accepts only bounded known stages',()=>{
 for(const stage of maintenanceStages)assert.equal(parseMaintenanceStage({stage}),stage);
 for(const input of [null,[],{},'chat',{stage:'unknown'},{stage:'chat',workspaceId:'other'}])assert.throws(()=>parseMaintenanceStage(input));
});
test('progress counts only work a runner actually cleared',()=>{
 for(const value of [{queued:1},{processed:2},{deleted:1},{succeeded:1},{sent:1},{accepted:1},{suppressed:3},{published:2},{ai:{processed:1}}])assert.ok(maintenanceProgress(value));
 for(const value of [null,undefined,{},{deleted:0,failed:3},{succeeded:0,retried:1},{accepted:0,suppressed:0},{ai:{processed:0}}])assert.ok(!maintenanceProgress(value));
});
