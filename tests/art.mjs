// 介面美術圖都要有檔案：寶物、城內設施、劇本封面、結局、標題、圖示。用法：node tests/art.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ITEMS } from '../js/items.js';
import { BLD } from '../js/facility.js';
import { SCENARIOS } from '../js/scenario.js';
import * as GA from '../js/gameart.js';
const root = new URL('../', import.meta.url);
const has = p => existsSync(new URL(p, root));
const miss = [
  ...ITEMS.map(it => GA.itemArt(it.id)), ...Object.keys(BLD).map(GA.bldArt),
  ...SCENARIOS.map(sc => GA.scnArt(sc.id)), ...['win', 'lose', 'hero'].map(GA.endArt),
  'img/title.webp', 'img/icon/icon-192.png', 'img/icon/icon-512.png', 'img/icon/icon-maskable.png', 'img/icon/apple-touch.png',
].filter(p => !has(p));
assert.deepEqual(miss, [], '缺少美術圖');
console.log(`✓ 美術圖齊全（寶物 ${ITEMS.length}、設施 ${Object.keys(BLD).length}、劇本 ${SCENARIOS.length}、結局 3、標題、圖示）`);
