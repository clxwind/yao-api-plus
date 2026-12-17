// English (en-US) message resources.
// The object is typed against the zh-CN schema: a missing, extra, or misplaced key
// fails `vue-tsc --noEmit`. Do not rely on runtime fallback to hide gaps.
import type { MessageSchema } from './zh-CN'

const enUS: MessageSchema = {
  app: {
    docTitle: 'YaoDoc Docs',
    apiDocs: 'API Docs'
  },
  common: {
    copy: 'Copy',
    copied: 'Copied to clipboard',
    copyFailed: 'Copy failed, please select and copy manually',
    home: 'Home',
    tabOps: 'Tab actions',
    closeOthersConfirm: 'Close other tabs and keep only this one?',
    closeOthers: 'Close others',
    closeAll: 'Close all',
    selectEndpoint: 'Select an endpoint on the left to open a tab'
  },
  locale: {
    label: 'Language'
  },
  theme: {
    label: 'Theme',
    blue: 'Default Blue',
    green: 'Green',
    rose: 'Rose',
    dark: 'Dark'
  },
  layout: {
    expandSidebar: 'Expand sidebar',
    collapseSidebar: 'Collapse sidebar',
    logout: 'Sign out',
    searchPlaceholder: 'Search endpoints (path / name / method)',
    export: 'Export',
    exportAll: 'Export all docs ({format})',
    exportCurrent: 'Export current endpoint ({format})',
    loadFailed: 'Failed to load docs: {message}'
  },
  group: {
    title: 'Endpoint Groups',
    management: 'Documentation',
    globalParams: 'Global Parameters',
    noMatch: 'No matching groups',
    ungrouped: '(Ungrouped)'
  },
  home: {
    noDescription: 'No description yet. Set description in FastAPI, or pass YaoDoc(description="...")',
    serverInfo: 'Server Info',
    serverInfoNote:
      'The default server info above is resolved from the OpenAPI root {servers} and the deployment prefix. A specific endpoint may override it with {operationServers} or a manual {baseUrl} in the debugger; it is not the only request target for every endpoint.',
    serverResolveFailed: 'Failed to resolve the global server address: {message}',
    unresolvedServer: 'Unable to resolve the global server address',
    host: 'Host',
    basePath: 'Base Path',
    stats: 'Endpoint Stats',
    total: 'Endpoints',
    noEndpoints: 'No endpoints',
    groups: 'Groups',
    groupName: 'Group',
    endpointCount: 'Endpoints',
    noGroups: 'No groups',
    contact: 'Author / Contact',
    license: 'License',
    terms: 'Terms of Service'
  },
  login: {
    brand: 'API Docs',
    subtitle: 'Enter your username and password to access the API docs',
    username: 'Username',
    password: 'Password',
    submit: 'Sign in',
    footer: 'YaoDoc · REST API Documentation'
  },
  errors: {
    network: 'Network error: unable to reach the docs service',
    http: 'Request failed (HTTP {status})',
    unexpected: '{message}',
    loadFailed: 'Failed to load docs',
    loginFailed: 'Sign-in failed: {message}',
    rateLimited: 'Too many sign-in attempts, please try again later',
    invalidCredentials: 'Incorrect username or password, please try again'
  }
}

export default enUS
