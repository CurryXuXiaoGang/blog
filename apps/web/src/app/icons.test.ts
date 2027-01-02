// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

describe('页面带站点图标', () => {
  test.each([
    ['favicon.ico', 'f04cc84721ee0b804993c78581bbf79e31219ea251188ec1858b970ea01c529e'],
    ['icon.svg', '96d8be7e43404304d3d6c81c5b924e1d96b2cc696579f9796402abf61b661d60'],
    ['apple-icon.png', 'c7ed9e1342ec5ec8232a57bf844e6c78ea582df53652bdb78036f76a453bf94e'],
  ])('%s 与选定的图一字节不差', (name, sha256) => {
    const bytes = readFileSync(join(import.meta.dirname, name))

    expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha256)
  })
})
