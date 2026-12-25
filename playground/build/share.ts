/**
 * The picture beside a shared link, drawn from the engine's own answer: `npm run share`, after a change of colours or words.
 * The result is checked in (public/share.png): the build needs no browser.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { calculate, createPriceTable, renderMessage } from '@rechenblock/tax-engine';
import { readTransactions } from '@rechenblock/tax-engine/csv';

const file = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)));
const font = file('../node_modules/@fontsource-variable/source-sans-3/files/source-sans-3-latin-wght-normal.woff2').toString('base64');
const cube = file('../public/favicon.svg').toString('utf8');

const { transactions } = readTransactions(`time,wallet,type,in_amount,in_asset,out_amount,out_asset,id
2024-01-10,Exchange B,buy,1,BTC,41000,EUR,young
2024-06-10,Exchange B,sell,64000,EUR,1,BTC,sale`);
const sale = calculate({ transactions, prices: createPriceTable({}) }).disposals[0]!;
const gain = sale.explanation.find((s) => s.message.key === 'disposal.result');
if (!gain) throw new Error('The step to show has another name now: look at the explanation of the sale');
const steps = [gain, ...sale.matches.map((m) => m.holding)];

const html = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: S; src: url(data:font/woff2;base64,${font}); font-weight: 200 900 }
${file('../src/tokens.css').toString('utf8')}
body { margin: 0; width: 1200px; height: 630px; box-sizing: border-box; padding: 62px 72px; background: var(--bg); color: var(--text); font: 27px/1.42 S }
header { display: flex; align-items: center; gap: 18px; font-size: 34px; font-weight: 700 }
header svg { width: 54px } mark { background: var(--marker); color: inherit; padding: 1px 4px; border-radius: 3px }
h1 { font-size: 66px; line-height: 1.08; margin: 34px 0 30px; letter-spacing: -0.01em }
ul { list-style: none; margin: 0; padding: 26px 32px; background: var(--surface); border: 1px solid var(--border); border-radius: 14px }
li + li { margin-top: 14px } code { font: 600 20px var(--mono); color: var(--law); background: var(--law-soft); padding: 3px 8px; border-radius: 6px; white-space: nowrap }
</style><header>${cube}<span>Rechen<mark>block</mark> Tax Engine</span></header><h1>German crypto tax,<br>with its working shown</h1>
<ul>${steps.map((s) => `<li>${renderMessage(s.message)} <code>${s.rule ?? ''}</code></li>`).join('')}</ul>`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: fileURLToPath(new URL('../public/share.png', import.meta.url)) });
await browser.close();
