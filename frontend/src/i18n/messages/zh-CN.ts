// 简体中文消息资源（源语言）：
// - 本文件的对象结构即消息键类型（MessageSchema），en-US.ts 必须与其完全一致（编译期保证）；
// - 文案只覆盖 YaoDoc 自身生成的界面文本，不包含任何用户业务内容；
// - 插值统一使用命名参数 {name}；避免使用消息语法中的特殊字符 @ 与 |。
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
    closeOthersConfirm: '关闭其他标签，仅保留当前标签？',
    closeOthers: '关闭其他',
    closeAll: '关闭全部',
    selectEndpoint: '从左侧选择接口打开标签'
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
    // {servers} / {operationServers} / {baseUrl} 以 <code> 插槽渲染（见 HomeView 的 i18n-t）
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
    brand: 'API 文档',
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
    loginFailed: '登录失败：{message}',
    rateLimited: '登录尝试过于频繁，请稍后再试',
    invalidCredentials: '用户名或密码错误，请重试'
  }
}

/** 消息键类型：对象结构即键空间，其他语言必须满足同一结构 */
export type MessageSchema = typeof zhCN

export default zhCN
