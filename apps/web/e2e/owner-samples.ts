/**
 * The three made-up articles of the owner-approved mockup, for the screenshots the owner
 * reviews. Nothing here is real content.
 */
import type { SeedPost } from './seed'

const lines = (...parts: string[]) => parts.join('\n')

export const OWNER_SAMPLES: SeedPost[] = [
  {
    slug: 'login',
    title: '示例：三个网站共用一套登录',
    summary: '登录服务只负责签发令牌，其他网站只校验，不保存密码。',
    publishedAt: '2026-12-12T04:00:00Z',
    body: '登录服务只负责签发令牌，其他网站只校验。',
  },
  {
    slug: 'spec-first',
    title: '示例：让 AI 先写规格，再写代码',
    summary: '一套可以照着做的流程：先定要做什么，再拆任务，最后逐条验收。',
    publishedAt: '2026-12-20T04:00:00Z',
    body: '把想要的结果写成几条能验收的话，再开始动手。',
  },
  {
    slug: 'hosting-cost',
    title: '示例：把个人博客搬上 AWS，每月花多少钱',
    summary: '从域名、负载均衡到容器，把每一项费用拆开算，再看哪些能省。',
    publishedAt: '2026-12-27T04:00:00Z',
    body: lines(
      '个人博客访问量不大，费用却不一定低。动手之前先把要用的服务列清楚，再一项一项看钱花在哪里。',
      '',
      '## 一、先列出要用的服务',
      '',
      '一个能公开访问的站点，至少需要域名、证书、入口和运行程序的地方。发布前先在本机把检查跑一遍：',
      '',
      '```bash',
      'make check',
      'make e2e',
      '```',
      '',
      '## 二、每一项花多少',
      '',
      '有的服务按小时收费，没有访问也照样计费；有的按用量收费，访问少就花得少。',
      '',
      '| 服务     | 用途       | 计费方式   |',
      '| -------- | ---------- | ---------- |',
      '| 域名     | 让人找得到 | 按年       |',
      '| 负载均衡 | 接收请求   | 按小时     |',
      '| 容器     | 运行程序   | 按运行时长 |',
      '',
      '## 三、哪些能省',
      '',
      '先看固定开销，它和访问量无关。能合并的入口就合并，能缩小的规格就缩小。',
      '',
      '```python',
      'def monthly(hourly_price: float) -> float:',
      '    return hourly_price * 24 * 30',
      '```',
      '',
      '上线前的清单：',
      '',
      '- [x] 列出要用的服务',
      '- [x] 弄清每一项的计费方式',
      '- [ ] 设置费用提醒',
    ),
  },
]
