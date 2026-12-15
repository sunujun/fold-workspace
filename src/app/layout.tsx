import type { Metadata } from 'next'
import './globals.css'
export const metadata: Metadata = {
  title: 'Fold · 팀 워크스페이스',
  description: '작업과 일정, 프로젝트 문서를 팀원과 실시간으로 공유하세요.',
}
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  )
}
