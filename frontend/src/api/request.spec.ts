import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  RedirectBlockedError,
  RequestError,
  buildTryUrl,
  buildRequestHeaders,
  isAbortError,
  isCrossOrigin,
  isRequestError,
  isSensitiveHeader,
  mergeHeaders,
  mockResponse,
  sendRequest,
  validateRequestUrl
} from './request'
import { formatMessage } from '@/i18n'
import { useLocale } from '@/test/helpers'

const INPUT = { method: 'post' as const, baseUrl: 'http://a.test', path: '/api/v1/users', pathParams: {}, queryParams: { token: 't' }, headers: { 'X-Api-Key': 'k' }, body: '{"secret":1}' }
const fetchReturning = (response: unknown) => {
  const fetchMock = vi.fn().mockResolvedValue(response)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('sendRequest（fetch，禁止自动跟随重定向）', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('正常响应：以 redirect: manual 发送一次，保留原始响应', async () => {
    const fetchMock = fetchReturning(new Response('{"ok":true}', { status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' } }))
    const res = await sendRequest(INPUT)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://a.test/api/v1/users?token=t')
    expect(init.redirect).toBe('manual')
    // 与 v0.2.1（axios/XHR 默认）一致：同源携带 Cookie 并接受 Set-Cookie，跨源不携带
    expect(init.credentials).toBe('same-origin')
    expect(init.headers.get('X-Api-Key')).toBe('k')
    expect(init.headers.get('Accept')).toBe('application/json, text/plain, */*')
    expect(res).toMatchObject({ status: 200, mock: false, rawText: '{"ok":true}' })
    // data 字段已移除：界面不再对同一响应做第二次 JSON.parse，也不持有额外数据副本
    expect('data' in res).toBe(false)
    expect(res.headers['content-type']).toBe('application/json')
  })

  it('保留 Response.text() 的完整文本：大整数、重复键、指数、转义与首尾空白均不被改写', async () => {
    const raw = ' \n{"n":9007199254740993,"n":-0,"e":1E+2,"s":"\\u0041\\n"}\r\n'
    fetchReturning(new Response(raw, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } }))
    const res = await sendRequest(INPUT)
    expect(res.rawText).toBe(raw)
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8')
  })

  it('目标返回重定向（opaqueredirect）→ 明确提示并阻止，不发送下一跳、不重试', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ type: 'opaqueredirect', status: 0, statusText: '', headers: new Headers() })
    vi.stubGlobal('fetch', fetchMock)
    const err = await sendRequest(INPUT).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(RedirectBlockedError)
    // 错误携带语言无关的描述符；文案按当前语言渲染
    expect((err as RedirectBlockedError).descriptor).toEqual({
      key: 'request.error.redirectBlocked',
      params: { url: 'http://a.test/api/v1/users?token=t' }
    })
    useLocale('zh-CN')
    expect(formatMessage((err as RedirectBlockedError).descriptor)).toMatch(/已阻止自动跟随/)
    useLocale('en-US')
    expect(formatMessage((err as RedirectBlockedError).descriptor)).toMatch(/automatic following is blocked/)
    // 只发送一次原请求，没有任何发往下一跳的请求
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls.every(([u]) => u === 'http://a.test/api/v1/users?token=t')).toBe(true)
  })

  it('可见的 3xx 响应同样视为重定向阻止（不依赖浏览器是否披露 Location）', async () => {
    fetchReturning(new Response('', { status: 302, headers: { location: 'http://b.test/next' } }))
    await expect(sendRequest(INPUT)).rejects.toBeInstanceOf(RedirectBlockedError)
  })

  it('4xx / 5xx 不抛错，按原样展示', async () => {
    fetchReturning(new Response('{"detail":"nope"}', { status: 404, statusText: 'Not Found' }))
    const res = await sendRequest(INPUT)
    expect(res.status).toBe(404)
    expect(res.statusText).toBe('Not Found')
    expect(res.rawText).toBe('{"detail":"nope"}')
  })

  it('mockResponse：生成与展示对应的完整文本并保留明确的 Mock 标记', async () => {
    vi.useFakeTimers()
    const random = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      const example = { id: 7, big: '9007199254740993', nested: { ok: true } }
      const pending = mockResponse(201, example)
      await vi.advanceTimersByTimeAsync(120)
      const res = await pending
      expect(res.status).toBe(201)
      expect(res.statusText).toBe('Created')
      expect(res.mock).toBe(true)
      expect(res.rawText).toBe(JSON.stringify(example, null, 2))
      expect(res.headers['content-type']).toBe('application/json')
      expect(res.headers['x-yaodoc-mock']).toBe('true')
      expect('data' in res).toBe(false)
    } finally {
      random.mockRestore()
      vi.useRealTimers()
    }
  })

  it('Accept：未设置时补充 axios 默认值；用户显式配置（名称大小写不敏感）不被覆盖', () => {
    expect(buildRequestHeaders({}).get('Accept')).toBe('application/json, text/plain, */*')
    expect(buildRequestHeaders({ accept: 'text/plain' }).get('Accept')).toBe('text/plain')
    expect(buildRequestHeaders({ ACCEPT: 'application/xml' }).get('Accept')).toBe('application/xml')
    expect(buildRequestHeaders({ Accept: 'text/html' }).get('Accept')).toBe('text/html')
  })

  it('GET / HEAD 无请求体或空请求体时正常发送（空字符串视为无请求体）', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response('{"ok":true}')))
    vi.stubGlobal('fetch', fetchMock)
    await sendRequest({ ...INPUT, method: 'get', body: undefined })
    await sendRequest({ ...INPUT, method: 'get', body: '' })
    await sendRequest({ ...INPUT, method: 'head', body: null })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls.every(([, init]) => init.body === null)).toBe(true)
  })

  it('GET / HEAD 实际携带请求体 → 发送前明确提示（非网络错误），不发起请求', async () => {
    const fetchMock = fetchReturning(new Response('{}'))
    useLocale('zh-CN')
    const err = await sendRequest({ ...INPUT, method: 'get', body: '{"a":1}' }).catch((e: unknown) => e)
    expect(isRequestError(err)).toBe(true)
    expect((err as RequestError).descriptor).toEqual({ key: 'request.error.bodyOnGetHead' })
    expect(formatMessage((err as RequestError).descriptor)).toMatch(/GET \/ HEAD 请求携带请求体/)
    expect(isRequestError(await sendRequest({ ...INPUT, method: 'head', body: new FormData() }).catch((e: unknown) => e))).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('网络错误：统一提示且不透出底层异常细节；用户取消（AbortError）原样抛出', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const err = await sendRequest(INPUT).catch((e: unknown) => e)
    expect(isRequestError(err)).toBe(true)
    // 描述符不包含底层异常消息，仅含目标地址；文案按语言渲染
    expect((err as RequestError).descriptor).toEqual({ key: 'request.error.network', params: { url: 'http://a.test/api/v1/users?token=t' } })
    expect(formatMessage((err as RequestError).descriptor)).toMatch(/网络错误.*CORS.*CSP/)
    expect(formatMessage((err as RequestError).descriptor)).not.toContain('Failed to fetch')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('Aborted', 'AbortError')))
    const aborted = await sendRequest(INPUT).catch((e) => e)
    expect(isAbortError(aborted)).toBe(true)
  })
})

