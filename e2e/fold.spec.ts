import { randomUUID } from 'node:crypto'
import { expect, test as base, type Page } from '@playwright/test'

// A second, independent user cannot see the first user's browser storage.
const test = base.extend<{ peer: Page }>({
  peer: async ({ browser, baseURL }, use) => {
    const context = await browser.newContext({ baseURL, locale: 'ko-KR', timezoneId: 'Asia/Seoul' })
    try {
      await use(await context.newPage())
    } finally {
      await context.close()
    }
  },
})

function card(page: Page, lane: string, title: string) {
  return page
    .getByRole('region', { name: lane, exact: true })
    .getByRole('button', { name: title, exact: true })
}

test('두 창에 작업과 상태 변경이 바로 반영되고 새로고침 후에도 유지된다', async ({ page, peer }) => {
  const title = '사용성 테스트 준비 ' + randomUUID().slice(0, 8)
  await Promise.all([page.goto('/'), peer.goto('/?as=u2')])
  await expect(peer.getByRole('button', { name: '할 일에 작업 추가' })).toBeVisible()
  await expect(card(peer, '할 일', title)).toHaveCount(0)

  // The project action precedes each column's own add button.
  await page.getByRole('button', { name: '작업 추가', exact: true }).first().click()
  const create = page.getByRole('dialog', { name: '새 작업' })
  await create.getByLabel('작업 제목').fill(title)
  await create.getByLabel('작업 설명').fill('**테스트 대상**을 정리합니다.')
  await create.getByLabel('상태', { exact: true }).selectOption({ label: '할 일' })
  await create.getByRole('button', { name: '작업 만들기' }).click()
  await expect(create).toBeHidden()
  await expect(card(page, '할 일', title)).toBeVisible()
  await expect(card(peer, '할 일', title)).toBeVisible()

  await card(peer, '할 일', title).click()
  const detail = peer.getByRole('dialog', { name: '작업 상세' })
  await expect(detail.getByLabel('작업 제목')).toHaveValue(title)
  await expect(detail.getByText('테스트 대상', { exact: true })).toBeVisible()
  await detail.getByLabel('상태', { exact: true }).selectOption({ label: '진행 중' })
  await detail.getByRole('button', { name: '변경사항 저장' }).click()
  await expect(detail).toBeHidden()
  await expect(card(peer, '진행 중', title)).toBeVisible()
  await expect(card(page, '진행 중', title)).toBeVisible()
  await expect(card(page, '할 일', title)).toHaveCount(0)

  await page.reload()
  await expect(card(page, '진행 중', title)).toBeVisible()
  await page.goto('/?view=list')
  const list = page.getByRole('table', { name: '작업 목록' })
  const row = list.getByRole('row').filter({ hasText: title })
  await expect(row).toHaveCount(1)
  await expect(row.getByRole('combobox', { name: title + ' 상태' })).toHaveValue('doing')
})

test('읽기 전용 멤버는 작업과 체크리스트를 볼 수 있지만 수정할 수 없다', async ({ page }) => {
  await page.goto('/?as=u5')
  const title = '푸시 알림 설정 화면 설계'
  await expect(card(page, '할 일', title)).toBeVisible()
  await expect(page.getByRole('button', { name: /작업 추가/ })).toHaveCount(0)
  await card(page, '할 일', title).click()
  const dialog = page.getByRole('dialog', { name: '작업 상세' })
  await expect(dialog.getByRole('heading', { name: title })).toBeVisible()
  await expect(dialog.getByText('읽기 전용', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('checkbox', { name: '알림 항목 분류' })).toBeDisabled()
  await expect(dialog.getByRole('textbox')).toHaveCount(0)
  await expect(dialog.getByRole('combobox')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /변경사항 저장|작업 삭제|댓글 등록/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('편집자가 추가한 노트 제목이 읽기 전용 창에도 표시된다', async ({ page, peer }) => {
  await Promise.all([page.goto('/?as=u2&view=notes'), peer.goto('/?as=u5&view=notes')])
  const reader = peer.getByRole('article', { name: '노트 미리보기' })
  await expect(reader).toBeVisible()
  await expect(peer.getByLabel('프로젝트 노트 편집')).toHaveCount(0)
  const editor = page.getByLabel('프로젝트 노트 편집')
  const heading = '회의 결과 ' + randomUUID().slice(0, 8)
  await editor.focus()
  // The fresh editor starts at offset zero. Keep the original first heading on its own line.
  await page.keyboard.insertText('## ' + heading + '\n\n')
  await expect(reader.getByRole('heading', { name: 'Orbit 앱 리뉴얼 회의 노트', exact: true })).toBeVisible()
  const sharedHeading = reader.getByRole('heading', { name: heading, exact: true })
  await expect(sharedHeading).toBeVisible()
  await peer.reload()
  await expect(sharedHeading).toBeVisible()
})

test('마우스로 카드를 옮긴 뒤 실행 취소하면 상대 창에서도 원래 위치로 돌아온다', async ({ page, peer }) => {
  await Promise.all([page.goto('/'), peer.goto('/?as=u2')])
  const source = '검색 API 응답 속도 개선'
  await expect(page.getByText('실시간 동기화', { exact: true })).toBeVisible()
  await expect(card(peer, '할 일', source)).toBeVisible()
  await card(page, '할 일', source).dragTo(card(page, '완료', '핵심 사용자 여정 지도 작성'), { steps: 15 })
  await expect(card(peer, '완료', source)).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '‘완료’ 열로 이동했습니다.' })).toBeVisible()
  await page.getByRole('button', { name: '실행 취소' }).click()
  await expect(card(peer, '할 일', source)).toBeVisible()
  await expect(card(page, '완료', source)).toHaveCount(0)
})

test('휴대폰 화면에서 카드 상세와 목록, 타임라인을 열어도 페이지가 가로로 넘치지 않는다', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const title = '푸시 알림 설정 화면 설계'
  const checkWidth = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  }
  await checkWidth()
  await card(page, '할 일', title).click()
  await expect(page.getByRole('dialog', { name: '작업 상세' })).toBeVisible()
  await checkWidth()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '목록', exact: true }).click()
  await expect(page.getByRole('table', { name: '작업 목록' })).toBeVisible()
  await checkWidth()
  await page.getByRole('button', { name: '타임라인', exact: true }).click()
  await expect(page.getByText(title, { exact: true }).first()).toBeVisible()
  await checkWidth()
})

