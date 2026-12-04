import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
test('published Action interface and inert example preserve offline and no-record defaults',()=>{
 const yaml=readFileSync(new URL('../action.yml',import.meta.url),'utf8'),example=readFileSync(new URL('../examples/check.yml.example',import.meta.url),'utf8');
 assert.match(yaml,/evidence-source:[\s\S]*?default: snapshot/u);assert.match(yaml,/record-activity:[\s\S]*?default: 'false'/u);assert.match(yaml,/using: node24/u);
 assert.doesNotMatch(yaml,/pull_request_target|issues: write|pull-requests: write|contents: write|github-token:/u);
 assert.match(example,/contents: read/u);assert.match(example,/persist-credentials: false/u);assert.match(example,/record-activity: 'false'/u);assert.doesNotMatch(example,/secrets\./u);
});
