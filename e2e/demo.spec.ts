import { expect, test, type Page } from '@playwright/test'

const title = '온보딩 화면 UI 디자인'
const first = (page: Page) => page.getByRole('region', { name: '한지우의 화면' })
const second = (page: Page) => page.getByRole('region', { name: '김서윤의 화면' })
const select = (page: Page) => second(page).getByRole('combobox', { name: title + ' 상태' })

test('체험에서 두 클라이언트의 변경은 양방향으로 동기화되고 기존 보드는 유지된다', async ({
  page,
  request,
}) => {
  const before = await (await request.get('/api/board')).json()
  await page.goto('/')
  await page.getByRole('link', { name: '협업 체험' }).click({ timeout: 4000 })
  await expect(page).toHaveURL(/\/demo\?room=[0-9a-f-]+/)
  await expect(select(page)).toHaveValue('doing')
  await first(page).getByRole('button', { name: '검토 중', exact: true }).click()
  await expect(select(page)).toHaveValue('review')
  await expect(page.getByRole('status').filter({ hasText: /김서윤.*ms/ })).toBeVisible()
  await select(page).selectOption('done')
  await expect(first(page).getByRole('button', { name: '완료', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('status').filter({ hasText: /한지우.*ms/ })).toBeVisible()
  await page.reload()
  await expect(select(page)).toHaveValue('done')
  const previous = page.url()
  await page.getByRole('button', { name: '처음부터' }).click()
  await expect(page).not.toHaveURL(previous)
  await expect(select(page)).toHaveValue('doing')
  expect(await (await request.get('/api/board')).json()).toEqual(before)
  await page.getByRole('link', { name: '워크스페이스로 돌아가기' }).click()
  await expect(page.getByRole('heading', { name: 'Orbit 앱 리뉴얼' })).toBeVisible()
})

test('체험용 문서의 실제 두 편집기가 독립적인 초안을 주고받는다', async ({ page }) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: '공동 문서' }).click({ timeout: 4000 })
  const a = first(page).getByLabel('프로젝트 노트 편집')
  const b = second(page).getByLabel('프로젝트 노트 편집')
  await a.focus()
  await page.keyboard.insertText('첫 번째 회의 안건\n')
  await expect(b).toContainText('첫 번째 회의 안건')
  await b.focus()
  await page.keyboard.insertText('두 번째 의견\n')
  await expect(a).toContainText('두 번째 의견')
  await page.getByRole('button', { name: '처음부터' }).click()
  await expect(first(page).getByLabel('프로젝트 노트 편집')).toContainText('이번 주 목표')
  await expect(first(page).getByLabel('프로젝트 노트 편집')).not.toContainText('두 번째 의견')
})

test('모바일에서도 목록을 통해 상세 작업을 고르고 상태를 수정할 수 있다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/demo')
  const next = '푸시 알림 설정 화면 설계'
  await second(page).getByRole('button', { name: next, exact: true }).click({ timeout: 4000 })
  await expect(first(page).getByRole('heading', { name: next })).toBeVisible()
  await first(page).getByRole('button', { name: '진행 중', exact: true }).click()
  await expect(second(page).getByRole('combobox', { name: next + ' 상태' })).toHaveValue('doing')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
