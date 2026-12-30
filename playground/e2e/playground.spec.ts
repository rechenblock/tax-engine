import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const result = (page: Page) => page.locator('.column').nth(1);
const table = (page: Page) => page.getByRole('textbox', { name: 'Table of transactions' });
const figure = (page: Page, title: string) => result(page).locator('.figure', { has: page.getByRole('heading', { name: title }) }).locator('.figure-eur');

/** No page of this site may ask for anything that is not its own. */
test.beforeEach(async ({ page }) => {
  const elsewhere: string[] = [];
  page.on('request', (r) => void (r.url().startsWith('http://localhost:5181/') || r.url().startsWith('blob:') || r.url().startsWith('data:') || elsewhere.push(r.url())));
  page.on('pageerror', (e) => elsewhere.push(String(e)));
  page.on('console', (m) => void (m.type() === 'error' && elsewhere.push(m.text())));
  test.info().annotations.push({ type: 'elsewhere', description: '' });
  (page as Page & { elsewhere?: string[] }).elsewhere = elsewhere;
});
test.afterEach(({ page }) => {
  expect((page as Page & { elsewhere?: string[] }).elsewhere).toEqual([]);
});

test('a case is calculated and explained, and a rule opens with its sources', async ({ page }) => {
  await page.goto('./');
  await expect(result(page)).toContainText('These are the figures the case expects.');
  await expect(figure(page, 'Private sales, § 23')).toHaveText('€23,000.00');
  await result(page).locator('.entry-name', { hasText: '2024-06-10' }).click();
  await expect(result(page)).toContainText('The units sold are taken from the oldest purchase still held in “Exchange B”');
  await result(page).getByRole('button', { name: '§ DE.23.HOLDING_PERIOD' }).first().click();
  const rule = page.getByRole('dialog', { name: 'One-year holding period' });
  await expect(rule.getByRole('link', { name: /§ 23 Abs/ }).first()).toHaveAttribute('href', /gesetze-im-internet\.de/);
  await page.keyboard.press('Escape');
  await expect(rule).toBeHidden();
});

test('another view of the law changes the figures', async ({ page }) => {
  await page.goto('./?case=one-queue-per-wallet');
  await page.getByRole('heading', { name: 'View of the law' }).click();
  await page.getByLabel('Queues of purchases').selectOption('universal');
  await expect(figure(page, 'Private sales, § 23')).toHaveText('€0.00');
  await expect(figure(page, 'Tax-free gains')).toHaveText('€27,000.00');
  await expect(result(page)).toContainText('The case expects other figures');
});

test('a table of one’s own: the missing price is asked for, and the question about a deposit can be answered', async ({ page }) => {
  await page.goto('./');
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('Load a table (CSV)').click();
  await (await chooser).setFiles({ name: 'mine.csv', mimeType: 'text/csv', buffer: Buffer.from('time,wallet,type,in_amount,in_asset,out_amount,out_asset,id\n2024-03-01,Wallet,deposit,2,ETH,,,unknown\n2024-06-03,Wallet,sell,7000,EUR,2,ETH,sale\n') });
  await expect(page.getByLabel('Start from a case')).toHaveValue('');
  await expect(page.getByText('1 of 1 missing')).toBeVisible();
  await page.getByLabel('Euros for 1 ETH on 2024-03-01').fill('3000');
  await expect(page.getByText('All 1 known')).toBeVisible();
  await expect(figure(page, 'Private sales, § 23')).toHaveText('€1,000.00');

  const open = page.locator('.box-assume');
  await open.getByText('unknown', { exact: true }).click();
  await open.getByLabel('What was it?').selectOption('staking');
  await expect(figure(page, 'Other income, § 22 Nr. 3')).toHaveText('€6,000.00');
});

