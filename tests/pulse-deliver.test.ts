import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pulseDigestSlackBlocks,pulseDigestText,pulseDigestWeekLabel} from '../src/server/pulse/deliver';

type SlackBlock={type:string;text:{text:string;type:string};elements:{text:string}[]};

function slackBlocks(input:Parameters<typeof pulseDigestSlackBlocks>[0]):SlackBlock[]{
  return pulseDigestSlackBlocks(input) as unknown as SlackBlock[];
}

const payload={
  period:{since:'2026-11-23T00:00:00.000Z',until:'2026-11-30T00:00:00.000Z'},
  topClusters:[{id:'a',label:'Export is missing',members:[{},{}]},{id:'b',label:'Slack reminders',members:[{}]}],
  narratives:[{label:'Exports fail silently',explanation:['Two reporters hit this on the billing board.']},{label:null,explanation:[]}],
  shipped:[{title:'CSV export'},{title:'Slack alerts'}],
};

test('digest text prefers narratives and keeps the shipped list short', () => {
  const text=pulseDigestText(payload);
  assert.deepEqual(text.summary,['Exports fail silently — Two reporters hit this on the billing board.']);
  assert.equal(text.shipped,'Shipped this week: CSV export; Slack alerts');
});

test('digest text falls back to cluster labels when no narrative validated', () => {
  const text=pulseDigestText({topClusters:payload.topClusters});
  assert.deepEqual(text.summary,['Export is missing (2 reports)','Slack reminders (1 report)']);
  assert.equal(text.shipped,null);
});

test('digest text never sends an empty digest', () => {
  assert.deepEqual(pulseDigestText({}).summary,['No themes stood out this week.']);
});

test('week label covers the seven days before the period end', () => {
  assert.equal(pulseDigestWeekLabel(payload),'Nov 23 – Nov 29');
  assert.equal(pulseDigestWeekLabel({}),'the last seven days');
});

test('slack digest carries the week, the themes and one link back', () => {
  const blocks=slackBlocks({headline:'Weekly digest · Acme',week:'Nov 23 – Nov 29',summary:'Exports fail silently — Reported twice.',shipped:'Shipped this week: CSV export',url:'https://ent.example/dashboard/pulse?workspace=1'});
  assert.deepEqual(blocks.map(block=>block.type),['header','context','section','section','section']);
  assert.equal(blocks[0].text.text,'Weekly digest · Acme');
  assert.equal(blocks[1].elements[0].text,'Week of Nov 23 – Nov 29');
  assert.equal(blocks[2].text.text,'Exports fail silently — Reported twice.');
  assert.equal(blocks[3].text.text,'Shipped this week: CSV export');
  assert.equal(blocks[4].text.text,'<https://ent.example/dashboard/pulse?workspace=1|Open in Ent>');
});

test('slack digest drops the shipped block when nothing shipped', () => {
  const blocks=slackBlocks({headline:'Weekly digest · Acme',week:'Nov 23 – Nov 29',summary:'Theme',shipped:null,url:'https://ent.example/pulse'});
  assert.deepEqual(blocks.map(block=>block.type),['header','context','section','section']);
  assert.equal(blocks[3].text.text,'<https://ent.example/pulse|Open in Ent>');
});

test('digest text drops citation markers from labels and fallback themes', () => {
  const narrated=pulseDigestText({narratives:[{label:'Exports fail silently [cite:0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0]',explanation:['Two reporters hit this [cite:0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0].']}]});
  assert.deepEqual(narrated.summary,['Exports fail silently — Two reporters hit this.']);
  assert.equal(narrated.summary[0].includes('[cite:'),false);
  const fallback=pulseDigestText({topClusters:[{id:'a',label:'Feedback to review [cite:a]',members:[{}]}]});
  assert.deepEqual(fallback.summary,['Feedback to review (1 report)']);
});
