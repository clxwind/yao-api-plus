/** Stable DOM ids shared by DocTabs (tab) and DocLayout (tabpanel). */
export function tabDomId(id: string): string {
  return `yaodoc-tab-${encodeURIComponent(id)}`
}

export function tabPanelDomId(id: string): string {
  return `yaodoc-tabpanel-${encodeURIComponent(id)}`
}
