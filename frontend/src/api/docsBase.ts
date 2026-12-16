/**
 * 解析文档页面所在目录（以 / 结尾），作为内部数据接口的基址，也是文档实例标识的来源。
 *
 * 后端对无末尾斜杠的页面访问会重定向到带斜杠地址，因此页面 URL 始终是目录形式；
 * 这里再做一次兜底：若 pathname 不以 / 结尾，则把最后一段视为目录并补齐斜杠。
 * 查询参数与片段不参与解析（页面带 ?query 或 #hash 时接口地址不受影响）。
 */
export function resolveDocsBase(pageUrl: string): string {
  const u = new URL(pageUrl)
  const pathname = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`
  return `${u.origin}${pathname}`
}
