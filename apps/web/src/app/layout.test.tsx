import React from 'react'
import { describe, it, expect } from 'vitest'
import SiteFooter from '@/components/SiteFooter'
import RootLayout from './layout'

describe('布局', () => {
  it('布局：html 的 lang 为 zh-CN，跳到正文是 body 的第一个子元素', () => {
    // Call directly — do not render <html> into jsdom
    const element = RootLayout({ children: React.createElement('div') }) as React.ReactElement<{
      lang: string
      children: React.ReactElement<{ children: React.ReactElement[] }>
    }>

    // <html lang="zh-CN">
    expect(element.type).toBe('html')
    expect(element.props.lang).toBe('zh-CN')

    // <body> is the single child of <html>
    const body = element.props.children as React.ReactElement<{
      children: React.ReactElement[]
    }>
    expect(body.type).toBe('body')

    // First child of <body> is the skip link
    const bodyChildren = Array.isArray(body.props.children)
      ? body.props.children
      : [body.props.children]

    const skipLink = bodyChildren[0] as React.ReactElement<{
      href: string
      children: string
    }>
    expect(skipLink.type).toBe('a')
    expect(skipLink.props.href).toBe('#main')
    expect(skipLink.props.children).toBe('跳到正文')
  })

  it('布局：body 的最后一个子元素是页脚', () => {
    const element = RootLayout({ children: React.createElement('div') }) as React.ReactElement<{
      children: React.ReactElement<{ children: React.ReactElement[] }>
    }>
    const bodyChildren = element.props.children.props.children
    expect(bodyChildren[bodyChildren.length - 1]?.type).toBe(SiteFooter)
  })
})
