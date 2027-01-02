import { devices, expect, test, type Page } from '@playwright/test';

async function invite(host: Page, name: string) {
  await host.goto('/');
  await host.getByLabel('表示名').fill(name);
  await host.getByRole('button', { name: 'ルームを作成' }).click();
  await expect(host).toHaveURL(/\/room\/[A-Z0-9]{12}$/);
  await expect(host.getByRole('heading', { name: 'ロビー' })).toBeVisible();
  return host.url().split('/').at(-1)!;
}

test('desktop and touch player join, reject a non-host action, reconnect and finish together', async ({ browser, baseURL }) => {
  const desktop = await browser.newContext({ baseURL });
  const { defaultBrowserType: _browser, ...touchOptions } = devices['Pixel 7'];
  const phone = await browser.newContext({ ...touchOptions, baseURL });
  const a = await desktop.newPage(); const b = await phone.newPage();
  const errors: string[] = [];
  a.on('pageerror', error => errors.push(error.message)); b.on('pageerror', error => errors.push(error.message));
  const room = await invite(a, '青 A');
  await b.goto(`/join/${room}`);
  await b.getByLabel('表示名').fill('朱 B');
  await b.getByRole('button', { name: '参加する' }).tap();
  await expect(b.getByRole('heading', { name: 'ロビー' })).toBeVisible();
  await expect(b.getByRole('button', { name: '試合開始' })).toHaveCount(0);
  await a.getByRole('listitem').filter({ hasText: '朱 B' }).getByRole('button', { name: 'チーム変更' }).click();
  await expect(b.locator('.columns > section').nth(1)).toContainText('朱 B');
  await a.getByLabel('シーズン秒数').fill('6');
  await a.getByLabel('シーズン秒数').blur();
  await expect(a.getByLabel('シーズン秒数')).toHaveValue('6');
  await a.getByRole('button', { name: '準備完了', exact: true }).click();
  await b.getByRole('button', { name: '準備完了', exact: true }).tap();
  await expect(a.getByRole('listitem').filter({ hasText: '朱 B' })).toContainText('準備完了');
  await a.getByRole('button', { name: '試合開始' }).click();
  await expect(a.getByRole('img', { name: '戦場の盤面' })).toBeVisible();
  await expect(b.getByRole('img', { name: '戦場の盤面' })).toBeVisible();
  const board = b.getByRole('img', { name: '戦場の盤面' });
  async function tapCell(column: number, row: number) {
    const bounds = (await board.boundingBox())!;
    await board.tap({ position: { x: (column + 0.5) * bounds.width / 19, y: (row + 0.5) * bounds.height / 15 } });
  }
  await board.evaluate(canvas => { canvas.parentElement!.scrollLeft = canvas.scrollWidth; });
  await tapCell(15, 6);
  await b.getByRole('button', { name: '兵舎を研究', exact: true }).tap();
  await board.evaluate(canvas => { canvas.parentElement!.scrollLeft = canvas.scrollWidth; });
  await tapCell(14, 6);
  await expect(b.getByRole('button', { name: '兵舎を建設', exact: true })).toBeVisible({ timeout: 10_000 });
  await b.getByRole('button', { name: '兵舎を建設', exact: true }).tap();
  const enlist = b.getByRole('button', { name: '工兵を編成', exact: true });
  await expect(enlist).toBeVisible({ timeout: 10_000 });
  await enlist.tap();
  await b.getByText('味方の支出・試合履歴', { exact: true }).tap();
  await expect(b.getByText('編成 · 工兵', { exact: false })).toBeVisible();
  await board.evaluate(canvas => { canvas.parentElement!.scrollLeft = canvas.scrollWidth; });
  await tapCell(14, 6);
  await tapCell(13, 6);
  await expect(b.getByRole('heading', { name: /工兵 · 耐久/ })).toBeVisible();
  await b.reload();
  await expect(b.getByRole('img', { name: '戦場の盤面' })).toBeVisible();
  await b.getByRole('button', { name: '降参に賛成' }).tap();
  await expect(a.getByRole('heading', { name: '青軍の勝利' })).toBeVisible();
  await expect(b.getByRole('heading', { name: '青軍の勝利' })).toBeVisible();
  await a.getByRole('button', { name: '年表を表示' }).click();
  await expect(a.getByText('試合終了', { exact: false })).toBeVisible();
  await a.getByRole('button', { name: '同じルームで再戦' }).click();
  await expect(a.getByRole('heading', { name: 'ロビー' })).toBeVisible();
  expect(errors).toEqual([]);
  await desktop.close(); await phone.close();
});

test('direct room ID, spectator rights, and observer invalid commands', async ({ browser, baseURL }) => {
  const contexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext({ baseURL })));
  const [a, b, c] = await Promise.all(contexts.map(context => context.newPage()));
  const room = await invite(a, 'Host');
  await b.goto('/');
  await b.getByLabel('表示名').fill('Guest');
  await b.getByLabel('ルーム ID').fill(room);
  await b.getByRole('button', { name: '参加する' }).click();
  await expect(b.getByRole('heading', { name: 'ロビー' })).toBeVisible();
  await a.getByLabel('観戦を許可').click();
  await expect(a.getByLabel('観戦を許可')).toBeChecked();
  await a.getByRole('button', { name: '準備完了', exact: true }).click();
  await b.getByRole('button', { name: '準備完了', exact: true }).click();
  await expect(a.getByRole('listitem').filter({ hasText: 'Guest' })).toContainText('準備完了');
  await a.getByRole('button', { name: '試合開始' }).click();
  await expect(a.getByRole('img', { name: '戦場の盤面' })).toBeVisible();
  await c.goto(`/join/${room}`);
  await c.getByLabel('表示名').fill('Observer');
  await c.getByRole('button', { name: '参加する' }).click();
  await expect(c.getByText('観戦中', { exact: true })).toBeVisible();
  await expect(c.getByRole('button', { name: '降参に賛成' })).toHaveCount(0);
  await a.getByLabel('観戦を許可').click();
  await expect(a.getByLabel('観戦を許可')).not.toBeChecked();
  await expect(c.getByText('ルームへのアクセスが終了しました')).toBeVisible();
  for (const context of contexts) await context.close();
});
