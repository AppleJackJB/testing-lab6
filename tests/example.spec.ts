
import { test, expect, Page } from '@playwright/test';

const NAME = process.env.STUDENT_NAME!;
const GROUP = process.env.STUDENT_GROUP!;
const ADDRESS = 'Москва, улица Авиамоторная, дом 1';

// Подготовка чистого рабочего пространства перед каждым тестом.
test.beforeEach(async ({ request }) => {
  const loginResponse = await request.post('/api/v1/auth/login', {
    data: {
      username: NAME,
      group: GROUP,
    },
  });

  if (!loginResponse.ok()) {
    const errorBody = await loginResponse.text();
    throw new Error(
      `Ошибка API авторизации: статус ${loginResponse.status()}, ответ: ${errorBody}`
    );
  }

  const loginData = await loginResponse.json();
  const token = loginData.access_token;

  expect(token, 'API не вернул токен авторизации').toBeTruthy();

  const resetResponse = await request.post('/api/v1/workspace/reset', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    data: {
      confirm: true,
    },
  });

  expect(
    resetResponse.status(),
    'Не удалось сбросить тестовое рабочее пространство'
  ).toBe(204);
});

async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('ФИО').fill(NAME);
  await page.getByLabel('Группа').fill(GROUP);
  await page.getByRole('button', { name: 'Войти в магазин' }).click();
}

async function clearCart(page: Page) {
  await page.goto('/cart');

  await expect(
    page.getByRole('heading', { name: 'Корзина' })
  ).toBeVisible();

  for (const productId of ['p02', 'p03']) {
    const item = page.getByTestId(`cart-item-${productId}`);

    if (await item.count()) {
      await item.getByRole('button', { name: /удалить/i }).click();
      await expect(item).toHaveCount(0);
    }
  }

  const removePromo = page.getByRole('button', {
    name: /удалить промокод/i,
  });

  if (await removePromo.count()) {
    await removePromo.click();
  }
}

async function addThreeLamps(page: Page) {
  await page.goto('/products/p02');
  await page.getByLabel('Количество').fill('3');

  await page.getByRole('button', {
    name: 'Добавить в корзину',
  }).click();

  await page.goto('/cart');

  await expect(
    page.getByTestId('cart-item-p02')
  ).toBeVisible();
}

async function createOrder(page: Page) {
  await page.getByLabel('Имя получателя').fill(NAME);
  await page.getByLabel('Адрес доставки').fill(ADDRESS);

  await page.getByRole('button', {
    name: 'Оформить заказ',
  }).click();

  await expect(page).toHaveURL(/\/orders\/.+/);
  await expect(
    page.getByText('Заказ успешно оформлен')
  ).toBeVisible();

  return page.url().split('/').pop()!;
}

function normalize(text: string) {
  return text.replace(/\s+/g, ' ').trim();
}

// T01. Вход и выход из магазина.
test('T01 — Вход и выход из магазина', async ({ page }) => {
  await login(page);

  await expect(page.getByText(NAME, { exact: true })).toBeVisible();
  await expect(page.getByText(GROUP, { exact: true })).toBeVisible();

  await page.getByText('Выйти', { exact: true }).click();

  await expect(page.getByLabel('ФИО')).toBeVisible();
  await expect(page.getByLabel('Группа')).toBeVisible();
});

// T02. Поиск настольной лампы.
test('T02 — Поиск настольной лампы и проверка цены', async ({ page }) => {
  await login(page);

  await page.locator('input').nth(0).fill('Настольная');
  await page.getByLabel('Категория').selectOption({
    label: 'Электроника',
  });

  await page.getByRole('button', { name: 'Найти' }).click();

  await expect(page.getByText('Настольная лампа')).toBeVisible();
  await page.getByText('Настольная лампа').click();

  await expect(page.getByText('1 000,00 ₽')).toBeVisible();
});

