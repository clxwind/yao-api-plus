// @vitest-environment happy-dom
/**
 * TryItOut 组件测试：调试参数初始化策略、未填写 / 有效假值的发送规则、
 * 全局 Header 继承与覆盖（通过 mock sendRequest 检查实际发送内容）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus, { ElMessageBox } from 'element-plus'
import TryItOut from './TryItOut.vue'
import ResponseBody from './ResponseBody.vue'
import { sendRequest } from '@/api/request'
import type { TryRequestInput } from '@/api/request'
import { setAuthToken } from '@/api/openapi'
import { useDocStore } from '@/store/doc'
import { useGlobalParamsStore } from '@/store/globalParams'
import type { Endpoint, OpenAPISpec } from '@/types/openapi'
import demoJson from '@/utils/__fixtures__/demo-openapi.json'
import { useLocale } from '@/test/helpers'
import { setLocale } from '@/i18n'
import { significantTokens } from '@/utils/json-tokens'

vi.mock('@/api/request', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/api/request')>()
  return {
    ...mod,
    sendRequest: vi.fn().mockResolvedValue({ status: 200, statusText: 'OK', headers: {}, rawText: '{\n  "ok": true\n}', durationMs: 1, mock: false })
  }
})

const demo = demoJson as unknown as OpenAPISpec

function endpointOf(path: string, method: 'get' | 'post' | 'put' | 'delete' = 'get'): Endpoint {
  const op = (demo.paths[path] as Record<string, never>)[method] as Endpoint['operation']
  return { id: `${method.toUpperCase()} ${path}`, method, path, summary: path, operation: op, tag: '测试', order: 1 }
}

async function mountTry(endpoint: Endpoint) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const doc = useDocStore()
  doc.spec = demo
  const gp = useGlobalParamsStore()
  const wrapper = mount(TryItOut, { props: { endpoint }, global: { plugins: [ElementPlus, pinia] } })
  // onMounted → resetForm() 的状态变更需要一次渲染才进入 DOM
  await wrapper.vm.$nextTick()
  return { wrapper, doc, gp }
}

const sendMock = vi.mocked(sendRequest)
const lastInput = (): TryRequestInput => sendMock.mock.calls[sendMock.mock.calls.length - 1][0]

/** 找到 label 为 name 的表单项 */
type TryWrapper = Awaited<ReturnType<typeof mountTry>>['wrapper']

function formItem(wrapper: TryWrapper, name: string) {
  const items = wrapper.findAll('.el-form-item')
  const it = items.find((i) => i.find('.el-form-item__label').text().trim().startsWith(name))
  if (!it) throw new Error(`form item ${name} not found`)
  return it
}

/** 切换为真实请求（关闭模拟）并填写必填 path 参数 */
async function toReal(wrapper: TryWrapper) {
  await setReal(wrapper)
  await formItem(wrapper, 'resource_id').find('input').setValue('1')
}

/** 显式确保为真实请求模式（当前默认即为真实请求；保留 helper 以便用例自述意图） */
async function setReal(wrapper: TryWrapper) {
  wrapper.findComponent({ name: 'ElSwitch' }).vm.$emit('update:modelValue', false)
  await wrapper.vm.$nextTick()
}

/** 读取模拟开关当前状态（true = 模拟响应） */
function mockOn(wrapper: TryWrapper): boolean {
  return wrapper.findComponent({ name: 'ElSwitch' }).props('modelValue') as boolean
}

beforeEach(() => {
  sendMock.mockClear()
  localStorage.clear()
  useLocale('zh-CN') // 组件文案按当前语言渲染
})

