import { buildFullMarkdown, buildEndpointMarkdown, markdownToHtml } from './export-md'
import { normalizeSpec } from '../utils/openapi-normalize'
import specData from '../../public/yao-api/openapi.json'

const groups = normalizeSpec(specData as any, {})
const md = buildFullMarkdown(groups, specData as any, {})
console.log('=== FULL MARKDOWN (first 1600 chars) ===')
console.log(md.slice(0, 1600))
console.log('\n=== length:', md.length, '| has 请求参数:', md.includes('请求参数'), '| has 响应示例:', md.includes('响应示例'), '===')

const firstEp = groups[0].endpoints[0]
const epMd = buildEndpointMarkdown(firstEp, specData as any)
console.log('\n=== SINGLE ENDPOINT (', firstEp.id, ') ===')
console.log(epMd.slice(0, 700))

const html = markdownToHtml(md, 'API 文档')
console.log('\n=== HTML len:', html.length, '| has <table>:', html.includes('<table>'), '| has <h1>:', html.includes('<h1>'), '===')
