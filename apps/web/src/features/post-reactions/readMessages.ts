/**
 * The words of the article page before the buttons are there. Apart from the other words of this
 * feature, so that every article does not download those (design D51).
 */
const zh = { readFailed: '暂时读不出来', retry: '重试' }

type ReadKey = keyof typeof zh

const en: Record<ReadKey, string> = {
  readFailed: 'This can’t be loaded right now',
  retry: 'Try again',
}

export const readText = { zh, en }