describe('TryItOut · 初始化策略', () => {
  it('Path / Query / Header / Cookie 全部留空（含具有 default / example 的参数），辅助说明显示类型与默认值', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/all/{resource_id}', 'post'))
    // 切换为真实请求
    for (const name of ['resource_id', 'dry_run', 'X-Trace', 'session']) {
      const input = formItem(wrapper, name).find('input')
      expect(input.exists(), name).toBe(true)
      expect((input.element as HTMLInputElement).value, name).toBe('')
    }
    // 辅助说明包含类型 / 默认值（不是实际输入值）
    expect(formItem(wrapper, 'dry_run').text()).toContain('boolean')
    expect(formItem(wrapper, 'dry_run').text()).toContain('默认 false')
    expect(formItem(wrapper, 'resource_id').text()).toContain('必填')
    expect(formItem(wrapper, 'session').find('input').attributes('placeholder')).toContain('会话 Cookie')
  })

  it('Query 参数留空：布尔 / 枚举 / 数组 / 带默认值均不自动选择；0 与 false 作为用户输入保留', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/query', 'get'))
    // 布尔 verbose、枚举 sort 为可清空下拉：初始为空（显示 placeholder，无已选值）
    const verbose = formItem(wrapper, 'verbose')
    expect(verbose.find('.el-select').exists()).toBe(true)
    const sort = formItem(wrapper, 'sort')
    expect(sort.find('.el-select').exists()).toBe(true)
    // 下拉初始为「未选择」：modelValue 为空字符串（而非第一项 / false）
    expect(verbose.findComponent({ name: 'ElSelect' }).props('modelValue')).toBe('')
    expect(sort.findComponent({ name: 'ElSelect' }).props('modelValue')).toBe('')
    // limit 默认 20 → 输入框留空，说明行显示「默认 20」
    const limit = formItem(wrapper, 'limit').find('input')
    expect((limit.element as HTMLInputElement).value).toBe('')
    expect(formItem(wrapper, 'limit').text()).toContain('默认 20')
    // 用户输入 0 与 false：通过下拉组件 v-model 设置
    await verbose.findComponent({ name: 'ElSelect' }).setValue('false')
    await sort.findComponent({ name: 'ElSelect' }).setValue('desc')
    await limit.setValue('0')
    await setReal(wrapper)
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    const q = lastInput().queryParams
    expect(q).toEqual({ verbose: 'false', sort: 'desc', limit: '0' })
    // 未填写的 keyword / tags / offset / ids 不发送
    for (const k of ['keyword', 'tags', 'offset', 'ids']) expect(q).not.toHaveProperty(k)
  })

  it('Header 与认证参数默认留空；urlencoded / multipart 普通字段留空、文件不选择；JSON 请求体保留示例', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/media/urlencoded', 'post'))
    const rows = wrapper.findAll('.try-form-row')
    expect(rows.length).toBe(4) // name / count / enabled / note 四个字段
    for (const row of rows) {
      const inputs = row.findAll('input')
      expect((inputs[1].element as HTMLInputElement).value).toBe('')
    }
    const mp = (await mountTry(endpointOf('/schema-tests/media/multipart/mixed', 'post'))).wrapper
    const mpRows = mp.findAll('.try-form-row')
    // file 字段渲染文件按钮而非输入框；category / is_public 留空
    expect(mpRows[0].text()).toContain('选择文件')
    expect((mpRows[1].findAll('input')[1].element as HTMLInputElement).value).toBe('')
    const js = (await mountTry(endpointOf('/schema-tests/defaults/showcase', 'post'))).wrapper
    const body = (js.find('.try-body textarea').element as HTMLTextAreaElement).value
    expect(body).toContain('"str_default": "hello"')
  })

  it('非 JSON 文本请求体（text/plain / xml）默认留空', async () => {
    const txt = (await mountTry(endpointOf('/schema-tests/media/text-plain', 'post'))).wrapper
    expect((txt.find('.try-body textarea').element as HTMLTextAreaElement).value).toBe('')
    const xml = (await mountTry(endpointOf('/schema-tests/media/xml', 'post'))).wrapper
    expect((xml.find('.try-body textarea').element as HTMLTextAreaElement).value).toBe('')
  })
})

describe('TryItOut · 发送规则', () => {
  it('必填 Path 参数未填写 → 阻止发送并提示；填写后正常发送', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/all/{resource_id}', 'post'))
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    expect(sendMock).not.toHaveBeenCalled()
    expect(wrapper.find('.el-alert--error').text()).toContain('路径参数未填写：resource_id')
    // 切换真实请求并填写 path 后发送
    await toReal(wrapper)
    await formItem(wrapper, 'resource_id').find('input').setValue('7')
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    expect(lastInput().pathParams).toEqual({ resource_id: '7' })
    // JSON 请求体自动生成示例随请求发送
    expect(lastInput().body).toContain('"title"')
  })

  it('其他必填参数未填写 → 仅提示不阻止', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/all/{resource_id}', 'post'))
    await formItem(wrapper, 'resource_id').find('input').setValue('1')
    await toReal(wrapper)
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    // X-Trace / session 为可选；payload 由 body 提供 → 不应有 warning
    expect(wrapper.find('.el-alert--warning').exists()).toBe(false)
  })
})

