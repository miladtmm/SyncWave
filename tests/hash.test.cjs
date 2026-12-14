'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const sha256=require('../client/sha256.js');

test('SHA-256 fallback matches standard known vectors',()=>{
  const vectors=[
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['The quick brown fox jumps over the lazy dog', 'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592']
  ];
  for(const [input,expected] of vectors){
    const actual=Buffer.from(sha256(new Uint8Array(Buffer.from(input)))).toString('hex');
    assert.equal(actual,expected);
  }
});

test('SHA-256 fallback handles large binary files and incremental updates',()=>{
  const data=crypto.randomBytes(3*1024*1024+137);
  const hasher=new sha256.Hash();
  for(let offset=0;offset<data.length;offset+=1024*1024){
    hasher.update(data.subarray(offset,Math.min(offset+1024*1024,data.length)));
  }
  const actual=Buffer.from(hasher.digest()).toString('hex');
  assert.equal(actual,crypto.createHash('sha256').update(data).digest('hex'));
});
