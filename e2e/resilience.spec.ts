import { test, expect } from '@playwright/test'

test('같은 브라우저에서 세 문서 창이 열려 있어도 저장과 협업이 멈추지 않는다', async ({ context, page }) => {
  const tabs = [page, await context.newPage(), await context.newPage()]
  for (const [index, tab] of tabs.entries()) {
    await tab.goto('/?p=studio&view=notes&as=u' + (index + 1), { waitUntil: 'domcontentloaded' })
    await expect(tab.getByLabel('프로젝트 노트 편집')).toBeVisible()
  }
  const text = '세 창 간 전달 확인 ' + Date.now()
  await page.getByLabel('프로젝트 노트 편집').focus()
  await page.keyboard.insertText(text + '\n')
  await expect(tabs[1].getByLabel('프로젝트 노트 편집')).toContainText(text, { timeout: 4500 })
  await expect(tabs[2].getByLabel('프로젝트 노트 편집')).toContainText(text)
})

test('브라우저 설정 저장이 거부돼도 활동 기록이 열리고 오류가 발생하지 않는다', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Storage disabled', 'SecurityError')
    }
  })
  await page.goto('/')
  await expect(page.getByText('실시간 동기화', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '활동 기록' }).click()
  await expect(page.getByRole('dialog', { name: '활동 기록' })).toBeVisible()
  expect(errors).toEqual([])
})

test('다른 사용자가 삭제한 작업을 편집 중인 사람에게 즉시 알린다', async ({ page, request }) => {
  const board = await (await request.get('/api/board')).json()
  const task = board.tasks.find((t: { id: string }) => t.id === 'orbit-21')
  await page.goto('/')
  await expect(page.getByText('실시간 동기화', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: task.title, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '작업 상세' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('작업 제목').fill('아직 저장하지 않은 제목')
  const r = await request.post('/api/board', {
    data: { actor: 'u2', action: { type: 'remove', id: task.id, version: task.version } },
  })
  expect(r.ok()).toBe(true)
  await expect(dialog.getByText(/삭제된 작업|작업을 삭제|삭제되었습니다/).first()).toBeVisible({
    timeout: 4000,
  })
  await expect(dialog.getByLabel('작업 제목')).toHaveValue('아직 저장하지 않은 제목')
  await expect(dialog.getByRole('button', { name: '변경사항 저장' })).toBeDisabled()
})

test('뒤로 가기를 취소하면 수정 중인 작업과 주소가 유지된다', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('실시간 동기화', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '목록', exact: true }).click()
  await page
    .getByRole('table', { name: '작업 목록' })
    .getByRole('button', { name: /푸시 알림 설정 화면 설계/ })
    .click()
  const input = page.getByLabel('작업 제목', { exact: true })
  await input.fill('로컬에서 수정한 작업')
  const editingUrl = page.url()
  page.once('dialog', (dialog) => dialog.dismiss())
  await page.goBack()
  await expect(input).toHaveValue('로컬에서 수정한 작업', { timeout: 3000 })
  await expect(page).toHaveURL(editingUrl)
  page.once('dialog', (dialog) => dialog.accept())
  await page.goBack()
  await expect(input).toHaveCount(0)
  await expect(page.getByRole('region', { name: '할 일' })).toBeVisible()
})

test('문서 창에서 프로젝트 권한이 변경되면 새 권한도 실시간으로 적용된다', async ({ page, request }) => {
  await page.goto('/?view=notes&p=studio&as=u4')
  const editor = page.getByLabel('프로젝트 노트 편집')
  const role = async (value: 'viewer' | 'editor') => {
    const r = await request.post('/api/board', {
      data: { actor: 'u1', action: { type: 'role', projectId: 'studio', memberId: 'u4', role: value } },
    })
    expect(r.ok()).toBe(true)
  }
  await expect(editor).toBeVisible()
  try {
    await role('viewer')
    await expect(editor).toHaveCount(0)
    await expect(page.getByRole('article', { name: '노트 미리보기' })).toBeVisible()
  } finally {
    await role('editor')
  }
  await expect(editor).toBeVisible()
})