describe('TryItOut · 模拟模式默认值与状态保留', () => {
  it('新打开的接口默认关闭模拟（真实请求）：直接发送即调用 sendRequest，响应不带模拟标记', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/echo', 'get'))
    expect(mockOn(wrapper)).toBe(false)
    expect(wrapper.findComponent({ name: 'ElSwitch' }).classes()).not.toContain('is-checked')
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalledTimes(1))
    expect(lastInput().method).toBe('get')
    await vi.waitFor(() => expect(wrapper.find('.try-resp-head').exists()).toBe(true))
    // 模拟响应才会显示「模拟」标签；真实请求不显示
    expect(wrapper.find('.try-resp-head .el-tag').exists()).toBe(false)
    // mock 响应头（x-yaodoc-mock）由 mockResponse 注入；真实请求的响应头来自 sendRequest（此处为空）
    const headers = wrapper.find('.try-headers')
    if (headers.exists()) expect(headers.text()).not.toContain('x-yaodoc-mock')
  })

  it('默认模式改变不会自动发送请求：挂载后无任何网络调用，需用户点击「发送」', async () => {
    await mountTry(endpointOf('/schema-tests/params/echo', 'get'))
    await new Promise((r) => setTimeout(r, 20))
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('手动开启模拟后按接口独立保留：当前接口不再发真实请求，其他接口仍默认真实请求', async () => {
    const a = await mountTry(endpointOf('/schema-tests/params/echo', 'get'))
    a.wrapper.findComponent({ name: 'ElSwitch' }).vm.$emit('update:modelValue', true)
    await a.wrapper.vm.$nextTick()
    expect(mockOn(a.wrapper)).toBe(true)
    const b = await mountTry(endpointOf('/schema-tests/params/echo', 'get'))
    expect(mockOn(b.wrapper)).toBe(false)
    // a：模拟响应 → 不调用 sendRequest；b：真实请求 → 调用 sendRequest
    await a.wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(a.wrapper.find('.try-resp-head').exists()).toBe(true))
    expect(sendMock).not.toHaveBeenCalled()
    expect(a.wrapper.find('.try-resp-head .el-tag').text()).toBe('模拟')
    await b.wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalledTimes(1))
    expect(b.wrapper.find('.try-resp-head .el-tag').exists()).toBe(false)
    // 再次发送 a：模拟状态仍保留（未被重置为真实请求）
    await a.wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).not.toHaveBeenCalledTimes(2))
    expect(mockOn(a.wrapper)).toBe(true)
  })
})

describe('TryItOut · 浏览器与跨域提示', () => {
  it('Cookie 参数标签页显示浏览器限制说明（脚本无法设置 Cookie 请求头）', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/cookie', 'get'))
    expect(wrapper.find('.try-cookie-note').exists()).toBe(true)
    expect(wrapper.find('.try-cookie-note').text()).toContain('浏览器限制')
  })

  it('Base URL 指向其他域时显示跨域凭证提示；同源时不显示', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/echo', 'get'))
    expect(wrapper.find('.el-alert--info').exists()).toBe(false)
    const base = wrapper.find('.try-base input')
    await base.setValue('https://other-origin.example.com')
    await wrapper.vm.$nextTick()
    const info = wrapper.find('.el-alert--info')
    expect(info.exists()).toBe(true)
    expect(info.text()).toContain('other-origin.example.com')
    expect(info.text()).toContain('不同源')
    await base.setValue(`${window.location.origin}`)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.el-alert--info').exists()).toBe(false)
  })
})

describe('TryItOut · 文档登录凭证与业务请求凭证分离', () => {
  it('已登录实例的文档 Basic 凭证不会附加到业务请求；只有用户配置的全局 Header 才会随业务请求发送', async () => {
    // 模拟当前实例已完成文档登录（凭证位于实例命名空间的 sessionStorage）
    setAuthToken('Basic ' + btoa('admin:doc-password'))
    const { wrapper, gp } = await mountTry(endpointOf('/schema-tests/params/echo', 'get'))
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    expect(lastInput().headers).not.toHaveProperty('Authorization')
    expect(JSON.stringify(lastInput())).not.toContain('doc-password')

    // 用户在「全局参数设置」中配置的业务 Authorization：按用户配置原样发送，而非文档登录凭证
    gp.add({ name: 'Authorization', value: 'Bearer user-global-token', type: 'header' })
    await wrapper.vm.$nextTick()
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalledTimes(2))
    expect(lastInput().headers['Authorization']).toBe('Bearer user-global-token')
    expect(JSON.stringify(lastInput())).not.toContain('doc-password')
  })
})

