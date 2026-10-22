import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customTaskSchema, customDirectory } from './custom-task.js';
const valid = { title:'题目', description:'输入输出', initialSource:'def solve(payload): return payload', publicCases:[{input:[1],expected:[1]}], privateCases:[{input:{n:2},expected:2}] };
test('custom input is JSON-only, bounded and requires expected outputs',()=>{
 assert(customTaskSchema.safeParse(valid).success);
 for(const value of [{...valid,privateCases:[]},{...valid,privateCases:[{input:1}]},{...valid,publicCases:[{input:1.5,expected:1}]},{...valid,publicCases:Array(9).fill({input:1,expected:1})},{...valid,command:'sh'},{...valid,privateCases:[{input:Infinity,expected:1}]}]) assert.equal(customTaskSchema.safeParse(value).success,false);
});
test('custom storage cannot traverse to another directory',()=>{
 assert.throws(()=>customDirectory('../secrets'));
 assert.throws(()=>customDirectory('custom-../../test'));
});
