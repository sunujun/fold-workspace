'use client'

import { useEffect } from 'react'

export default function ExtendedFonts() {
  useEffect(() => {
    // The UI subset is in the critical CSS. Fetch the full Unicode map for
    // user-written text after hydration so it doesn't block first paint.
    void import('./extended-fonts.css').catch(() => {
      // The system font stack still renders user content if loading fails.
    })
  }, [])
  return null
}
