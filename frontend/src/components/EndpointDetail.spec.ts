// @vitest-environment happy-dom
/**
 * EndpointDetail Script 示例地址：与调试区共享手动 Base URL 与编辑后的请求路径，
 * 清空 Base URL 恢复自动解析；解析失败明确提示且不生成误导地址；不写入敏感凭证。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import EndpointDetail from './EndpointDetail.vue'
import TryItOut from './TryItOut.vue'
import { setAuthToken } from '@/api/openapi'
import { useDocStore } from '@/store/doc'
import { useGlobalParamsStore } from '@/store/globalParams'
import type { Endpoint, OpenAPISpec } from '@/types/openapi'
import demoJson from '@/utils/__fixtures__/demo-openapi.json'
import featuresJson from '@/utils/__fixtures__/schema-features.openapi.json'
import { useLocale } from '@/test/helpers'
import { setLocale } from '@/i18n'

const demo = demoJson as unknown as OpenAPISpec
const ORIGIN = window.location.origin
const ID = 'GET /schema-tests/params/echo'

function endpoint(): Endpoint {
  const op = (demo.paths['/schema-tests/params/echo'] as Record<string, never>).get as Endpoint['operation']
  return { id: ID, method: 'get', path: '/schema-tests/params/echo', summary: 'echo', operation: op, tag: '测试', order: 1 }
}

async function mountDetail() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const doc = useDocStore()
  doc.spec = demo
  const gp = useGlobalParamsStore()
  const wrapper = mount(EndpointDetail, {
    props: { endpoint: endpoint() },
    global: { plugins: [ElementPlus, pinia] }
  })
  await wrapper.vm.$nextTick()
  return { wrapper, doc, gp }
}

type DetailWrapper = Awaited<ReturnType<typeof mountDetail>>['wrapper']

function curlText(wrapper: DetailWrapper): string {
  const block = wrapper.findAll('pre.code-body').map((w) => w.text()).find((t) => t.startsWith('curl -X'))
  return block ?? ''
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  useLocale('zh-CN') // 组件文案按当前语言渲染
})

afterEach(() => {
  setAuthToken(null)
})

describe('EndpointDetail · Script 请求地址', () => {
  it('反映调试区手动 Base URL 与编辑后的请求路径；清空后恢复自动解析', async () => {
    const { wrapper, doc } = await mountDetail()
    doc.config = { root_path: '/backend' }
    await wrapper.vm.$nextTick()
    const debug = wrapper.findComponent(TryItOut)
    expect(curlText(wrapper)).toContain(`'${ORIGIN}/backend/schema-tests/params/echo'`)

    await debug.find('.try-base input').setValue(`${ORIGIN}/custom-base`)
    await debug.find('.try-path input').setValue('/custom/path')
    await wrapper.vm.$nextTick()
    expect(curlText(wrapper)).toContain(`'${ORIGIN}/custom-base/custom/path'`)
    expect(wrapper.find('.detail-tabs').text()).toContain('手动设置')

    await debug.find('.try-base input').setValue('')
    await wrapper.vm.$nextTick()
    expect(curlText(wrapper)).toContain(`'${ORIGIN}/backend/custom/path'`)
  })

  it('地址解析失败时明确提示，不生成示例请求地址', async () => {
    const { wrapper } = await mountDetail()
    const debug = wrapper.findComponent(TryItOut)
    await debug.find('.try-base input').setValue('localhost:9000/custom')
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('无法生成示例请求地址')
    expect(wrapper.text()).toContain('Base URL 无效')
    expect(curlText(wrapper)).toBe('')
  })

  it('不把文档登录凭证、全局 Authorization 或 API Key 写入示例脚本', async () => {
    setAuthToken('Basic ' + btoa('admin:doc-password'))
    const { wrapper, gp } = await mountDetail()
    gp.add({ name: 'Authorization', value: 'Bearer secret-global-token', type: 'header' })
    gp.add({ name: 'X-API-Key', value: 'secret-api-key', type: 'header' })
    await wrapper.vm.$nextTick()
    const text = wrapper.findAll('pre.code-body').map((w) => w.text()).join('\n')
    expect(text).not.toContain('doc-password')
    expect(text).not.toContain('secret-global-token')
    expect(text).not.toContain('secret-api-key')
  })

  it('不同接口实例的 Script 地址状态互不影响', async () => {
    const a = await mountDetail()
    const b = await mountDetail()
    const aDebug = a.wrapper.findComponent(TryItOut)
    await aDebug.find('.try-base input').setValue(`${ORIGIN}/only-a`)
    await a.wrapper.vm.$nextTick()
    expect(curlText(a.wrapper)).toContain(`${ORIGIN}/only-a/schema-tests/params/echo`)
    expect(curlText(b.wrapper)).toContain(`${ORIGIN}/schema-tests/params/echo`)
    expect(curlText(b.wrapper)).not.toContain('/only-a')
  })
})

describe('EndpointDetail · 界面语言', () => {
  function endpointOf(path: string, method: 'get' | 'post' | 'put' = 'get'): Endpoint {
    const op = (demo.paths[path] as Record<string, never>)[method] as Endpoint['operation']
    return { id: `${method.toUpperCase()} ${path}`, method, path, summary: path, operation: op, tag: '测试', order: 1 }
  }

  async function mountEndpoint(endpoint: Endpoint) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const doc = useDocStore()
    doc.spec = demo
    const wrapper = mount(EndpointDetail, { props: { endpoint }, global: { plugins: [ElementPlus, pinia] } })
    await wrapper.vm.$nextTick()
    return wrapper
  }

  it('页签、参数分组、表头与请求体标题随语言切换；业务描述与参数名原样', async () => {
    const wrapper = await mountEndpoint(endpointOf('/schema-tests/params/all/{resource_id}', 'post'))
    const tabs = () => wrapper.findAll('.detail-tabs > .el-tabs__header .el-tabs__item').map((t) => t.text().trim())
    // 区块标题带计数（如「Path 参数1」），断言时去掉末尾计数
    const secTitles = () => wrapper.findAll('.sec-title').map((s) => s.text().replace(/\d+$/, '').trim())
    expect(tabs()).toEqual(['文档', '调试', 'Open', 'Script'])
    expect(secTitles()).toContain('Path 参数')
    expect(wrapper.find('.sft-head').text()).toContain('参数名称')
    expect(wrapper.text()).toContain('请求体')
    const nameBefore = wrapper.find('.sft-name-text').text()

    setLocale('en-US')
    await wrapper.vm.$nextTick()
    expect(tabs()).toEqual(['Docs', 'Debugger', 'Open', 'Script'])
    expect(secTitles()).toContain('Path Params')
    expect(wrapper.find('.sft-head').text()).toContain('Required')
    expect(wrapper.find('.sft-head').text()).toContain('Nullable')
    expect(wrapper.text()).toContain('Request Body')
    // 业务内容（参数名 / 描述）不翻译，接口标签页 key 不变
    expect(wrapper.find('.sft-name-text').text()).toBe(nameBefore)
    expect(wrapper.find('.detail-path').text()).toBe('/schema-tests/params/all/{resource_id}')
    // 「Open」页签的复制按钮
    wrapper.findAll('.detail-tabs > .el-tabs__header .el-tabs__item')[2].trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.code-head .el-button').text()).toBe('Copy')
    useLocale('zh-CN')
    wrapper.unmount()
  })

  it('响应状态 / 响应参数区块文案随语言切换，业务响应描述原样', async () => {
    const wrapper = await mountEndpoint(endpointOf('/schema-tests/params/all/{resource_id}', 'post'))
    // 文档页内层标签（Script 页签也使用 .detail-inner-tabs，因此取第一个）
    const innerTabs = () => wrapper.findAll('.detail-inner-tabs')[0].findAll('.el-tabs__header .el-tabs__item').map((t) => t.text().trim())
    expect(innerTabs()).toEqual(['请求参数', '响应状态', '响应参数'])
    const descBefore = wrapper.find('.stable-row .sdesc').text()
    setLocale('en-US')
    await wrapper.vm.$nextTick()
    expect(innerTabs()).toEqual(['Request Params', 'Responses', 'Response Schema'])
    expect(wrapper.find('.stable-head').text()).toContain('Status')
    expect(wrapper.find('.stable-head').text()).toContain('Headers')
    // 业务描述不翻译
    expect(wrapper.find('.stable-row .sdesc').text()).toBe(descBefore)
    useLocale('zh-CN')
    wrapper.unmount()
  })

  it('Schema 字段树展开状态在切换语言后保持；约束 / 必填 / 可空文案随之更新', async () => {
    const wrapper = await mountEndpoint(endpointOf('/schema-tests/nesting/employee', 'post'))
    // 默认展开根下一层；再手动展开一个可展开的嵌套行
    const toggles = wrapper.findAll('.sft-toggle')
    expect(toggles.length).toBeGreaterThan(0)
    await toggles[toggles.length - 1].trigger('click')
    await wrapper.vm.$nextTick()
    const rowsBefore = wrapper.findAll('.sft-row').length
    const openBefore = wrapper.findAll('.sft-toggle.open').length
    expect(rowsBefore).toBeGreaterThan(1)

    setLocale('en-US')
    await wrapper.vm.$nextTick()
    // 组件实例未重建：行数、展开状态完全一致
    expect(wrapper.findAll('.sft-row').length).toBe(rowsBefore)
    expect(wrapper.findAll('.sft-toggle.open').length).toBe(openBefore)
    expect(wrapper.find('.sft-head').text()).toContain('Required')
    const headerCols = wrapper.find('.sft-head').text()
    expect(headerCols).toContain('Name')
    expect(headerCols).toContain('Default')
    setLocale('zh-CN')
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.sft-row').length).toBe(rowsBefore)
    expect(wrapper.findAll('.sft-toggle.open').length).toBe(openBefore)
    expect(wrapper.find('.sft-head').text()).toContain('必填')
    wrapper.unmount()
  })
})

describe('EndpointDetail · 工具语句的标点按语言渲染', () => {
  const features = featuresJson as unknown as OpenAPISpec

  async function mountWith(spec: OpenAPISpec, path: string, method: 'get' | 'post' | 'put' = 'post') {
    const pinia = createPinia()
    setActivePinia(pinia)
    const doc = useDocStore()
    doc.spec = spec
    const op = (spec.paths[path] as Record<string, never>)[method] as Endpoint['operation']
    const wrapper = mount(EndpointDetail, {
      props: { endpoint: { id: `${method.toUpperCase()} ${path}`, method, path, summary: path, operation: op, tag: 't', order: 1 } },
      global: { plugins: [ElementPlus, pinia] }
    })
    await wrapper.vm.$nextTick()
    return wrapper
  }

  it('英文：模型 / 响应结构 / 引用失败原因使用英文冒号与括号；中文：全角标点；业务描述原样', async () => {
    const w = await mountWith(demo, '/schema-tests/nesting/employee')
    const modelText = () => w.find('.rb-model').text()
    const hint = () => w.find('.resp-structure-hint').text()
    const desc = () => w.find('.endpoint-detail').text()
    // 中文
    expect(modelText()).toBe('模型：Employee')
    expect(hint()).toContain('响应结构：')
    expect(hint()).toContain('「响应参数」')
    expect(desc()).toContain('Employee → Contact（第二层）→ Address（第三层）；含第三层对象数组') // 业务描述原样

    setLocale('en-US')
    await w.vm.$nextTick()
    expect(modelText()).toBe('Model: Employee')
    expect(modelText()).not.toContain('：')
    expect(hint()).toContain('Response structure: ')
    expect(hint()).not.toContain('：')
    expect(hint()).toContain('see "Response Schema"')
    // 业务描述中的全角标点不受影响
    expect(desc()).toContain('Employee → Contact（第二层）→ Address（第三层）；含第三层对象数组')
    useLocale('zh-CN')
    w.unmount()
  })

  it('引用失败原因：中文用全角括号，英文用半角括号', async () => {
    const w = await mountWith(features, '/broken-ref')
    const reason = () => w.find('.notice.warn .notice-sub').text()
    expect(reason()).toBe('（文档中不存在）')
    setLocale('en-US')
    await w.vm.$nextTick()
    expect(reason()).toMatch(/^\(.+\)$/)
    expect(reason()).toContain('not found in this document')
    expect(reason()).not.toMatch(/[（）]/)
    useLocale('zh-CN')
    w.unmount()
  })
})
