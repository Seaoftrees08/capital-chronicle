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
  await a.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } });
  });
  const errors: string[] = [];
  a.on('pageerror', error => errors.push(error.message)); b.on('pageerror', error => errors.push(error.message));
  const room = await invite(a, '青 A');
  await a.getByRole('button', { name: '招待URLをコピー' }).click();
  const inviteCopy = a.getByText('招待URLをコピーしました', { exact: true });
  await expect(inviteCopy).toBeVisible();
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
  await expect(inviteCopy).toHaveCount(0);
  await expect(b.getByRole('img', { name: '戦場の盤面' })).toBeVisible();
  const board = b.getByRole('img', { name: '戦場の盤面' });
  await board.evaluate(canvas => {
    const bounds = canvas.parentElement!.getBoundingClientRect();
    // Dispatch to the canvas to reproduce implicit touch pointer capture at the clipped edge.
    const sendTouch = (type: string, clientX: number, clientY: number) => canvas.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerId: 4, pointerType: 'touch', isPrimary: true, button: 0,
      clientX, clientY,
    }));
    sendTouch('pointerdown', bounds.right - 3, bounds.top + 40);
    sendTouch('pointermove', bounds.right + 2, bounds.top + 40);
    sendTouch('pointerup', bounds.right + 2, bounds.top + 40);
    sendTouch('pointerdown', bounds.left + 7, bounds.top + 7);
    sendTouch('pointermove', bounds.left + 2, bounds.top + 2);
    sendTouch('pointerup', bounds.left + 2, bounds.top + 2);
  });
  await expect(b.getByRole('heading', { name: '命令' })).toBeVisible();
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
  await expect(inviteCopy).toHaveCount(0);
  expect(errors).toEqual([]);
  await desktop.close(); await phone.close();
});

test('direct room ID, spectator rights, and observer invalid commands', async ({ browser, baseURL }) => {
  const contexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext({ baseURL })));
  const [a, b, c] = await Promise.all(contexts.map(context => context.newPage()));
  await a.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('Clipboard unavailable'); } } });
  });
  const room = await invite(a, 'Host');
  await a.getByRole('button', { name: '招待URLをコピー' }).click();
  const inviteFallback = a.getByText(`${new URL(a.url()).origin}/join/${room}`, { exact: true });
  await expect(inviteFallback).toBeVisible();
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
  await expect(inviteFallback).toHaveCount(0);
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

test('joins by desktop invite and compact touch room ID with the dark theme', async ({ browser, baseURL }) => {
  const host = await browser.newPage({ baseURL });
  const invitee = await browser.newPage({ baseURL });
  const phone = await browser.newPage({ baseURL, viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const roomId = await invite(host, 'Host');
  await invitee.goto(`/join/${roomId}`);
  await invitee.getByLabel('表示名').fill('Desktop');
  await invitee.getByRole('button', { name: '参加する' }).click();
  await expect(invitee.getByRole('heading', { name: 'ロビー' })).toBeVisible();

  await phone.goto('/');
  const root = phone.locator('html');
  await expect(root).toHaveCSS('--md-surface', '#101513');
  await phone.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveCSS('--md-surface', '#f5fbf7');
  await phone.emulateMedia({ colorScheme: 'dark' });
  await phone.getByLabel('表示名').fill('Touch');
  await phone.getByLabel('ルーム ID').fill(roomId);
  const join = phone.getByRole('button', { name: '参加する' });
  expect((await join.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await join.tap();
  await expect(phone.getByRole('heading', { name: 'ロビー' })).toBeVisible();
  await expect(phone.getByRole('banner')).toContainText(roomId);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  for (const player of [host, invitee]) await player.getByRole('button', { name: '準備完了', exact: true }).click();
  await phone.getByRole('button', { name: '準備完了', exact: true }).tap();
  for (const name of ['Host', 'Desktop', 'Touch']) {
    await expect(host.getByRole('listitem').filter({ hasText: name })).toContainText('準備完了');
  }
  await host.getByRole('button', { name: '試合開始' }).click();
  const battlefield = phone.getByRole('group', { name: '盤面操作' });
  await expect(battlefield).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  expect(await battlefield.evaluate(viewport => viewport.scrollWidth > viewport.clientWidth)).toBe(true);
  await phone.getByRole('button', { name: 'Capital Chronicle' }).tap();
  await expect(phone).toHaveURL(/\/$/);
  await host.close(); await invitee.close(); await phone.close();
});

test('operates the battlefield with a keyboard and ignores a drag returning to its origin', async ({ page }) => {
  await invite(page, 'Keyboard host');
  await page.getByRole('button', { name: '準備完了', exact: true }).click();
  await page.getByRole('button', { name: '試合開始' }).click();
  const surface = page.getByRole('img', { name: '戦場の盤面' });
  await expect(surface).toBeVisible();
  const bounds = (await surface.boundingBox())!;
  const point = { x: bounds.x + bounds.width / 4, y: bounds.y + bounds.height / 4 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 36, point.y);
  await page.mouse.move(point.x, point.y);
  await page.mouse.up();
  await expect(page.getByRole('heading', { name: '命令' })).toBeVisible();

  const board = page.getByRole('group', { name: '盤面操作' });
  const selectionStatus = page.getByRole('complementary').getByRole('status');
  await expect(selectionStatus).toHaveText('');
  await board.focus();
  await board.press('Enter');
  await expect(page.getByRole('heading', { name: /歩兵 · 耐久/ })).toBeVisible();
  await expect(selectionStatus).toContainText('3列 7行（セル 116）');
  await board.press('ArrowRight');
  await expect(page.getByRole('status').filter({ hasText: /4列 7行（セル 117）、平地/ }).first()).toBeAttached();
  await board.press('Enter');
  await expect(page.getByRole('heading', { name: '4列 7行（セル 117） · 平地' })).toBeVisible();
  await expect(page.getByText('部隊の現在地：4列 7行（セル 117）')).toBeVisible();
  await board.press('Escape');
  await expect(page.getByRole('heading', { name: /歩兵 · 耐久/ })).toHaveCount(0);
  await board.press('Tab');
  await expect(board).not.toBeFocused();

  await page.getByText('座標でセルを選ぶ', { exact: true }).click();
  await expect(page.getByText('左上は1列 1行。盤面は19列 × 15行です。')).toBeVisible();
  await page.getByRole('spinbutton', { name: '列' }).fill('4');
  await page.getByRole('spinbutton', { name: '行' }).fill('7');
  await page.getByRole('button', { name: 'セルを選択', exact: true }).click();
  await expect(page.getByRole('heading', { name: /歩兵 · 耐久/ })).toBeVisible();
  await page.getByRole('spinbutton', { name: '行' }).fill('8');
  await page.getByRole('button', { name: 'セルを選択', exact: true }).click();
  await expect(page.getByText('部隊の現在地：4列 8行（セル 136）')).toBeVisible();
});
