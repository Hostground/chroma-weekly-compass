const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),vm=require('vm');
const ctx={window:{WP:{}}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(__dirname+'/../assets/calendar-filters.js','utf8'),ctx);
const split=ctx.window.WP.splitLongTitle;
test('korte titel blijft',()=>assert.strictEqual(split('Kiezel uitspreiden'),null));
test('lange titel splitst op zin',()=>{const r=split('2 kruiwagens grijze kiezel van parking nemen en hier uitspreiden. EERST groen gras en onkruid zo goed mogelijk wegdoen');assert.strictEqual(r.title,'2 kruiwagens grijze kiezel van parking nemen en hier uitspreiden');assert.strictEqual(r.rest,'EERST groen gras en onkruid zo goed mogelijk wegdoen');});
test('zonder leesteken splitst op woord, niets verloren',()=>{const t='woord '.repeat(20).trim();const r=split(t);assert.ok(r.title.length<=70);assert.strictEqual(r.title+' '+r.rest,t);});
test('enter splitst',()=>{const r=split('Poort\nscharnier vervangen');assert.strictEqual(r.title,'Poort');});
