const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),vm=require('vm');
const ctx={window:{WP:{}}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(__dirname+'/../assets/calendar-filters.js','utf8'),ctx);
const note=ctx.window.WP.mowerNote, fmt=(h)=>Math.round(h*60)+'m';
test('week en maand met klepelmaaier',()=>assert.strictEqual(note(0.5,2,0,'Klepelmaaier',fmt),'waarvan 30m · 120m met klepelmaaier'));
test('lopende sessie telt mee',()=>assert.strictEqual(note(0,1,0.25,'Klepelmaaier',fmt),'waarvan 15m · 75m met klepelmaaier'));
test('geen gebruik toont 0',()=>assert.strictEqual(note(undefined,null,0,'Klepelmaaier',fmt),'waarvan 0m · 0m met klepelmaaier'));