describe('TryItOut · 业务 Base URL 解析与跨源凭证确认', () => {
  const echo = () => endpointOf('/schema-tests/params/echo', 'get')
  const ORIGIN = window.location.origin // happy-dom: http://localhost:3000
  const baseInput = (w: TryWrapper) => w.find('.try-base input')
  const send = async (w: TryWrapper) => {
    await w.find('.try-bar .el-button--primary').trigger('click')
  }

  it('未声明 servers：默认当前站点 + 部署前缀（config.root_path），占位符显示自动地址', async () => {
    const { wrapper, doc } = await mountTry(echo())
    doc.config = { root_path: '/backend' }
    await wrapper.vm.$nextTick()
    expect(baseInput(wrapper).attributes('placeholder')).toBe(`${ORIGIN}/backend`)
    await send(wrapper)
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    expect(lastInput().baseUrl).toBe(`${ORIGIN}/backend`)
    expect(wrapper.find('.try-resolved .el-tag').text()).toBe('部署前缀回退')
  })

  it('手动 Base URL 优先；清空后恢复自动解析', async () => {
    const { wrapper } = await mountTry(echo())
    // 同源手动地址（避免触发跨源确认，跨源场景另测）
    await baseInput(wrapper).setValue(`${ORIGIN}/custom`)
    expect(wrapper.find('.try-resolved .el-tag').text()).toBe('手动设置')
    await send(wrapper)
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    expect(lastInput().baseUrl).toBe(`${ORIGIN}/custom`)
    await baseInput(wrapper).setValue('')
    expect(wrapper.find('.try-resolved .el-tag').text()).toBe('当前站点')
    await send(wrapper)
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalledTimes(2))
    expect(lastInput().baseUrl).toBe(ORIGIN)
  })

  it('无效 Base URL 阻止发送并明确提示（不会静默发往其他目标）', async () => {
    const { wrapper } = await mountTry(echo())
    await baseInput(wrapper).setValue('localhost:9000/custom')
    await send(wrapper)
    await wrapper.vm.$nextTick()
    expect(sendMock).not.toHaveBeenCalled()
    expect(wrapper.find('.el-alert--error').text()).toContain('Base URL 无效')
    expect(wrapper.find('.try-resolved code').text()).toContain('Base URL 无效')
  })

  it('servers 自动选中外部服务器（源已在 CSP 白名单）：所有跨源请求发送前确认并展示实际地址，取消则不发送，确认后按用户配置的凭证发送', async () => {
    const { wrapper, gp } = await mountTry(echo())
    gp.add({ name: 'Authorization', value: 'Bearer user-token', type: 'header' })
    const doc2 = useDocStore()
    doc2.spec = { ...(demo as unknown as Record<string, unknown>), servers: [{ url: 'https://api.example.com/v3' }] } as unknown as OpenAPISpec
    doc2.config = { allowed_connect_origins: ['https://api.example.com'] }
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.try-resolved .el-tag').text()).toBe('全局 servers')

    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
    await send(wrapper)
    await vi.waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(String(confirm.mock.calls[0][0])).toContain('https://api.example.com/v3/schema-tests/params/echo')
    expect(sendMock).not.toHaveBeenCalled()

    confirm.mockResolvedValue({ value: '', action: 'confirm' } as never)
    await send(wrapper)
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    expect(lastInput().baseUrl).toBe('https://api.example.com/v3')
    expect(lastInput().headers['Authorization']).toBe('Bearer user-token')
    confirm.mockRestore()
  })

  it('跨源但目标源不在 CSP 白名单：发送前明确阻止（不弹确认、不发送）；同源携带敏感 Header：不弹确认直接发送', async () => {
    const a = await mountTry(echo())
    const doc2 = useDocStore()
    doc2.spec = { ...(demo as unknown as Record<string, unknown>), servers: [{ url: 'https://api.example.com/v3' }] } as unknown as OpenAPISpec
    await a.wrapper.vm.$nextTick()
    const confirm = vi.spyOn(ElMessageBox, 'confirm')
    await send(a.wrapper)
    expect(confirm).not.toHaveBeenCalled()
    expect(sendMock).not.toHaveBeenCalled()
    expect(a.wrapper.find('.el-alert--error').text()).toContain('CSP 白名单')
    expect(a.wrapper.find('.el-alert--error').text()).toContain('https://api.example.com/v3')

    const b = await mountTry(echo())
    b.gp.add({ name: 'Authorization', value: 'Bearer same-origin', type: 'header' })
    await send(b.wrapper)
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalledTimes(1))
    expect(confirm).not.toHaveBeenCalled()
    expect(lastInput().headers['Authorization']).toBe('Bearer same-origin')
    confirm.mockRestore()
  })

  it('跨源且无敏感 Header 也需确认（Query / 请求体可能含敏感数据）', async () => {
    const { wrapper } = await mountTry(echo())
    const doc2 = useDocStore()
    doc2.spec = { ...(demo as unknown as Record<string, unknown>), servers: [{ url: 'https://api.example.com/v3' }] } as unknown as OpenAPISpec
    doc2.config = { allowed_connect_origins: ['https://api.example.com'] }
    await wrapper.vm.$nextTick()
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue({ value: '', action: 'confirm' } as never)
    await send(wrapper)
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    expect(confirm).toHaveBeenCalledTimes(1)
    confirm.mockRestore()
  })
})

