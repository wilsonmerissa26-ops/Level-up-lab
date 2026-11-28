import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');const c={};c.window=c;
for(const f of ['content.js','science-school.js','science-motion.js','school-coding.js','school-academics.js','question-revisions.js','academic-activities.js','learner-repair.js','visual-teaching.js','review-engine.js','school-homework.js'])vm.runInNewContext(read(f),c,{filename:f});
const R=c.LEVEL_UP_REPAIR,V=c.LEVEL_UP_VISUAL_TEACHING,C=c.LEVEL_UP_CONTENT;
const state={lessonState:{},schoolHomework:{days:{}}},before=JSON.stringify(state);
assert.equal(R.scienceNext(state).id,'SCI.MOTION.WEIGHT');assert.equal(R.scienceOrder().length,C.science.length);assert.equal(new Set(R.scienceOrder().map(l=>l.id)).size,C.science.length);
state.lessonState['SCI.MOTION.WEIGHT']={status:'COMPLETED'};assert.equal(R.scienceNext(state).id,'SCI.MOTION.GRAVITY');state.lessonState['SCI.MOTION.GRAVITY']={status:'COMPLETED'};assert.equal(R.scienceNext(state).id,'SCI.MOTION.MAGNETS');
state.schoolHomework.days[c.LEVEL_UP_HOMEWORK.dateKey()]={science:true,apply:true,school:true,coding:true,note:'Keep my note'};
const html=R.today(state);assert(html.includes('SCI.MOTION.MAGNETS'));assert(!/name="science" checked/.test(html));assert(!/name="school" checked/.test(html));assert(html.includes('Keep my note'));assert(html.includes('Magnets Doodle Notes'));assert(html.includes('Generators Virtual Lab'));assert(!html.includes('No exact school assignment'));assert(html.includes('10 s'));assert(!html.includes('recorded as turned in'));
assert(R.subject(state,'science',true).indexOf('6. Mass')<R.subject(state,'science',true).indexOf('1. Distance'));
const w=V.results('weight',{world:'earth',released:true,fallTime:1});assert.equal(w.weight,19.6);assert.equal(w.otherWeight,39.2);assert.equal(w.distance,4.9);
assert.equal(V.results('gravity',{m1:25,m2:25,r:8}).factor,1/4);assert.equal(V.results('gravity',{m1:50,m2:50,r:8}).factor,1);
for(const id of R.priorityIds){const l=C.science.find(l=>l.id===id),text=[0,1,2,3].map(i=>V.readText(l,i,V.initial(l,i))).join(' ');for(const q of l.checks.filter(q=>q.choices))assert(q.choices[q.answer]);assert(text.length>500);}
const magnet=C.science.find(l=>l.id==='SCI.MOTION.MAGNETS');const drawing=V.render(magnet,{teachIndex:2});assert(drawing.includes('M468 250H500V300H230V287'));assert(drawing.includes('x2="392"'));assert(V.readText(magnet,2,V.initial(magnet,2)).includes('closed circuit'));
assert.equal(JSON.stringify({lessonState:{},schoolHomework:{days:{}}}),before);
console.log('School priorities 6/7/9, DLD checklist, stale-checklist isolation, gravity/weight oracles and connected induction meter PASS');