test('첫 HTML부터 공유 주소의 읽기 전용 권한을 반영한다', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false })
  try {
    await page.goto('/?as=u5')
    await expect(card(page, '할 일', '푸시 알림 설정 화면 설계')).toBeVisible()
    await expect(page.getByRole('button', { name: /작업 추가/ })).toHaveCount(0)
  } finally {
    await page.close()
  }
})

test('실시간 연결이 완전히 끊어지면 다시 연결해 누락된 변경을 가져온다', async ({ page, peer }) => {
  let rejected = true
  await page.route('**/api/events?*', (route) =>
    rejected ? route.fulfill({ status: 204 }) : route.continue(),
  )
  await Promise.all([page.goto('/'), peer.goto('/?as=u2')])
  await expect(peer.getByText('실시간 동기화', { exact: true })).toBeVisible()
  const title = '사용자 인터뷰 질문지 작성'
  await card(peer, '할 일', title).press('Alt+ArrowRight')
  await expect(peer.getByRole('button', { name: '실행 취소' })).toBeVisible()
  rejected = false
  await expect(page.getByText('실시간 동기화', { exact: true })).toBeVisible()
  await expect(card(page, '진행 중', title)).toBeVisible()
})

test('두 편집자가 같은 위치에 동시에 입력해도 양쪽 글이 합쳐지고 저장된다', async ({ page, peer }) => {
  // Hold the two writes until both users have edited the same revision.
  let release!: () => void
  const ready = new Promise<void>((resolve) => {
    release = resolve
  })
  let submitted = 0
  const open = async (tab: Page, actor: string) => {
    await tab.route('**/api/notes', async (route) => {
      if (route.request().method() === 'POST') {
        submitted += 1
        if (submitted === 2) release()
        await ready
      }
      await route.continue()
    })
    await tab.goto('/?p=prism&view=notes&as=' + actor)
    await tab.getByLabel('프로젝트 노트 편집').focus()
  }
  await Promise.all([open(page, 'u1'), open(peer, 'u2')])
  const prefix = randomUUID().slice(0, 8)
  const left = '디자인 토큰 ' + prefix
  const right = '컬러 가이드 ' + prefix
  await Promise.all([page.keyboard.insertText(left + '\n\n'), peer.keyboard.insertText(right + '\n\n')])
  const preview = (tab: Page) => tab.getByRole('article', { name: '노트 미리보기' })
  for (const tab of [page, peer]) {
    await expect(preview(tab)).toContainText(left)
    await expect(preview(tab)).toContainText(right)
    await expect(tab.getByText('저장됨', { exact: true })).toBeVisible()
  }
  const merged = await preview(page).innerText()
  await expect(preview(peer)).toHaveText(merged, { useInnerText: true })
  await page.reload()
  await expect(preview(page)).toHaveText(merged, { useInnerText: true })
})

test('서버가 이동을 거부하면 즉시 옮겨 놓은 카드가 원래 열로 돌아온다', async ({ page }) => {
  let release!: () => void
  const ready = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/board', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await ready
    return route.fulfill({ status: 409, json: { error: '다른 멤버가 먼저 수정했습니다.' } })
  })
  await page.goto('/')
  await expect(page.getByText('실시간 동기화', { exact: true })).toBeVisible()
  const title = '푸시 알림 설정 화면 설계'
  await card(page, '할 일', title).press('Alt+ArrowRight')
  try {
    await expect(card(page, '진행 중', title)).toBeVisible()
  } finally {
    release()
  }
  await expect(page.getByText('다른 멤버가 먼저 수정했습니다.', { exact: true })).toBeVisible()
  await expect(card(page, '할 일', title)).toBeVisible()
  await expect(card(page, '진행 중', title)).toHaveCount(0)
})