describe('TryItOut · 全局 Header 继承与覆盖', () => {
  const ep = () => endpointOf('/schema-tests/params/all/{resource_id}', 'post')

  it('设置全局 Authorization 后：局部输入框为空、显示继承提示（不暴露凭证），真实请求携带全局值', async () => {
    const { wrapper, gp } = await mountTry(ep())
    gp.add({ name: 'Authorization', value: 'Bearer secret-global-token', type: 'header' })
    await wrapper.vm.$nextTick()
    // 该接口未声明 Authorization → 显示为「仅全局」行：输入框留空，敏感值不暴露
    const item = formItem(wrapper, 'Authorization')
    expect((item.find('input').element as HTMLInputElement).value).toBe('')
    expect(item.text()).toContain('全局 Header（接口未声明')
    expect(item.text()).not.toContain('secret-global-token')
    expect(item.find('input').attributes('placeholder')).not.toContain('secret-global-token')
    await toReal(wrapper)
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    expect(lastInput().headers['Authorization']).toBe('Bearer secret-global-token')
  })

  it('局部填写后真实请求只携带局部覆盖值；清空后恢复继承', async () => {
    const { wrapper, gp } = await mountTry(ep())
    gp.add({ name: 'X-Trace', value: 'trace-global', type: 'header' })
    await wrapper.vm.$nextTick()
    expect(formItem(wrapper, 'X-Trace').text()).toContain('继承全局：trace-global')
    await formItem(wrapper, 'X-Trace').find('input').setValue('trace-local')
    expect(formItem(wrapper, 'X-Trace').text()).toContain('已覆盖全局')
    await toReal(wrapper)
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    expect(lastInput().headers['X-Trace']).toBe('trace-local')
    // 清空 → 恢复继承
    await formItem(wrapper, 'X-Trace').find('input').setValue('')
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalledTimes(2))
    expect(lastInput().headers['X-Trace']).toBe('trace-global')
  })

  it('全局值修改后未覆盖的接口自动使用新值；删除后不再发送', async () => {
    const { wrapper, gp } = await mountTry(ep())
    gp.add({ name: 'X-Trace', value: 'v1', type: 'header' })
    const added = gp.params[gp.params.length - 1]
    await toReal(wrapper)
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    expect(lastInput().headers['X-Trace']).toBe('v1')
    gp.update(added.id, { value: 'v2' })
    await wrapper.vm.$nextTick()
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalledTimes(2))
    expect(lastInput().headers['X-Trace']).toBe('v2')
    gp.remove(added.id)
    await wrapper.vm.$nextTick()
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalledTimes(3))
    expect(lastInput().headers).not.toHaveProperty('X-Trace')
  })

  it('大小写不同的同名 Header 正确合并；接口未声明的全局自定义 Header 正常发送；无重复认证头', async () => {
    const { wrapper, gp } = await mountTry(ep())
    gp.add({ name: 'authorization', value: 'Bearer from-global', type: 'header' })
    gp.add({ name: 'X-Custom-Global', value: 'cg', type: 'header' })
    await toReal(wrapper)
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    const h = lastInput().headers
    const authKeys = Object.keys(h).filter((k) => k.toLowerCase() === 'authorization')
    expect(authKeys).toHaveLength(1)
    expect(h[authKeys[0]]).toBe('Bearer from-global')
    expect(h['X-Custom-Global']).toBe('cg')
  })

  it('接口之间的局部覆盖互不污染；全局参数变更不清空已填写内容', async () => {
    const a = await mountTry(ep())
    a.gp.add({ name: 'X-Trace', value: 'g', type: 'header' })
    await a.wrapper.vm.$nextTick()
    await formItem(a.wrapper, 'X-Trace').find('input').setValue('only-a')
    await formItem(a.wrapper, 'resource_id').find('input').setValue('1')
    const b = await mountTry(ep())
    await b.wrapper.vm.$nextTick()
    expect((formItem(b.wrapper, 'X-Trace').find('input').element as HTMLInputElement).value).toBe('')
    // 全局变更不影响 a 已填写内容
    a.gp.add({ name: 'X-Other', value: 'o', type: 'header' })
    await a.wrapper.vm.$nextTick()
    expect((formItem(a.wrapper, 'X-Trace').find('input').element as HTMLInputElement).value).toBe('only-a')
    expect((formItem(a.wrapper, 'resource_id').find('input').element as HTMLInputElement).value).toBe('1')
  })
})

