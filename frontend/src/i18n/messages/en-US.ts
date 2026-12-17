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
    selectEndpoint: 'Select an endpoint on the left to open a tab',
    yes: 'Yes',
    no: 'No',
    unknown: 'Unknown',
    cancel: 'Cancel',
    confirm: 'OK',
    edit: 'Edit',
    delete: 'Delete'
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
  },

  // ---- Schema constraints (keys mirror ConstraintKind in schema-parse.ts) ----
  constraint: {
    range: '{min} ~ {max}',
    gt: '> {value}',
    gte: '≥ {value}',
    lt: '< {value}',
    lte: '≤ {value}',
    extra: '{keyword}: {value}',
    multipleOf: 'Must be a multiple of {value}',
    minLength: 'At least {value} characters',
    maxLength: 'At most {value} characters',
    charsRange: '{min} ~ {max} characters',
    pattern: 'Regex pattern',
    minItems: 'At least {value} items',
    maxItems: 'At most {value} items',
    itemsRange: '{min} ~ {max} items',
    uniqueItems: 'Items must be unique',
    minProperties: 'At least {value} properties',
    maxProperties: 'At most {value} properties',
    propsRange: '{min} ~ {max} properties',
    noExtraProperties: 'No additional properties',
    enum: 'Enum: {values}',
    const: 'Const: {value}'
  },

  // ---- Schema field tree / description tags ----
  schema: {
    required: 'Required',
    optional: 'Optional',
    model: 'Model',
    type: 'Type',
    file: 'File · {type}',
    fileBinary: 'File · binary',
    overriddenByOperation: 'Overrides the PathItem-level definition',
    unresolvableRef: 'Unresolved reference',
    deprecated: 'Deprecated',
    recursiveRef: 'Recursive reference → {name}',
    unresolvable: {
      external: 'external reference',
      unsupported: 'unsupported reference form',
      wrongKind: 'referenced object has an unexpected type',
      missing: 'referenced object does not exist'
    },
    unresolvedRefDetail: 'Unresolved reference ({reason}): {name}',
    anyType: 'Any value',
    neverType: 'No value allowed',
    readOnly: 'readOnly · response only, not sent in requests',
    writeOnly: 'writeOnly · request only, not returned in responses',
    discriminator: 'Discriminator: {property}{mapping}',
    discriminatorMapping: ' ({mapping})',
    element: 'Item: {description}',
    elementConstraint: 'Item {label}',
    elementDefault: 'Item default {value}',
    elementDeprecated: 'Item deprecated',
    advancedKeywords: 'Contains advanced keywords ({keywords}) · see the raw Open definition',
    branch: 'Branch {n}',
    combinator: {
      allOfHint: 'Must satisfy all branches',
      anyOfHint: 'Must satisfy at least one branch',
      oneOfHint: 'Must satisfy exactly one branch'
    },
    empty: 'No field structure declared'
  },

  // ---- Examples ----
  example: {
    unavailable: {
      'no-schema': 'No Schema declared',
      untyped: 'Schema has no type constraint (any); no reliable example',
      'unresolved-ref': 'Reference cannot be resolved',
      never: 'Schema allows no value',
      'no-branch': 'No branch yields an example'
    },
    source: {
      declared: 'Declared in OpenAPI',
      generated: 'Auto-generated · unvalidated'
    },
    empty: 'Unable to generate an example',
    emptyWithReason: 'Unable to generate an example: {reason}',
    defaultTitle: 'Example'
  },

  // ---- Endpoint detail ----
  endpoint: {
    tabs: {
      doc: 'Docs',
      debug: 'Debugger',
      open: 'Open',
      script: 'Script'
    },
    sections: {
      params: 'Request',
      status: 'Responses',
      schema: 'Response Schema'
    },
    paramGroups: {
      path: 'Path Params',
      query: 'Query Params',
      header: 'Header Params',
      cookie: 'Cookie Params'
    },
    columns: {
      name: 'Name',
      type: 'Type',
      required: 'Required',
      nullable: 'Nullable',
      default: 'Default',
      description: 'Description'
    },
    requestBody: 'Request Body',
    bodyRefUnresolvable: 'Request body reference cannot be resolved: {name}',
    refReason: {
      external: 'external reference, not loaded automatically',
      wrongKind: 'the referenced object is not a RequestBody',
      missing: 'not found in this document'
    },
    noSchemaForContentType: 'No Schema declared for this Content-Type',
    noRequestBody: 'No request body declared',
    requestExample: 'Request example · {type}',
    statusColumns: {
      code: 'Status',
      description: 'Description',
      contentType: 'Content-Type',
      headers: 'Headers'
    },
    refUnresolvable: 'Reference cannot be resolved: {name}',
    noResponseBody: 'No response body',
    headersCount: '{count}',
    response: 'Response · {status}',
    responseHeaders: 'Response Headers',
    responseRefUnresolvable: 'Response reference cannot be resolved: {name}',
    noContent: 'This response declares no content ({reason})',
    noContent204: '204 No Content',
    noContentOther: 'no response body',
    responseStructure: 'Response structure',
    seeResponseParams: '· see "Response Schema" for field details',
    noResponseSchema: 'No Schema declared for this response; structure is not guessed',
    responseExample: 'Response example · {status} · {type}',
    responseParams: 'Response Schema',
    responseBodyNone: 'This response has no body',
    noDeclaration: 'This endpoint declares no parameters, request body or responses',
    contentType: 'Content-Type: ',
    scriptAddressFailed: 'Unable to build the sample request URL: {reason}',
    scriptBaseUnresolved: 'Base URL is unresolved',
    codeLang: {
      openapi: 'OpenAPI Operation'
    }
  },

  // ---- Try-it-out ----
  try: {
    title: 'Debugger',
    subtitle: 'Try It Out',
    send: 'Send',
    mock: 'Mock',
    real: 'Real',
    mockTitle: 'Mock response: synthesized from the OpenAPI response schema; no real request is sent',
    baseUrlPlaceholder: 'Base URL (blank = auto)',
    baseUrlTitle:
      'A manual Base URL takes precedence; leave blank to resolve automatically: operation / path / global servers → origin + deployment prefix → current site',
    baseUrlUnresolved: 'Base URL cannot be resolved',
    baseUrlSourceTitle: 'Base URL source (manual wins; blank = automatic)',
    tabs: {
      path: 'Path Params',
      header: 'Headers',
      query: 'Query Params',
      body: 'Body',
      cookie: 'Cookie'
    },
    unknownType: 'Unknown type',
    enumOptions: 'Options: {values}',
    defaultHint: 'Default {value}',
    placeholderUnset: 'Not set',
    placeholderEnum: 'Select (optional)',
    placeholderBoolean: 'Not set (optional true / false)',
    placeholderType: 'Enter {type}',
    inheritOverridden: 'Overrides global',
    inheritGlobal: 'Inherits global: {value}; type to override',
    inheritGlobalSensitive: 'Inherits global; type to override',
    inheritSensitive: 'Inherits global (set); type to override',
    overriddenHint: 'Overrides global; type to override',
    globalHeaderNote: 'Global header (not declared by this endpoint; sent with every request)',
    globalQueryNote: 'Global query (not declared by this endpoint; sent with every request)',
    cookieNote:
      'Browser limitation: scripts cannot set the Cookie request header via XHR/fetch (Forbidden Header Name), so cookies entered here are not sent. To test cookies, set a real cookie on the docs origin or use an API client / backend proxy.',
    file: 'File',
    format: 'Format',
    jsonBodyPlaceholder: 'JSON request body',
    textBodyPlaceholder: 'Text request body (blank by default; type as needed)',
    chooseFile: 'Select File',
    chooseFileOptional: 'Choose file (optional)',
    addRow: '+ Add row',
    response: 'Response',
    mockTag: 'Mock',
    responseHeaders: 'Response Headers',
    responseBody: 'Response Body',
    crossOriginWarning:
      'Target {origin} is on a different origin than the docs: the request will send the entered headers and global auth parameters to that origin. Make sure it is trusted.',
    missingPathParam: 'Path parameters not set: {names} (required; fill them in before sending)',
    missingOtherParams: 'Required parameters not set: {names} (still sent; useful to test server-side validation)',
    baseUrlUndetermined: 'Unable to determine the Base URL for the request',
    cspBlocked:
      'Origin {origin} is not in the docs page CSP allow-list, so the browser will block this request (target: {url}). Allow the origin on the server with YaoDoc(allowed_connect_origins=[...]), or use a same-origin target.',
    crossOriginConfirm:
      'The request will be sent to another origin: {url}. It carries the entered headers, query and body (possibly including credentials). Make sure the target is trusted.',
    crossOriginTitle: 'Cross-origin request',
    continueSend: 'Send anyway',
    invalidJson: 'Request body is not valid JSON'
  },

  // ---- Request layer errors (descriptors carried by RequestError) ----
  request: {
    error: {
      invalidUrl: 'Invalid request URL (only http / https): {url}',
      redirectBlocked:
        'The target returned a redirect; automatic following is blocked (to avoid sending the body, query and custom credentials to the next hop). The browser does not disclose Location; to reach the next hop, make sure it is trusted and adjust the Base URL manually, then send again. Original request: {url}',
      bodyOnGetHead:
        'Browsers do not allow a request body on GET / HEAD (the current body is non-empty and would not be sent anyway); use POST or another method, or clear the body.',
      network:
        'Network error: cannot reach {url} (check that the target is reachable; cross-origin targets must allow CORS and be in the docs page CSP allow-list, or enable "Mock" in the debugger)'
    }
  },

  // ---- Base URL (source labels and resolution error descriptors) ----
  baseUrl: {
    source: {
      manual: 'Manual',
      operation: 'Operation servers',
      'path-item': 'Path Item servers',
      spec: 'Global servers',
      'root-path': 'Deployment prefix fallback',
      origin: 'Current site'
    },
    error: {
      variableNoDefault: 'Server URL variable has no default (required by the OpenAPI spec): {names}',
      variableMissingDefault: 'Server URL variable has no default value: {names}',
      unresolvable: 'Server URL cannot be resolved: {url}',
      notHttpBase: 'Server URL must be an http(s) address without query or fragment: {url}',
      aggregatedNoServers:
        'Endpoints of aggregated service "{name}" declare no servers, so the request target cannot be determined; set the Base URL manually',
      originBase: 'Unable to determine the request base URL: {origin}',
      manualNonHttp: 'Invalid Base URL: only http / https: {url}',
      manualInvalid: 'Invalid Base URL: enter a full address (e.g. http://host:port/base) or a path starting with /: {url}'
    }
  },

  // ---- Global parameters ----
  globalParams: {
    title: 'Global Parameters',
    alertTitle: 'About global parameters',
    alertText:
      'Parameters added here are merged automatically into every request sent from the "Debugger" tab (values entered on the endpoint take precedence). Both header and query are supported. Parameters are stored in plain text in this browser\'s localStorage (isolated per docs instance, kept across sessions); do not store real long-lived credentials on shared devices.',
    list: 'Global parameter list',
    add: 'Add parameter',
    columns: {
      name: 'Name',
      value: 'Value',
      type: 'Type',
      actions: 'Actions'
    },
    empty: 'No global parameters',
    editTitle: 'Edit parameter',
    addTitle: 'New parameter',
    namePlaceholder: 'Enter parameter name',
    valuePlaceholder: 'Enter value (optional)'
  },

  // ---- Exports (text generated by YaoDoc in Markdown / HTML / Word / PDF) ----
  export: {
    paramsTitle: 'Request Parameters',
    requestBody: 'Request Body',
    requiredMarker: ' (required)',
    statusTitle: 'Responses',
    exampleTitle: 'Response Example',
    columns: {
      name: 'Name',
      description: 'Description',
      in: 'In',
      required: 'Required',
      type: 'Type',
      code: 'Status',
      schema: 'Schema'
    },
    generatedBy: 'Exported by YaoDoc · {date}'
  }
}

export default enUS