/**
 * 全局 Header 与局部 Header 的合并规则（集中实现，调试发送与预览共用）。
 */
describe('mergeHeaders', () => {
  it('局部未设置 → 继承全局；局部非空 → 覆盖全局', () => {
    expect(mergeHeaders({}, { Authorization: 'Bearer global' })).toEqual({ Authorization: 'Bearer global' })
    expect(mergeHeaders({ Authorization: 'Bearer local' }, { Authorization: 'Bearer global' })).toEqual({
      Authorization: 'Bearer local'
    })
  })

  it('名称匹配不区分大小写：Authorization 与 authorization 视为同一个 Header，不产生重复', () => {
    const merged = mergeHeaders({ authorization: 'Bearer local' }, { Authorization: 'Bearer global' })
    expect(merged).toEqual({ Authorization: 'Bearer local' })
    expect(Object.keys(merged)).toHaveLength(1)
    // 局部留空（大小写不同）→ 继承全局
    expect(mergeHeaders({ AUTHORIZATION: '' }, { authorization: 'Bearer global' })).toEqual({ authorization: 'Bearer global' })
  })

  it('局部清空 → 恢复继承全局，不发送空字符串覆盖', () => {
    expect(mergeHeaders({ Authorization: '' }, { Authorization: 'Bearer global' })).toEqual({ Authorization: 'Bearer global' })
  })

  it('两者均为空 → 不发送该 Header', () => {
    expect(mergeHeaders({ 'X-Empty': '' }, { 'X-Empty': '' })).toEqual({})
    expect(mergeHeaders({}, {})).toEqual({})
  })

  it('接口未声明的全局自定义 Header 同样生效；与局部 Header 共存', () => {
    const merged = mergeHeaders({ 'X-Local': 'l' }, { 'X-Custom-Global': 'g', Authorization: 'Bearer global' })
    expect(merged).toEqual({ 'X-Custom-Global': 'g', Authorization: 'Bearer global', 'X-Local': 'l' })
  })

  it('值为 0 / false 等字符串视为有效值，不被丢弃', () => {
    expect(mergeHeaders({ 'X-Retry': '0', 'X-Flag': 'false' }, {})).toEqual({ 'X-Retry': '0', 'X-Flag': 'false' })
  })

  it('全局值为空字符串视为未设置（删除全局后不再发送）', () => {
    expect(mergeHeaders({ A: 'local' }, { B: '' })).toEqual({ A: 'local' })
  })
})