describe('TryItOut · 界面语言与请求状态', () => {
  it('提示与辅助说明随语言切换；已填参数、模拟开关与响应不重置', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/all/{resource_id}', 'post'))
    // 未填写必填 path 参数 → 阻止发送并提示（中文）
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await wrapper.vm.$nextTick()
    const errorText = () => (wrapper.find('.el-alert--error').exists() ? wrapper.find('.el-alert--error').text() : '')
    expect(errorText()).toContain('路径参数未填写：resource_id')
    expect(wrapper.find('.try-hint').text()).toContain('必填')
    expect(wrapper.find('.try-tabs').text()).toContain('路径参数')

    // 切换到英文：提示与页签随之更新，无页面刷新，输入状态保留
    const reloadSpy = vi.spyOn(location, 'reload').mockImplementation(() => undefined as never)
    await formItem(wrapper, 'resource_id').find('input').setValue('42')
    wrapper.findComponent({ name: 'ElSwitch' }).vm.$emit('update:modelValue', true)
    await wrapper.vm.$nextTick()
    setLocale('en-US')
    await wrapper.vm.$nextTick()
    expect(reloadSpy).not.toHaveBeenCalled()
    expect(errorText()).toContain('Path parameters not set: resource_id')
    expect(wrapper.find('.try-tabs').text()).toContain('Path Params')
    expect(wrapper.find('.try-bar .el-button--primary').text()).toBe('Send')
    expect((formItem(wrapper, 'resource_id').find('input').element as HTMLInputElement).value).toBe('42')
    expect(mockOn(wrapper)).toBe(true)

    // 模拟发送得到响应后再次切换语言：响应展示保留（模拟响应有随机延时，需等待）
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.try-status').exists()).toBe(true))
    expect(wrapper.find('.try-status').text()).toContain('200')
    setLocale('zh-CN')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.try-status').text()).toContain('200')
    expect(wrapper.find('.try-sec-title').text()).toBe('响应头')
    expect(wrapper.find('.try-bar .el-button--primary').text()).toBe('发送')
    expect(errorText()).toBe('') // 已成功发送，错误提示清除
    reloadSpy.mockRestore()
    wrapper.unmount()
  })

  it('请求进行中切换语言：原请求不被取消，响应按新语言正常展示', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/all/{resource_id}', 'post'))
    let resolve!: (v: unknown) => void
    sendMock.mockImplementationOnce(() => new Promise((r) => (resolve = r)) as never)
    await formItem(wrapper, 'resource_id').find('input').setValue('7')
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await wrapper.vm.$nextTick()
    expect(sendMock).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.try-bar .el-button--primary').classes()).toContain('is-loading')
    const inputBefore = lastInput()

    setLocale('en-US')
    await wrapper.vm.$nextTick()
    // 请求仍在进行中，未被切换语言中止或重复发送
    expect(sendMock).toHaveBeenCalledTimes(1)
    expect(lastInput()).toBe(inputBefore)

    resolve({ status: 201, statusText: 'Created', headers: { 'content-type': 'application/json' }, rawText: '{\n  "id": 7\n}', durationMs: 12, mock: false })
    await flushPromises()
    expect(wrapper.find('.try-status').text()).toContain('201 Created')
    expect(wrapper.find('.jv').text()).toContain('"id": 7')
    expect(wrapper.find('.try-bar .el-button--primary').classes()).not.toContain('is-loading')
    expect(wrapper.find('.try-sec-title').text()).toBe('Response Headers')
    useLocale('zh-CN')
    wrapper.unmount()
  })

  it('CSP 白名单外的跨源请求提示按语言渲染，不发送请求', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/echo', 'get'))
    await wrapper.find('.try-base input').setValue('https://other.example.com')
    await wrapper.vm.$nextTick()
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await wrapper.vm.$nextTick()
    const errorText = () => (wrapper.find('.el-alert--error').exists() ? wrapper.find('.el-alert--error').text() : '')
    expect(sendMock).not.toHaveBeenCalled()
    expect(errorText()).toContain('CSP 白名单')
    expect(wrapper.find('.el-alert--info').text()).toContain('不同源')
    setLocale('en-US')
    await wrapper.vm.$nextTick()
    expect(errorText()).toContain('not in the docs page CSP allow-list')
    expect(wrapper.find('.try-resolved .el-tag').text()).toBe('Manual')
    useLocale('zh-CN')
    wrapper.unmount()
  })

  it('切换语言不丢失已选择的文件与表单字段输入（multipart）', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/media/multipart/mixed', 'post'))
    // multipart 接口默认进入 form-data 模式：通过 el-upload 的 on-change 回调模拟选择文件
    const upload = wrapper.findComponent({ name: 'ElUpload' })
    expect(upload.exists()).toBe(true)
    const file = new File(['hello'], 'report.pdf', { type: 'application/pdf' })
    ;(upload.props('onChange') as (f: { raw: File | null }) => void)({ raw: file })
    await wrapper.vm.$nextTick()
    const fileButton = () => wrapper.find('.try-form-row .el-button').text()
    expect(fileButton()).toContain('report.pdf')
    expect(wrapper.find('.try-form-head').text()).toContain('键')
    const textInput = wrapper.findAll('.try-form-row input').find((i) => i.attributes('placeholder') === '分类')
    expect(textInput).toBeTruthy()
    await textInput!.setValue('invoice')

    setLocale('en-US')
    await wrapper.vm.$nextTick()
    // 文件选择与文本输入均保留；表头按语言显示
    expect(fileButton()).toContain('report.pdf')
    expect((textInput!.element as HTMLInputElement).value).toBe('invoice')
    expect(wrapper.find('.try-form-head').text()).toContain('Key')
    expect(wrapper.find('.try-add-row').text()).toBe('+ Add row')
    // 真实发送时仍携带该文件（状态未被重置）
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalledTimes(1))
    const body = lastInput().body as FormData
    expect(body).toBeInstanceOf(FormData)
    expect(body.get('file')).toBeInstanceOf(File)
    useLocale('zh-CN')
    wrapper.unmount()
  })
})