/** A table of one's own from a file, in the place of the case on the screen. */
const load = async (page: Page, button: string, text: string) => {
  const chooser = page.waitForEvent('filechooser');
  await page.getByText(button, { exact: true }).click();
  await (await chooser).setFiles({ name: 'mine.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
};

test('a table of one’s own does not take over the move to Germany of the case before it, but the view of the law one chose', async ({ page }) => {
  await page.goto('./?case=moved-to-germany');
  await expect(page.getByLabel('Resident in Germany since')).not.toHaveValue('');
  await page.getByLabel('Queues of purchases').selectOption('universal');
  await load(page, 'Load a table (CSV)', 'time,wallet,type,in_amount,in_asset,out_amount,out_asset\n2023-01-10,A,buy,1,ETH,1000,EUR\n2023-02-10,A,sell,3000,EUR,1,ETH\n');
  await expect(page.getByLabel('Resident in Germany since')).toHaveValue('');
  await expect(page.getByLabel('Queues of purchases')).toHaveValue('universal');
  await expect(figure(page, 'Private sales, § 23')).toHaveText('€2,000.00');
});

test('a price that is missing is asked for, also where another moment of the day has one', async ({ page }) => {
  await page.goto('./');
  await table(page).fill('time,wallet,type,in_amount,in_asset,out_amount,out_asset\n2024-03-01T08:00:00Z,A,staking,1,ETH,,\n2024-03-01T10:00:00Z,A,staking,1,ETH,,\n');
  await load(page, 'Load prices (CSV)', 'asset,at,eur\nETH,2024-03-01T10:00:00Z,3000\n');
  await expect(page.getByText('1 of 1 missing')).toBeVisible();
  await page.getByLabel('Euros for 1 ETH on 2024-03-01').fill('2900');
  await expect(page.getByText('All 1 known')).toBeVisible();
  await expect(figure(page, 'Other income, § 22 Nr. 3')).toHaveText('€5,900.00');
});

test('a price typed while a file is still being read stays', async ({ page }) => {
  await page.addInitScript(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      await new Promise<void>((done) => ((window as unknown as { finishReading: () => void }).finishReading = done));
      return read.call(this);
    };
  });
  await page.goto('./');
  await table(page).fill('time,wallet,type,in_amount,in_asset,out_amount,out_asset\n2024-03-01T08:00:00Z,A,staking,1,ETH,,\n2024-03-01T10:00:00Z,A,staking,1,ETH,,\n');
  await load(page, 'Load prices (CSV)', 'asset,at,eur\nETH,2024-03-01T10:00:00Z,3000\n');
  await page.getByLabel('Euros for 1 ETH on 2024-03-01').fill('2900');
  await expect(figure(page, 'Other income, § 22 Nr. 3')).toHaveText('€5,800.00');
  await page.evaluate(() => (window as unknown as { finishReading: () => void }).finishReading());
  await expect(figure(page, 'Other income, § 22 Nr. 3')).toHaveText('€5,900.00');
  await expect(page.getByLabel('Euros for 1 ETH on 2024-03-01')).toHaveValue('2900');
});

test('a price list loaded over another takes its place, also where a moment is written otherwise', async ({ page }) => {
  await page.goto('./');
  await table(page).fill('time,wallet,type,in_amount,in_asset,out_amount,out_asset\n2024-03-01T10:00:00Z,A,staking,1,ETH,,\n');
  await load(page, 'Load prices (CSV)', 'asset,at,eur\nETH,2024-03-01T10:00:00Z,3000\n');
  await expect(figure(page, 'Other income, § 22 Nr. 3')).toHaveText('€3,000.00');
  await load(page, 'Load prices (CSV)', 'asset,at,eur\nETH,2024-03-01T10:00Z,3100\n');
  await expect(figure(page, 'Other income, § 22 Nr. 3')).toHaveText('€3,100.00');
});

test('a table pasted over a case is one’s own, like one from a file; a change of the case leaves it a case', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('./?case=moved-to-germany');
  const csv = await table(page).inputValue();
  await table(page).fill(csv.replace('2023', '2022'));
  await expect(page.getByLabel('Resident in Germany since')).toHaveValue('2024-07-01');
  await page.evaluate(() => navigator.clipboard.writeText('time,wallet,type,in_amount,in_asset,out_amount,out_asset\n2023-01-10,A,buy,1,ETH,1000,EUR\n2023-02-10,A,sell,3000,EUR,1,ETH\n'));
  await table(page).press('ControlOrMeta+a');
  await table(page).press('ControlOrMeta+v');
  await expect(page.getByLabel('Start from a case')).toHaveValue('');
  await expect(page.getByLabel('Resident in Germany since')).toHaveValue('');
  await expect(figure(page, 'Private sales, § 23')).toHaveText('€2,000.00');
});

test('a figure the calculation refuses is named, and the page goes on when it is corrected', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('heading', { name: 'Corrections and other figures' }).click();
  const more = page.getByRole('textbox', { name: 'Corrections and other figures' });
  for (const [text, says] of [
    ['{ "taxInputs": { "years": { "2024": { "servicesCostsEur": "-1" } } } }', 'taxInputs.years.2024.servicesCostsEur: "-1" is below 0 €'],
    ['{ "overrides": null, "taxInputs": [] }', '"overrides": {}'],
    ['{ "overrides": { "transactionValuesEur": { "row-1": "4.500,00" } } }', 'overrides.transactionValuesEur.row-1: "4.500,00"'],
  ] as const) {
    await more.fill(text);
    await expect(page.locator('.box-bad')).toContainText(says);
    await expect(more).toHaveValue(text);
  }
  await more.fill('{ "taxInputs": { "years": { "2024": { "servicesCostsEur": "1" } } } }');
  await expect(page.locator('.box-bad')).toHaveCount(0);
  await expect(figure(page, 'Private sales, § 23')).toHaveText('€23,000.00');
});