// T03. Удаление промокода — вариант 8.
test('T03 — Удаление промокода пересчитывает скидку и доставку', async ({ page }) => {
  await login(page);
  await clearCart(page);
  await addThreeLamps(page);

  // Расчёт до применения промокода.
  const beforePromo = normalize(await page.locator('body').innerText());
  console.log('T03 — ДО промокода:', beforePromo);

  expect(beforePromo).toMatch(/Товары\s+3 000,00 ₽/);
  expect(beforePromo).toMatch(/Скидка\s+0,00 ₽/);
  expect(beforePromo).toMatch(/Доставка\s+0,00 ₽/);
  expect(beforePromo).toMatch(/Итого\s+3 000,00 ₽/);

  // Применяем промокод.
  await page.locator('input').last().fill('STUDENT10');
  await page.getByRole('button', { name: 'Применить' }).click();

  await expect(
    page.locator('span').getByText('STUDENT10', { exact: true })
  ).toBeVisible();

  // Расчёт с промокодом.
  const withPromo = normalize(await page.locator('body').innerText());
  console.log('T03 — С ПРОМОКОДОМ:', withPromo);

  expect(withPromo).toMatch(/Скидка\s+−300,00 ₽/);
  expect(withPromo).toMatch(/Доставка\s+300,00 ₽/);
  expect(withPromo).toMatch(/Итого\s+3 000,00 ₽/);

  // Удаляем промокод.
  await page.getByRole('button', {
    name: /удалить промокод/i,
  }).click();

  // Расчёт после удаления промокода.
  const afterPromo = normalize(await page.locator('body').innerText());
  console.log('T03 — ПОСЛЕ УДАЛЕНИЯ:', afterPromo);

  expect(afterPromo).toMatch(/Скидка\s+0,00 ₽/);
  expect(afterPromo).toMatch(/Доставка\s+0,00 ₽/);
  expect(afterPromo).toMatch(/Итого\s+3 000,00 ₽/);
});

// T04. Имя из пробелов.
test('T04 — Оформление заказа с именем из пробелов отклоняется', async ({ page }) => {
  await login(page);
  await clearCart(page);
  await addThreeLamps(page);

  await page.getByLabel('Имя получателя').fill('     ');
  await page.getByLabel('Адрес доставки').fill(ADDRESS);

  await page.getByRole('button', {
    name: 'Оформить заказ',
  }).click();

  await expect(page).toHaveURL(/\/cart/);
  await expect(page.getByTestId('cart-item-p02')).toBeVisible();
});

// T05. Заказ без промокода.
test('T05 — Оформление заказа с тремя лампами без промокода', async ({ page }) => {
  await login(page);
  await clearCart(page);
  await addThreeLamps(page);

  await expect(
    page.getByTestId('cart-item-p02').getByText('3 000,00 ₽')
  ).toBeVisible();

  const orderId = await createOrder(page);
  console.log('ID заказа:', orderId);

  const orderText = normalize(await page.locator('body').innerText());
  console.log('Содержимое заказа:', orderText);

  expect(orderText).toContain('Настольная лампа');
  expect(orderText).toContain('3 000,00 ₽');
  expect(orderText).toMatch(/Скидка\s+−0,00 ₽/);
  expect(orderText).toMatch(/Доставка\s+0,00 ₽/);
  expect(orderText).toMatch(/Итого\s+3 000,00 ₽/);

  await page.goto('/cart');

  await expect(
    page.getByRole('heading', { name: 'Корзина' })
  ).toBeVisible();

  await expect(
    page.getByTestId('cart-item-p02')
  ).toHaveCount(0);
});

// T06. Новый заказ не изменяет предыдущий.
test('T06 — Новый заказ с промокодом не изменяет предыдущий заказ', async ({ page }) => {
  await login(page);
  await clearCart(page);
  await addThreeLamps(page);

  const previousOrderId = await createOrder(page);
  const previousOrderUrl = `/orders/${previousOrderId}`;
  const previousOrderText = normalize(
    await page.locator('body').innerText()
  );

  console.log('ID предыдущего заказа:', previousOrderId);

  await addThreeLamps(page);

  await page.locator('input').last().fill('STUDENT10');
  await page.getByRole('button', { name: 'Применить' }).click();

  const newCartText = normalize(await page.locator('body').innerText());

  expect(newCartText).toMatch(/Скидка\s+−300,00 ₽/);
  expect(newCartText).toMatch(/Доставка\s+300,00 ₽/);
  expect(newCartText).toMatch(/Итого\s+3 000,00 ₽/);

  const newOrderId = await createOrder(page);
  console.log('ID нового заказа:', newOrderId);

  await page.goto(previousOrderUrl);

  await expect(
    page.getByText('Заказ успешно оформлен')
  ).toBeVisible();

  const previousOrderTextAfter = normalize(
    await page.locator('body').innerText()
  );

  expect(previousOrderTextAfter).toBe(previousOrderText);
});
