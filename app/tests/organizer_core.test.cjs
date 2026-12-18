const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'html编排工具-20261212-精修与体检版.html'), 'utf8');
function load(name) {
  const match = html.match(new RegExp('^function ' + name + '\\([^]*?^}', 'm'));
  assert.ok(match, name + ' must exist');
  return vm.runInNewContext('(' + match[0] + ')');
}
const align = load('objectArrangement');
const boxes = [
  {left:10,top:10,width:10,height:10},
  {left:60,top:30,width:20,height:20},
  {left:140,top:70,width:40,height:30}
];
function offsets(action, target) {
  return JSON.parse(JSON.stringify(align(boxes,action,target)));
}
assert.deepEqual(offsets('left'), [[0,0],[-50,0],[-130,0]]);
assert.deepEqual(offsets('center'), [[80,0],[25,0],[-65,0]]);
assert.deepEqual(offsets('right'), [[160,0],[100,0],[0,0]]);
assert.deepEqual(offsets('distribute-x'), [[0,0],[10,0],[0,0]]);
assert.deepEqual(offsets('distribute-y'), [[0,0],[0,5],[0,0]]);
assert.deepEqual(offsets('top',{left:0,top:0,width:1280,height:720}), [[0,-10],[0,-30],[0,-70]]);
const merge = load('classifyAiValue');
assert.equal(merge('base','base','AI'), 'clean');
assert.equal(merge('base','manual','AI'), 'conflict');
assert.equal(merge('base','AI','AI'), 'same');
assert.equal(merge('base',null,'AI'), 'missing');
