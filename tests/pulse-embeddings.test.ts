import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pulseEmbeddingHash} from '../src/server/pulse/embeddings';

test('the embedding hash follows the text that was embedded', () => {
  const first=pulseEmbeddingHash('Export fails','Steps to reproduce');
  assert.equal(first,pulseEmbeddingHash('Export fails','Steps to reproduce'));
  assert.notEqual(first,pulseEmbeddingHash('Export fails','Steps to reproduce, sometimes'));
  assert.notEqual(first,pulseEmbeddingHash('Exports fail','Steps to reproduce'));
  assert.match(first,/^[0-9a-f]{64}$/);
});

test('only the searchable head of a long body changes the hash', () => {
  const tail='x'.repeat(5000);
  assert.equal(pulseEmbeddingHash('Title','start '+tail),pulseEmbeddingHash('Title','start '+tail+' ignored suffix'.padEnd(5000,'y')));
});
