import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {PgDialect} from 'drizzle-orm/pg-core';
import type {SQL} from 'drizzle-orm';

test('expired replay cleanup preserves failed objects and scopes deletions to their workspace',async()=>{
  const dialect=new PgDialect();
  const fixture={rows:[[{id:'a',workspaceId:'workspace-a'},{id:'b',workspaceId:'workspace-b'}],[{id:'a',objectKey:'lens/workspace-a/a.json.gz'}],[{id:'b',objectKey:'lens/workspace-b/b.json.gz'}]],objects:[] as string[],deletes:[] as SQL[],queries:[] as SQL[]};
  const output=await build({entryPoints:['src/server/attachment-cleanup.ts'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'boundaries',setup(b){
    b.onResolve({filter:/^(server-only|@\/server\/(db\/client|storage|env))$/},a=>({path:a.path,namespace:'fixture'}));
    b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='server-only'?'':a.path.endsWith('/storage')?"export async function deleteImage(key){fixture.objects.push(key);if(key.includes('workspace-a'))throw Error('Unavailable')} ":a.path.endsWith('/env')?'export const getServerEnv=()=>({});':`export const getDb=()=>({
      select:()=>({from:()=>({where:predicate=>{fixture.queries.push(predicate);const selection={orderBy:()=>selection,limit:async()=>fixture.rows.shift()};return selection;}})}),
      delete:()=>({where:async predicate=>{fixture.deletes.push(predicate)}})
    });`}));
  }}]});
  const compiled={exports:{}};
  new Function('require','module','exports','fixture',output.outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports,fixture);
  const cleanup=compiled.exports as {cleanExpiredLensReplays:(limit:number)=>Promise<{deleted:number;failed:number}>};
  assert.deepEqual(await cleanup.cleanExpiredLensReplays(2),{deleted:1,failed:1});
  assert.deepEqual(fixture.objects,['lens/workspace-a/a.json.gz','lens/workspace-b/b.json.gz']);
  assert.equal(fixture.deletes.length,1);
  assert.deepEqual(dialect.sqlToQuery(fixture.deletes[0]).params,['workspace-b','b']);
  assert.deepEqual(dialect.sqlToQuery(fixture.queries[1]).params.slice(0,2),['workspace-a','a']);
  assert.deepEqual(dialect.sqlToQuery(fixture.queries[2]).params.slice(0,2),['workspace-b','b']);
  const discovery=dialect.sqlToQuery(fixture.queries[0]);
  assert.ok(discovery.sql.includes('created_at'));
  assert.ok(discovery.params.includes('pending'));
  const dates=discovery.params.filter((value):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(value)).map(value=>new Date(value));
  assert.equal(dates[0].getTime()-dates[1].getTime(),86400000);
});
