import { test, expect } from '@playwright/test';
import { normalizeMotion, motionTimeline } from '../src/modules/presentation-mode/presentation-motion.mjs';
import { presentationPlayers } from '../src/modules/presentation-mode/presentation-object-tools.mjs';
import { motionGroups } from '../src/modules/presentation-mode/presentation-motion-timing.mjs';

test("legacy clicks remain manual and delays use the previous actual start or end", () => {
  const steps = normalizeMotion([
    { effect: "fade-in", trigger: "unknown", delay: -1 },
    { effect: "move", duration: 780, delay: 130, trigger: "with" },
    { effect: "fade-out", delay: 110, trigger: "after" },
    { effect: "zoom-in", trigger: "click", delay: 80000, duration: 1 },
  ]);
  expect(steps[0]).not.toHaveProperty("trigger");
  expect(steps[0]).not.toHaveProperty("delay");
  expect(steps[3].duration).toBe(100);
  expect(motionGroups(steps)).toEqual([
    { start: 0, end: 3, automatic: false, offsets: [0, 130, 1020] },
    { start: 3, end: 4, automatic: false, offsets: [60000] },
  ]);
});

test('motion accepts only supported bounded steps and orders objects together', () => {
  expect(normalizeMotion([{effect:'execute',duration:500},{effect:'move',duration:90000,x:Infinity,y:-9000}])).toEqual([{effect:'move',order:1,duration:60000,x:200,y:-200}]);
  expect(normalizeMotion(null)).toEqual([]);
  expect(motionTimeline({a:{motion:[{effect:'fade-in',order:2}]},b:{motion:[{effect:'fade-out',order:1}]}}).map(s=>s.field)).toEqual(['b','a']);
});

test('invalid selections cannot silently turn into a whole-object click', () => {
  const range = { start: 3, end: 8, text: 'not stored' };
  const steps = normalizeMotion([
    { effect: 'fade-in', range, order: 1 },
    { effect: 'fade-out', range, order: 2 },
    { effect: 'move', range },
    ...[null, {}, { start: 4, end: 4 }, { start: -1, end: 3 }, { start: 0.5, end: 2 }, { start: 0, end: 5001 }]
      .map(invalid => ({ effect: 'fade-out', range: invalid })),
  ]);
  expect(steps.map(step => step.range)).toEqual([{ start: 3, end: 8 }, { start: 3, end: 8 }]);
});

test('player picker reads squad portraits including uploaded image data without accepting executable URLs', () => {
  const state = {players:[
    {id:'uploaded',name:'Uploaded',photoUrl:'data:image/webp;base64,abc'},
    {id:'remote',photoUrl:'https://example.com/a.png'},
    {id:'missing'},
    {id:'script',photoUrl:'javascript:alert(1)'},
    {id:'html',photoUrl:'data:text/html;base64,abc'},
    {id:'guest',countsInSquad:false,photoUrl:'/a.png'},
    {id:'trial',rosterType:'temporary',photoUrl:'/a.png'},
    {id:'archived',archivedAt:'2026-11-01',photoUrl:'/a.png'},
  ]};
  const before = structuredClone(state);
  expect(presentationPlayers(state).map(p=>[p.id,p.photoUrl])).toEqual([
    ['uploaded','data:image/webp;base64,abc'], ['remote','https://example.com/a.png'], ['missing',''], ['script',''], ['html',''],
  ]);
  expect(state).toEqual(before);
});
