'use client'

import { useState, useRef, useCallback, useEffect } from 'react'

export interface CooldownState {
  secondsLeft: number
  label: string
  start: (seconds: number) => void
}

export function useCooldown(): CooldownState {
  const [secondsLeft, setSecondsLeft] = useState(0)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const start = useCallback((seconds: number) => {
    // Only accepts 1–60 seconds; values outside this range are ignored
    if (seconds < 1 || seconds > 60) return

    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current)
    }

    setSecondsLeft(seconds)

    intervalRef.current = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (intervalRef.current !== null) {
            clearInterval(intervalRef.current)
            intervalRef.current = null
          }
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }, [])

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current)
      }
    }
  }, [])

  const label = secondsLeft > 0 ? `${secondsLeft} 秒后重发` : '获取验证码'

  return { secondsLeft, label, start }
}
