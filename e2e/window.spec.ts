import { test, expect } from '@playwright/test'
import { initialFields } from '../src/lib/meta'

test('긴 칸반 열의 마지막 카드에 접근하고 검색 80건 뒤의 항목도 열 수 있다', async ({ page, request }) => {
  const projectId = 'dense'
  async function write(action: object) {
    const response = await request.post('/api/board', { data: { actor: 'u1', action } })
    expect(response.ok()).toBe(true)
    await response.dispose()
  }
  await write({ type: 'project', id: projectId, name: '대규모 작업 점검', color: '#6157e9', prefix: 'DENSE' })
  for (let i = 0; i < 95; i++) {
    await write({
      type: 'create',
      id: 'dense-' + i,
      projectId,
      fields: {
        ...initialFields('todo'),
        title: '일괄 작업 ' + i,
        assignee: 'u1',
        cover: i % 4 === 0 ? '/covers/orbit.svg' : '',
        checks: i % 2 ? [] : [{ id: 'test', done: false, text: '완료 확인' }],
      },
    })
  }
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/?p=dense')
  await expect(page.getByText('실시간 동기화', { exact: true })).toBeVisible()
  const area = page.locator('.workArea.board')
  expect(await area.locator('[data-task]').count()).toBeLessThan(30)
  const name = '일괄 작업 0'
  const tail = page.getByRole('button', { name, exact: true })
  await expect(tail).toHaveCount(0)
  await expect(async () => {
    await area.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await expect(tail).toBeInViewport({ timeout: 800 })
  }).toPass({ timeout: 5000 })
  await tail.click()
  const dialog = page.getByRole('dialog', { name: '작업 상세' })
  await expect(dialog.getByLabel('작업 제목')).toHaveValue(name)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '검색', exact: true }).click()
  await page.getByRole('textbox', { name: '작업 검색' }).fill('일괄 작업')
  await page.getByRole('button', { name: /작업 더 보기/ }).click()
  await page.getByRole('dialog', { name: '통합 검색' }).getByText(name, { exact: true }).click()
  await expect(dialog.getByLabel('작업 제목')).toHaveValue(name)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '필터', exact: true }).click()
  await page.getByRole('combobox', { name: '상태', exact: true }).selectOption('done')
  await page.getByRole('button', { name: '결과 0개 보기' }).click()
  await page.getByRole('button', { name: '필터 초기화' }).click()
  await expect(page.getByRole('button', { name: '일괄 작업 94', exact: true })).toBeInViewport()
  expect(errors).toEqual([])
})