test('what is asked about is shown where no year has a figure', async ({ page }) => {
  await page.goto('./');
  await table(page).fill('time,wallet,type,in_amount,in_asset,out_amount,out_asset\n2024-03-01,Bank,interest,1300,EUR,,\n');
  await expect(result(page)).toContainText('There is nothing to calculate yet.');
  await expect(result(page)).toContainText('was paid on money, not on coins');
});

test('a result taken along names the rows that are missing in it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('./');
  await table(page).fill('time,wallet,type,in_amount,in_asset,out_amount,out_asset\n2024-01-01,A,buy,1,BTC,40000,EUR\n2024-02-01,A,sell,45000,EUR,1,BTC\nyesterday,A,buy,1,BTC,1,EUR\n');
  await page.getByRole('button', { name: 'Copy as text' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/^\*\*⚠ One row cannot be read and is missing in the calculation\*\*\n\n- Line 4: "yesterday" is no time/);
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save the result (JSON)' }).click();
  const chunks: Buffer[] = [];
  for await (const chunk of await (await saved).createReadStream()) chunks.push(chunk as Buffer);
  const { problems, years } = JSON.parse(Buffer.concat(chunks).toString()) as { problems: { line: number }[]; years: unknown[] };
  expect([problems.map((x) => x.line), years.length > 0]).toEqual([[4], true]);
});

test('a file of another program is refused with a hint, a wrong row with its line', async ({ page }) => {
  await page.goto('./');
  await table(page).fill('Date(UTC),Pair,Side,Price\n2024-01-01,BTCEUR,BUY,40000\n');
  await expect(page.getByText('This looks like a file of an exchange')).toBeVisible();
  await table(page).fill('time,wallet,type,in_amount,in_asset,out_amount,out_asset\n2024-01-01,A,buy,1,BTC,40000,EUR\nyesterday,A,sell,1,EUR,1,BTC\n');
  await expect(page.getByText(/Line 3: "yesterday" is no time/)).toBeVisible();
});

test('a test case is disguised before it is shown, and fills in the form on GitHub', async ({ page }) => {
  await page.goto('./');
  await table(page).fill('time,wallet,type,in_amount,in_asset,out_amount,out_asset,note,id\n2024-01-10 08:12:44,My secret wallet,buy,2,ETH,4400,EUR,for the house,a-1\n2024-06-03 17:03:09,My secret wallet,sell,3400,EUR,1,ETH,,a-2\n');
  await page.getByRole('button', { name: 'Make a test case' }).click();
  const dialog = page.getByRole('dialog', { name: 'Make a test case' });
  await dialog.getByLabel('Multiply all amounts by').fill('0.5');
  await dialog.getByLabel('What comes out').fill('It should be tax-free.');
  await expect(dialog.getByRole('textbox', { name: 'transactions.csv' })).toHaveValue(/Wallet A,trade,1,ETH,2200,EUR/);
  const link = new URL((await dialog.getByRole('link', { name: 'Open an issue on GitHub' }).getAttribute('href'))!);
  expect(link.origin + link.pathname).toBe('https://github.com/rechenblock/tax-engine/issues/new');
  expect(link.searchParams.get('template')).toBe('wrong-figure.yml');
  expect(link.searchParams.get('wrong')).toBe('It should be tax-free.');
  const { expect: figures } = JSON.parse(link.searchParams.get('case')!) as { expect: { sales: Record<string, { gainEur: string }> } };
  expect(Object.values(figures.sales)[0]!.gainEur).toBe('600');
  for (const secret of ['secret', 'house', 'a-1', '08:12', '4400']) expect(decodeURIComponent(link.href)).not.toContain(secret);
});

test('German page, German explanations; the address keeps what is chosen', async ({ page }) => {
  await page.goto('./?case=lost-coins-within-a-year&lang=de');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Krypto-Steuern für Deutschland, mit Rechenweg');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await page.reload();
  await expect(page.getByLabel('Mit einem Fall beginnen')).toHaveValue('lost-coins-within-a-year');
  await expect(page).toHaveURL(/lang=de/);
});

