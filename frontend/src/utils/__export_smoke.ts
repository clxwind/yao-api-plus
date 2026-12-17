// 开发期手工冒烟脚本（不参与测试）：用开发 Mock 生成各格式导出，检查工具文案按语言输出。
import { buildFullMarkdown, buildEndpointMarkdown, markdownToHtml } from './export-md'
import { normalizeSpec } from '../utils/openapi-normalize'
import { translatorFor } from '../i18n'
import specData from '../../public/openapi.json'

const zh = translatorFor('zh-CN')
const groups = normalizeSpec(specData as any, {})
const md = buildFullMarkdown(groups, specData as any, {}, zh)
console.log('=== FULL MARKDOWN (first 1600 chars) ===')
console.log(md.slice(0, 1600))
console.log('\n=== length:', md.length, '| has 请求参数:', md.includes('请求参数'), '| has 响应示例:', md.includes('响应示例'), '===')

const firstEp = groups[0].endpoints[0]
const epMd = buildEndpointMarkdown(firstEp, specData as any, zh)
console.log('\n=== SINGLE ENDPOINT (', firstEp.id, ') ===')
console.log(epMd.slice(0, 700))

const html = markdownToHtml(md, 'API 文档', 'zh-CN')
console.log('\n=== HTML len:', html.length, '| has <table>:', html.includes('<table>'), '| has <h1>:', html.includes('<h1>'), '===')

const en = buildFullMarkdown(groups, specData as any, {}, translatorFor('en-US'))
console.log('\n=== EN has "Request Parameters":', en.includes('Request Parameters'), '| has 请求参数:', en.includes('请求参数'), '===')