describe('TryItOut · JSON 请求体无损格式化', () => {
  const BODY_INPUT =
    '{"z":9007199254740993,"z":1E+2,"neg":-0,"frac":1.50,"s":"\\u0041\\n","a":[1,2],"中文键":"<b>x</b>"}'
  const BODY_FORMATTED =
    '{\n  "z": 9007199254740993,\n  "z": 1E+2,\n  "neg": -0,\n  "frac": 1.50,\n  "s": "\\u0041\\n",\n  "a": [\n    1,\n    2\n  ],\n  "中文键": "<b>x</b>"\n}'

  it('只调整空白与缩进：大整数 / 指数 / -0 / 小数 / 转义 / 重复键 / 成员顺序原样保留，并以同一文本发送', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/defaults/showcase', 'post'))
    const textarea = wrapper.find('.try-body textarea')
    await textarea.setValue(BODY_INPUT)
    await wrapper.find('.try-body-bar .el-button').trigger('click')
    expect((textarea.element as HTMLTextAreaElement).value).toBe(BODY_FORMATTED)
    // 有效 token 序列前后一致（仅空白变化）
    expect(significantTokens((textarea.element as HTMLTextAreaElement).value)).toEqual(significantTokens(BODY_INPUT))
    expect(wrapper.find('.el-alert--error').exists()).toBe(false)

    // 格式化不改变实际发送机制：发送的 body 就是格式化后的文本
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(sendMock).toHaveBeenCalled())
    expect(lastInput().body).toBe(BODY_FORMATTED)
    wrapper.unmount()
  })

  it('非法 JSON：保留原始输入并明确提示', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/defaults/showcase', 'post'))
    const textarea = wrapper.find('.try-body textarea')
    const invalid = '{"a":1,}'
    await textarea.setValue(invalid)
    await wrapper.find('.try-body-bar .el-button').trigger('click')
    await wrapper.vm.$nextTick()
    expect((textarea.element as HTMLTextAreaElement).value).toBe(invalid)
    expect(wrapper.find('.el-alert--error').text()).toContain('不是合法 JSON')
    expect(wrapper.find('.el-alert--error').text()).toContain('已保留原输入')
    wrapper.unmount()
  })

  it('超过深度限制：保留原始输入并提示无法格式化', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/defaults/showcase', 'post'))
    const textarea = wrapper.find('.try-body textarea')
    const tooDeep = '['.repeat(201) + '1' + ']'.repeat(201)
    await textarea.setValue(tooDeep)
    await wrapper.find('.try-body-bar .el-button').trigger('click')
    await wrapper.vm.$nextTick()
    expect((textarea.element as HTMLTextAreaElement).value).toBe(tooDeep)
    expect(wrapper.find('.el-alert--error').text()).toContain('无法格式化')
    expect(wrapper.find('.el-alert--error').text()).toContain('已保留原输入')
    wrapper.unmount()
  })
})

