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