describe('buildTryUrl（预览与发送共用）', () => {
  it('未填写的 Query 不拼接；0 / false 等字符串保留；path 占位符替换', () => {
    const url = buildTryUrl({
      method: 'get',
      baseUrl: 'http://x/',
      path: '/items/{id}',
      pathParams: { id: '0' },
      queryParams: { flag: 'false', empty: '', skip: undefined as unknown as string, keep: '0' },
      headers: {},
      body: undefined
    })
    expect(url).toBe('http://x/items/0?flag=false&keep=0')
  })

  it('未填写的 path 参数保留占位符（由调用方阻止发送）', () => {
    const url = buildTryUrl({ method: 'get', baseUrl: 'http://x', path: '/items/{id}', pathParams: {}, queryParams: {}, headers: {}, body: undefined })
    expect(url).toBe('http://x/items/{id}')
  })

  it('保留服务器 URL 中的路径部分，不产生重复斜杠 / 重复前缀', () => {
    expect(buildTryUrl({ method: 'get', baseUrl: 'https://api.example.com/v3', path: '/api/v1/users', pathParams: {}, queryParams: {}, headers: {}, body: undefined })).toBe(
      'https://api.example.com/v3/api/v1/users'
    )
    expect(buildTryUrl({ method: 'get', baseUrl: 'https://h/backend/', path: '/api/v1/users', pathParams: {}, queryParams: {}, headers: {}, body: undefined })).toBe(
      'https://h/backend/api/v1/users'
    )
  })
})

describe('请求地址安全校验', () => {
  it('仅接受 http / https，拒绝 javascript: / file: 与无法解析的地址', () => {
    useLocale('zh-CN')
    expect(validateRequestUrl('https://h/x')).toBeNull()
    expect(validateRequestUrl('http://h:8000/x?y=1')).toBeNull()
    expect(validateRequestUrl('javascript:alert(1)')).toEqual({ key: 'request.error.invalidUrl', params: { url: 'javascript:alert(1)' } })
    expect(formatMessage(validateRequestUrl('javascript:alert(1)'))).toMatch(/仅支持 http/)
    expect(formatMessage(validateRequestUrl('file:///etc/passwd'))).toMatch(/仅支持 http/)
    expect(formatMessage(validateRequestUrl('localhost:9000/custom'))).toMatch(/仅支持 http/)
  })

  it('跨源判断基于最终 URL 的协议 / 主机 / 端口', () => {
    const origin = 'https://example.com'
    expect(isCrossOrigin('https://example.com/backend/api', origin)).toBe(false)
    expect(isCrossOrigin('http://example.com/api', origin)).toBe(true)
    expect(isCrossOrigin('https://example.com:8443/api', origin)).toBe(true)
    expect(isCrossOrigin('https://api.example.com/v3', origin)).toBe(true)
  })

  it('敏感 Header 判定与继承提示一致', () => {
    for (const h of ['Authorization', 'authorization', 'X-Api-Key', 'api_key', 'Token', 'Cookie']) expect(isSensitiveHeader(h)).toBe(true)
    for (const h of ['Accept', 'X-Tenant', 'Content-Type']) expect(isSensitiveHeader(h)).toBe(false)
  })
})