test('the lines of the return: those of gains and losses that cancel out, and a note when the form is not out yet', async ({ page }) => {
  const head = 'time,wallet,type,in_amount,in_asset,out_amount,out_asset\n';
  const forms = result(page).locator('.card', { has: page.getByRole('heading', { name: 'Lines of the tax return' }) });
  await page.goto('./');
  await table(page).fill(`${head}2025-03-10,W,derivative-profit,3000,EUR,,\n2025-03-11,W,derivative-loss,,,3000,EUR\n`);
  await expect(figure(page, 'Capital income, § 20')).toHaveText('€0.00');
  await expect(forms).toContainText('Anlage KAP, Zeile 22');
  // the form asks for the allowance banks used, a 0, too
  await expect(forms).toContainText('Anlage KAP, Zeile 17');
  await expect(forms).toContainText('Nothing is entered here, so 0 is assumed.');
  await expect(forms).not.toContainText('not verified yet');
  await table(page).fill(`${head}2027-01-10,W,buy,1,ETH,1000,EUR\n2027-02-10,W,sell,3000,EUR,1,ETH\n`);
  await expect(forms.getByText('The 2027 form is not verified yet')).toHaveCount(1);
});

test('the licences of what the page is built with come with it', async ({ page, request }) => {
  await page.goto('./');
  const href = await page.getByRole('link', { name: 'Licences of others' }).getAttribute('href');
  const text = await (await request.get(href!)).text();
  for (const name of ['react-dom', 'decimal.js', 'source-sans-3', 'Permission is hereby granted', 'SIL OPEN FONT LICENSE']) expect(text).toContain(name);
});

test('the decision tree: an outcome opens with its working, and its example can be changed', async ({ page }) => {
  await page.goto('decision-tree/');
  const line = page.getByRole('listitem').filter({ hasText: '11 March 2025, one day more' }).last();
  await expect(line.locator('.verdicts')).toHaveText('tax-free · 1 ETH: +€1,500.00');
  // sold in 2025, paid in 2026: the year it is taxed in stands beside the amount
  await expect(page.locator('.end', { hasText: 'In the next year: taken by the platform' }).locator('.taxed')).toHaveText('2026 €1,500.00');
  await line.locator('summary').click();
  await expect(line).toContainText('Bought 2024-03-10');
  await line.getByRole('link', { name: 'Change this example in the playground' }).click();
  await expect(page.getByLabel('Start from a case')).toHaveValue('sold-a-day-later');
  await expect(result(page)).toContainText('These are the figures the case expects.');
  await expect(figure(page, 'Tax-free gains')).toHaveText('€1,500.00');
  await table(page).fill((await table(page).inputValue()).replace('2025-03-11', '2025-03-10'));
  await expect(figure(page, 'Private sales, § 23')).toHaveText('€1,500.00');
  // the page speaks the other language: so does the example, and it is still the same
  await page.getByLabel('Language').selectOption('de');
  await expect(page.getByLabel('Mit einem Fall beginnen').locator('option:checked')).toHaveText(/am 11\.03\.2025, einen Tag später$/);
  await expect(page).toHaveURL(/example=sold-a-day-later&lang=de/);
  await page.getByRole('link', { name: 'Zurück zu seinem Platz im Entscheidungsbaum' }).click();
  await expect(page.locator('#sold-a-day-later')).toBeVisible();
});

test('the decision tree: a reading that is no default is calculated with its setting', async ({ page }) => {
  await page.goto('./?example=stolen-as-a-loss');
  await expect(page.getByLabel('Lost or stolen coins')).toHaveValue('loss');
  await expect(figure(page, 'Private sales, § 23')).toHaveText('-€500.00');
  await expect(result(page)).toContainText('These are the figures the case expects.');
});

test('the decision tree: only what is disputed', async ({ page }) => {
  await page.goto('de/decision-tree/');
  const euros = page.locator('.end', { hasText: 'Euro' }).first();
  await expect(euros).toBeVisible();
  await page.getByLabel('Nur Umstrittenes').check();
  await expect(euros).toBeHidden();
  const shown = page.locator('.end:visible');
  expect(await shown.count()).toBeGreaterThan(20);
  await expect(shown.filter({ hasNot: page.locator('.badge, .tag') })).toHaveCount(0);
});

for (const address of ['./', './?lang=de&case=futures-in-stablecoins-and-coins', 'decision-tree/', 'de/decision-tree/', 'rules/', 'de/rules/DE.LOST.html', 'cases/margin-short.html', 'imprint.html']) {
  test(`${address} can be used by everybody, in light and dark, and fits a phone`, async ({ page }) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(address);
      await page.locator('details').evaluateAll((all) => all.slice(0, 12).forEach((d) => ((d as HTMLDetailsElement).open = true)));
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    }
    await page.setViewportSize({ width: 360, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
}
