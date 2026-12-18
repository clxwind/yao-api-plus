// 简体中文消息资源（源语言）：
// - 本文件的对象结构即消息键类型（MessageSchema），en-US.ts 必须与其完全一致（编译期保证）；
// - 文案只覆盖 YaoDoc 自身生成的界面文本，不包含任何用户业务内容；
// - 插值统一使用命名参数 {name}；避免使用消息语法中的特殊字符 @ 与 |（字面 { } 需写成 {'{'}）。
// - 解析层（schema-parse / baseUrl / request）只产出结构化描述符（键 + 参数），在此提供文案。
const zhCN = {
  app: {
    docTitle: 'YaoDoc 文档', // 浏览器标题的默认回退（业务标题优先）
    apiDocs: 'API 文档'
  },
  common: {
    copy: '复制',
    copied: '已复制到剪贴板',
    copyFailed: '复制失败，请手动选择复制',
    home: '主页',
    tabOps: '标签操作',
    tabsLabel: '接口标签',
    closeTab: '关闭 {name}',
    closeOthersConfirm: '关闭其他标签，仅保留当前标签？',
    closeOthers: '关闭其他',
    closeAll: '关闭全部',
    selectEndpoint: '从左侧选择接口打开标签',
    yes: '是',
    no: '否',
    unknown: '未知',
    cancel: '取消',
    confirm: '确定',
    edit: '编辑',
    delete: '删除'
  },
  locale: {
    label: '语言'
  },
  theme: {
    label: '皮肤',
    blue: '默认蓝',
    green: '翠绿',
    rose: '霞红',
    dark: '暗色'
  },
  layout: {
    expandSidebar: '展开侧边栏',
    collapseSidebar: '收起侧边栏',
    logout: '退出登录',
    searchPlaceholder: '搜索接口（路径 / 名称 / 方法）',
    backToTop: '返回顶部',
    export: '导出',
    exportAll: '导出全部文档 ({format})',
    exportCurrent: '导出当前接口 ({format})',
    loadFailed: '文档加载失败：{message}'
  },
  group: {
    title: '接口分组',
    management: '文档管理',
    globalParams: '全局参数设置',
    noMatch: '无匹配分组',
    ungrouped: '(未分组)'
  },
  home: {
    noDescription: '暂无简介，可在 FastAPI 中设置 description，或传给 YaoDoc(description="...")',
    serverInfo: '服务信息',
    // {servers} / {operationServers} / {baseUrl} 以 <code> 插槽渲染（见 HomeView 的 Translation 组件）
    serverInfoNote:
      '以上为基于 OpenAPI 全局 {servers} 与部署前缀解析的默认服务信息；具体接口可使用 {operationServers} 或调试区手动 {baseUrl} 覆盖，本信息不代表所有接口的唯一请求目标。',
    serverResolveFailed: '全局服务地址解析失败：{message}',
    unresolvedServer: '无法解析全局服务地址',
    host: 'Host',
    basePath: 'Base Path',
    stats: '接口统计',
    total: '接口总数',
    noEndpoints: '暂无接口',
    groups: '分组信息',
    groupName: '分组',
    endpointCount: '接口数',
    noGroups: '暂无分组',
    contact: '作者 / 联系',
    license: '许可证',
    terms: 'API 服务条款'
  },
  login: {
    subtitle: '请输入用户名和密码以访问接口文档',
    username: '用户名',
    password: '密码',
    submit: '登 录',
    footer: 'YaoDoc · REST API 文档中心'
  },
  errors: {
    network: '网络错误，无法连接文档服务',
    http: '请求失败（HTTP {status}）',
    // 非 axios / 非预期错误：原样透出错误消息（通常为英文技术信息）
    unexpected: '{message}',
    loadFailed: '文档加载失败',
    rateLimited: '登录尝试过于频繁，请稍后再试',
    invalidCredentials: '用户名或密码错误，请重试'
  },

  // ---- Schema 约束（键 = constraint.{kind}，与 schema-parse 的 ConstraintKind 一一对应） ----
  constraint: {
    range: '{min} ~ {max}',
    gt: '> {value}',
    gte: '≥ {value}',
    lt: '< {value}',
    lte: '≤ {value}',
    extra: '{keyword}: {value}',
    multipleOf: '必须为 {value} 的倍数',
    minLength: '最少 {value} 个字符',
    maxLength: '最多 {value} 个字符',
    charsRange: '{min} ~ {max} 个字符',
    pattern: '正则约束',
    minItems: '至少 {value} 项',
    maxItems: '最多 {value} 项',
    itemsRange: '{min} ~ {max} 项',
    uniqueItems: '元素不可重复',
    minProperties: '至少 {value} 个属性',
    maxProperties: '最多 {value} 个属性',
    propsRange: '{min} ~ {max} 个属性',
    noExtraProperties: '不允许额外属性',
    enum: '枚举：{values}',
    const: '固定值：{value}'
  },

  // ---- Schema 字段树 / 说明标签 ----
  schema: {
    required: '必填',
    optional: '可选',
    model: '模型：',
    type: '类型',
    file: '文件 · {type}',
    fileBinary: '文件 · binary',
    overriddenByOperation: '已覆盖 PathItem 级定义',
    unresolvableRef: '未解析引用',
    deprecated: '已废弃',
    recursiveRef: '递归引用 → {name}',
    unresolvable: {
      external: '外部引用',
      unsupported: '暂不支持的引用形式',
      wrongKind: '引用对象类型不匹配',
      missing: '引用不存在'
    },
    unresolvedRefDetail: '未解析引用（{reason}）：{name}',
    anyType: '任意类型',
    neverType: '不允许任何值',
    readOnly: 'readOnly · 仅响应，请求不发送',
    writeOnly: 'writeOnly · 仅请求，响应不返回',
    discriminator: '判别字段：{property}{mapping}',
    discriminatorMapping: '（{mapping}）',
    element: '元素：{description}',
    elementConstraint: '元素 {label}',
    elementDefault: '元素默认 {value}',
    elementDeprecated: '元素已废弃',
    advancedKeywords: '含高级关键字（{keywords}）· 见 Open 原始定义',
    branch: '分支 {n}',
    combinator: {
      allOfHint: '需同时满足所有分支',
      anyOfHint: '满足任一分支',
      oneOfHint: '恰好满足一个分支'
    },
    empty: '未声明字段结构'
  },

  // ---- 示例 ----
  example: {
    unavailable: {
      'no-schema': '未声明 Schema',
      untyped: 'Schema 无类型约束（any），无可靠示例',
      'unresolved-ref': '引用无法解析',
      never: 'Schema 不允许任何值',
      'no-branch': '组合分支均无法生成示例'
    },
    source: {
      declared: 'OpenAPI 声明',
      generated: '自动生成 · 未校验'
    },
    empty: '无法生成示例',
    emptyWithReason: '无法生成示例：{reason}',
    defaultTitle: '示例'
  },

  // ---- 接口详情 ----
  endpoint: {
    tabs: {
      doc: '文档',
      debug: '调试',
      open: 'Open',
      script: 'Script'
    },
    sections: {
      params: '请求参数',
      status: '响应状态',
      schema: '响应参数'
    },
    paramGroups: {
      path: 'Path 参数',
      query: 'Query 参数',
      header: 'Header 参数',
      cookie: 'Cookie 参数'
    },
    columns: {
      name: '参数名称',
      type: '数据类型',
      required: '必填',
      nullable: '可空',
      default: '默认值',
      description: '参数说明'
    },
    requestBody: '请求体',
    bodyRefUnresolvable: '请求体引用无法解析：{name}',
    refReasonWrap: '（{reason}）',
    refReason: {
      external: '外部引用，暂不自动加载',
      wrongKind: '引用目标不是 RequestBody 对象',
      missing: '文档中不存在'
    },
    noSchemaForContentType: '该 Content-Type 未声明 Schema 结构',
    noRequestBody: '未声明请求体',
    requestExample: '请求示例 · {type}',
    statusColumns: {
      code: '状态码',
      description: '说明',
      contentType: 'Content-Type',
      headers: '响应 Header'
    },
    refUnresolvable: '引用无法解析：{name}',
    noResponseBody: '无响应体',
    headersCount: '{count} 个',
    response: '响应 · {status}',
    responseHeaders: '响应 Header',
    responseRefUnresolvable: '响应引用无法解析：{name}',
    noContent: '该响应未声明内容（{reason}）',
    noContent204: '204 No Content',
    noContentOther: '无响应体',
    responseStructure: '响应结构：',
    seeResponseParams: '· 字段详情见「响应参数」',
    noResponseSchema: '该响应未声明 Schema，不推测数据结构',
    responseExample: '响应示例 · {status} · {type}',
    responseBodyNone: '该响应无响应体',
    noDeclaration: '该接口未声明参数、请求体与响应',
    contentType: 'Content-Type：',
    scriptAddressFailed: '无法生成示例请求地址：{reason}',
    scriptBaseUnresolved: 'Base URL 未解析',
    codeLang: {
      openapi: 'OpenAPI Operation'
    }
  },

  // ---- 在线调试 ----
  try: {
    title: '调试',
    subtitle: '在线调试',
    send: '发送',
    mock: '模拟',
    real: '真实',
    mockTitle: '模拟响应：由 OpenAPI 响应 schema 合成示例，不发起真实请求',
    baseUrlPlaceholder: 'Base URL（留空自动）',
    baseUrlTitle: '手动 Base URL 优先；留空则自动解析：接口 / 路径 / 全局 servers → origin + 部署前缀 → 当前站点',
    baseUrlUnresolved: 'Base URL 无法解析',
    baseUrlSourceTitle: 'Base URL 来源（手动设置优先；留空自动解析）',
    tabs: {
      path: '路径参数',
      header: '请求头',
      query: '查询参数',
      body: '请求体',
      cookie: 'Cookie'
    },
    unknownType: '未知类型',
    enumOptions: '可选：{values}',
    defaultHint: '默认 {value}',
    placeholderUnset: '未填写',
    placeholderEnum: '请选择（可不填）',
    placeholderBoolean: '未填写（可选 true / false）',
    placeholderType: '请输入 {type}',
    inheritOverridden: '已覆盖全局',
    inheritGlobal: '继承全局：{value}，输入可覆盖',
    inheritGlobalSensitive: '继承全局，输入可覆盖',
    inheritSensitive: '继承全局（已设置），输入可覆盖',
    globalHeaderNote: '全局 Header（接口未声明，随请求发送）',
    globalQueryNote: '全局 Query（接口未声明，随请求发送）',
    cookieNote:
      '浏览器限制：脚本无法通过 XHR/fetch 自行设置 Cookie 请求头（Forbidden Header Name），此处填写的 Cookie 在浏览器中不会被发送。如需验证 Cookie，请在文档站点域下设置真实 Cookie，或使用 API 调试工具 / 后端代理。',
    file: '文件',
    format: '格式化',
    bodySchema: '字段说明 / Schema',
    hideBodySchema: '收起字段说明',
    showBodySchema: '查看当前请求体的字段说明与约束',
    bodySchemaUnavailable: '当前媒体类型未声明可展示的请求体 Schema',
    bodySchemaPanelTitle: '请求体字段说明',
    bodySchemaPanelNote: '来自当前接口声明的 OpenAPI 请求体 Schema；编辑内容不会改变此处定义。',
    jsonBodyEditorLabel: 'JSON 请求体编辑器',
    jsonSyntaxError: 'JSON 语法错误，请检查引号、逗号、括号或花括号。',
    jsonSyntaxChecking: '正在检查 JSON 语法…',
    jsonSyntaxErrorsLimited: '错误较多，仅显示前 {limit} 处。',
    jsonBodyPlaceholder: 'JSON 请求体',
    textBodyPlaceholder: '文本请求体（默认留空，按需输入）',
    chooseFile: '选择文件',
    chooseFileOptional: '选择文件（可不选）',
    addRow: '+ 添加一行',
    formKey: '键',
    formValue: '值',
    response: '响应',
    mockTag: '模拟',
    responseHeaders: '响应头',
    responseBody: '响应体',
    crossOriginWarning: '目标服务 {origin} 与文档站点不同源：请求将携带已填写的 Header 与全局认证参数发送到该域，请确认目标可信。',
    missingPathParam: '路径参数未填写：{names}（必填，需填写后才能发送）',
    missingOtherParams: '未填写的必填参数：{names}（仍将发送，可用于验证服务端校验）',
    baseUrlUndetermined: '无法确定业务请求的 Base URL',
    cspBlocked:
      '目标源 {origin} 未在文档页 CSP 白名单中，浏览器会拦截该请求（实际目标：{url}）。请在服务端 YaoDoc(allowed_connect_origins=[...]) 中放行该源，或改为同源目标。',
    crossOriginConfirm: '请求将发送到其他源：{url}。将携带已填写的 Header、Query 与请求体（可能包含凭证），请确认目标可信。',
    crossOriginTitle: '跨源请求确认',
    continueSend: '继续发送',
    invalidJson: '请求体不是合法 JSON，已保留原输入',
    formatLimit: '请求体过大或嵌套过深，无法格式化，已保留原输入',
    view: {
      pretty: '结构化',
      raw: '原始文本',
      expandAll: '全部展开',
      collapseAll: '全部折叠',
      keys: '{count} 个键',
      items: '{count} 项',
      emptyObject: '空对象',
      emptyArray: '空数组',
      empty: '空响应（无响应体）',
      expandNode: '展开节点',
      collapseNode: '折叠节点',
      pageGapAbove: '↑ 上方还有 {hidden} 行未显示（当前页是逻辑行片段，不是完整 JSON 文档）；请使用上一页查看',
      pageGapBelow: '↓ 下方还有 {hidden} 行未显示（当前页是逻辑行片段，不是完整 JSON 文档）；请使用下一页查看',
      prevPage: '上一页',
      nextPage: '下一页',
      firstPage: '首页',
      lastPage: '末页',
      pageRange: '显示第 {start}–{end} 行，共 {total} 行逻辑行',
      pageOf: '第 {page} / {pages} 页',
      pageNote: '当前页仅为一个逻辑行窗口，不是完整 JSON 文档',
      pageContext: '起始位置：{path}',
      pageJumpLabel: '页码',
      jump: '跳转',
      invalid: '响应不是合法 JSON，已按原文显示',
      typeMismatch: 'Content-Type 声明为 {type}，但内容不是合法 JSON，已按原文显示',
      nonJsonType: 'Content-Type 为 {type}，内容是合法 JSON，已按结构化显示',
      tooLarge: '响应文本过长（{size} 个字符，超过 {limit} 个字符上限），已按原文显示，不提供结构化视图',
      tooDeep: 'JSON 嵌套超过 {depth} 层，已按原文显示',
      tooManyNodes: 'JSON 节点超过 {count} 个，已按原文显示',
      highlightOff: '响应文本较大，Raw 模式已停用语法高亮，按纯文本显示',
      rawSegmentNote: '大体积文本按分段纯文本显示（不做语法高亮）；复制可获得完整响应文本',
      binary: '二进制内容（{type}）按 UTF-8 解码显示，可能不可读；不提供文件预览或下载',
      duplicateKey: '重复键：同一对象中出现了相同键，重复成员仍分别保留',
      duplicateBadge: '重复',
      previewBadge: '预览 {shown}/{count} 字符',
      truncatedTitle: '已截断预览：共 {count} 字符；点击字段后可复制完整内容',
      titleTruncated: '（已截断，共 {count} 字符）',
      selectedKey: '键名',
      selectedValue: '字段值',
      fieldRawLength: '原始 token {count} 字符',
      fieldDecodedLength: '解码文本 {count} 字符',
      clearSelection: '取消选择',
      copyRawToken: '复制原始 token',
      copyDecodedText: '复制解码文本',
      copyRawHint: '完整原始 JSON token，含引号与转义，与响应原文逐字一致',
      copyDecodedHint: '完整 JSON 解码后的文本，不含外层引号',
      copiedRaw: '已复制完整原始 token',
      copiedDecoded: '已复制完整解码文本',
      copyNote: '原始 token 含引号与转义；解码文本是 JSON 解码后的内容。复制始终取得完整字段，不受预览长度限制。',
      viewField: '查看字段',
      fieldViewerTitle: '长字段查看',
      nodePath: '路径：{path}',
      viewRawToken: '原始 token',
      viewDecodedText: '解码文本',
      closeViewer: '关闭',
      segmentFirst: '首段',
      segmentPrev: '上一段',
      segmentNext: '下一段',
      segmentLast: '末段',
      segmentRange: '第 {start}–{end} 个字符，共 {total} 个字符',
      segmentOf: '第 {segment} / {count} 段',
      segmentJumpLabel: '分段页码',
      segmentNote: '每段显示受控长度的文本；使用分段按钮阅读完整内容，复制不受限制。',
      contentTypeMissing: '未提供 Content-Type',
      sizeTitle: '响应文本大小：浏览器解码后的文本按 UTF-8 编码估算，不是网络层原始字节'
    }
  },

  // ---- 请求层错误（request.ts 的 RequestError 描述符） ----
  request: {
    error: {
      invalidUrl: '请求地址无效（仅支持 http / https）：{url}',
      redirectBlocked:
        '目标返回了重定向，已阻止自动跟随（避免请求体、Query 与自定义凭证发往下一跳）。浏览器不会披露 Location；如需访问下一跳，请确认目标可信后手动调整 Base URL 重新发送。原请求：{url}',
      bodyOnGetHead: '浏览器不支持 GET / HEAD 请求携带请求体（当前请求体非空，实际也不会被发送）；请改用 POST 等方法或清空请求体。',
      network:
        '网络错误：无法连接 {url}（请确认目标可达；跨源目标还需目标服务允许 CORS，且其源已在文档页 CSP 白名单中；也可在调试区开启「模拟响应」）'
    }
  },

  // ---- Base URL（来源名称与解析错误描述符） ----
  baseUrl: {
    source: {
      manual: '手动设置',
      operation: '接口级 servers',
      'path-item': '路径级 servers',
      spec: '全局 servers',
      'root-path': '部署前缀回退',
      origin: '当前站点'
    },
    error: {
      variableNoDefault: '服务器地址变量未声明 default（OpenAPI 规范要求）：{names}',
      variableMissingDefault: '服务器地址变量未定义默认值：{names}',
      unresolvable: '服务器地址无法解析：{url}',
      notHttpBase: '服务器地址必须是 http(s) 地址且不含查询参数 / 片段：{url}',
      aggregatedNoServers: '聚合服务「{name}」的接口未声明 servers，无法确定业务请求目标；请手动设置 Base URL',
      originBase: '无法确定业务请求基址：{origin}',
      manualNonHttp: 'Base URL 无效：仅支持 http / https：{url}',
      manualInvalid: 'Base URL 无效：请输入完整地址（如 http://host:port/base）或以 / 开头的路径：{url}'
    }
  },

  // ---- 全局参数 ----
  globalParams: {
    title: '全局参数设置',
    alertTitle: '全局参数说明',
    alertText:
      '在此添加全局参数后，所有接口的「调试」标签页会在发送时自动合并该参数（接口局部填写的值优先）。支持 header 与 query 两种方式。参数明文保存在当前浏览器的 localStorage 中（按文档实例隔离，跨会话保留），请勿在共用设备上保存真实长期凭证。',
    list: '全局参数列表',
    add: '添加参数',
    columns: {
      name: '参数名称',
      value: '参数值',
      type: '参数类型',
      actions: '操作'
    },
    empty: '暂无全局参数',
    editTitle: '编辑参数',
    addTitle: '新增参数',
    namePlaceholder: '请输入参数名称',
    valuePlaceholder: '请输入参数值（可为空）'
  },

  // ---- 导出（Markdown / HTML / Word / PDF 中由 YaoDoc 生成的文案） ----
  export: {
    paramsTitle: '请求参数',
    requestBody: '请求体',
    requiredMarker: '（必填）',
    statusTitle: '响应状态',
    exampleTitle: '响应示例',
    columns: {
      name: '参数名称',
      description: '参数说明',
      in: '参数位置',
      required: '是否必须',
      type: '数据类型',
      code: '状态码',
      schema: 'Schema'
    },
    generatedBy: '由 YaoDoc 导出 · {date}'
  }
}

/** 消息键类型：对象结构即键空间，其他语言必须满足同一结构 */
export type MessageSchema = typeof zhCN

export default zhCN