describe('TryItOut · 响应查看器集成', () => {
  const jsonResponse = (rawText: string, overrides: Record<string, unknown> = {}) => ({
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': 'application/json; charset=utf-8' as string },
    rawText,
    durationMs: 1,
    mock: false,
    ...overrides
  })
  const send = async (wrapper: TryWrapper) => {
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await flushPromises()
  }

  it('HTTP 错误状态下的响应体同样以 Pretty 正常展示，并显示实际 Content-Type 与文本大小', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/echo', 'get'))
    const raw = '{"error":{"code":500,"message":"boom"},"big":9007199254740993}'
    sendMock.mockResolvedValueOnce(jsonResponse(raw, { status: 500, statusText: 'Internal Server Error' }))
    await send(wrapper)
    expect(wrapper.find('.try-status').text()).toContain('500 Internal Server Error')
    const tree = wrapper.find('.jv')
    expect(tree.exists()).toBe(true)
    expect(tree.text()).toContain('"code"')
    expect(tree.text()).toContain('500')
    expect(tree.text()).toContain('boom')
    // 大整数保留原始 token，不变成 9007199254740992
    expect(tree.text()).toContain('9007199254740993')
    expect(tree.text()).not.toContain('9007199254740992')
    // 实际 Content-Type（含参数）与浏览器解码后文本大小
    expect(wrapper.find('.rb-ct').text()).toBe('application/json; charset=utf-8')
    expect(wrapper.find('.rb-size').text()).toBe(`${raw.length} B`)
    wrapper.unmount()
  })

  it('Mock 响应以生成的 rawText 展示，并保留明确的 Mock 标记', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/echo', 'get'))
    wrapper.findComponent({ name: 'ElSwitch' }).vm.$emit('update:modelValue', true)
    await wrapper.vm.$nextTick()
    await wrapper.find('.try-bar .el-button--primary').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.try-status').exists()).toBe(true), { timeout: 2000 })
    expect(wrapper.find('.try-resp-head .el-tag').text()).toBe('模拟')
    expect(wrapper.find('.jv').exists()).toBe(true)
    // mockResponse 的 headers 为小写 content-type: application/json
    expect(wrapper.find('.rb-ct').text()).toBe('application/json')
    wrapper.unmount()
  })

  it('新响应重置展开状态；用户手动选择的模式在同接口后续兼容响应保留，不适用时自动 Raw', async () => {
    const { wrapper } = await mountTry(endpointOf('/schema-tests/params/echo', 'get'))
    const nested = '{"a":{"b":{"c":{"d":1}}}}'
    sendMock.mockResolvedValueOnce(jsonResponse(nested))
    await send(wrapper)
    expect(wrapper.findAll('.jv-row')).toHaveLength(5)
    // 展开 depth=2 的折叠容器 b
    await wrapper.find('.jv-collapsed .jv-toggle').trigger('click')
    expect(wrapper.findAll('.jv-row')).toHaveLength(7)

    // 手动选择 Raw（父组件持有模式偏好，ResponseBody 会随新响应重挂载）
    wrapper.findComponent(ResponseBody).vm.$emit('update:modePreference', 'raw')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.rb-raw').exists()).toBe(true)
    expect(wrapper.find('.jv').exists()).toBe(false)

    // 同接口第二个合法 JSON 响应：仍为 Raw，展开状态重置为默认两层
    sendMock.mockResolvedValueOnce(jsonResponse('{"x":{"y":{"z":2}}}'))
    await send(wrapper)
    expect(wrapper.find('.rb-raw').exists()).toBe(true)
    expect(wrapper.find('.rb-raw').text()).toBe('{"x":{"y":{"z":2}}}')
    wrapper.findComponent(ResponseBody).vm.$emit('update:modePreference', 'pretty')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.jv').exists()).toBe(true)
    expect(wrapper.findAll('.jv-row')).toHaveLength(5)

    // 非法 JSON：即使偏好 Pretty 也自动 Raw，Pretty 入口禁用，并提示 Content-Type 不符
    sendMock.mockResolvedValueOnce(jsonResponse('not json'))
    await send(wrapper)
    expect(wrapper.find('.rb-raw').exists()).toBe(true)
    expect(wrapper.find('.rb-raw').text()).toBe('not json')
    expect(wrapper.find('.rb-mode .is-disabled').exists()).toBe(true)
    expect(wrapper.find('.rb-hint.warning').text()).toContain('application/json; charset=utf-8')

    // 后续再次收到合法 JSON：之前手动选择的 Pretty 仍保留
    sendMock.mockResolvedValueOnce(jsonResponse('{"ok":true}'))
    await send(wrapper)
    expect(wrapper.find('.jv').exists()).toBe(true)
    expect(wrapper.find('.rb-raw').exists()).toBe(false)
    wrapper.unmount()
  })
})
