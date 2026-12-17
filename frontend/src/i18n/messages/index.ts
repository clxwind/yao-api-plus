import zhCN from './zh-CN'
import enUS from './en-US'

export type { MessageSchema } from './zh-CN'

/** 全部语言资源；键为 BCP 47 语言标签，与 SUPPORTED_LOCALES 一致 */
export const messages = {
  'zh-CN': zhCN,
  'en-US': enUS
}
