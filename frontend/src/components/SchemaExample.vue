<script setup lang="ts">
import { computed } from 'vue'
import { CopyDocument } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { formatMessage, useI18n, type MessageDescriptor } from '@/i18n'

/**
 * 可复制的示例展示（JSON 轻量语法高亮，零依赖）。
 *
 * - 高亮通过词法切分后以文本节点渲染（不使用 v-html / innerHTML），不存在 HTML 注入风险；
 * - 非 JSON 内容按纯文本展示；
 * - source：declared（OpenAPI 显式 example/examples）| generated（由 schema 自动生成，未校验）| none（无法生成）
 *   前两者为中性展示；仅 none（生成失败/无法解析）使用提示样式；
 * - 复制的是原始文本，而非带格式的 HTML。
 * - 无法生成的原因以消息描述符传入，按当前语言渲染。
 */
const props = defineProps<{
  title?: string
  /** 文本；空字符串表示无示例 */
  text: string
  source: 'declared' | 'generated' | 'none'
  /** 无法生成的原因（source=none 时展示，语言无关的描述符） */
  reason?: MessageDescriptor | null
}>()

type TokenType = 'key' | 'str' | 'num' | 'bool' | 'null' | 'punct'
interface Token {
  type: TokenType
  value: string
}

// 粘性正则：任一分支都不匹配空白，空白由 WS_RE 单独跳过
const JSON_TOKEN_RE = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(true|false)|(null)|([{}\[\],:])|([^\s{}\[\],:]+)/y
const WS_RE = /\s+/y

/**
 * 仅对合法 JSON 做高亮；其余内容返回 null（按纯文本展示）。
 * 逐 token 切分时先跳过空白，保证多行 / 缩进 JSON 的每个 token 与空白都完整保留
 * （渲染后的文本内容必须与原文逐字一致，仅着色不同）。
 */
function tokenize(text: string): Token[] | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    JSON.parse(trimmed)
  } catch {
    return null
  }
  const tokens: Token[] = []
  const pushWhitespace = (start: number, end: number) => {
    if (end > start) tokens.push({ type: 'punct', value: trimmed.slice(start, end) })
  }
  let m: RegExpExecArray | null
  let pos = 0
  while (pos < trimmed.length) {
    // 跳过并保留 token 之间的空白（含换行与缩进）
    WS_RE.lastIndex = pos
    const ws = WS_RE.exec(trimmed)
    if (ws) {
      pushWhitespace(pos, WS_RE.lastIndex)
      pos = WS_RE.lastIndex
    }
    if (pos >= trimmed.length) break
    JSON_TOKEN_RE.lastIndex = pos
    m = JSON_TOKEN_RE.exec(trimmed)
    if (!m) break
    const [full, str, colon, num, bool, nul, punct, other] = m
    if (str !== undefined) tokens.push({ type: colon ? 'key' : 'str', value: str })
    else if (num !== undefined) tokens.push({ type: 'num', value: num })
    else if (bool !== undefined) tokens.push({ type: 'bool', value: bool })
    else if (nul !== undefined) tokens.push({ type: 'null', value: nul })
    else if (punct !== undefined) tokens.push({ type: 'punct', value: punct })
    else tokens.push({ type: 'punct', value: other ?? full })
    if (colon) tokens.push({ type: 'punct', value: colon })
    if (JSON_TOKEN_RE.lastIndex <= pos) break
    pos = JSON_TOKEN_RE.lastIndex
  }
  return tokens
}

// 只切分一次；null 表示非 JSON（按纯文本展示）
const tokens = computed<Token[] | null>(() => tokenize(props.text))
const isJson = computed(() => tokens.value !== null)

const { t } = useI18n()
const sourceLabel = computed(() =>
  props.source === 'declared' ? t('example.source.declared') : props.source === 'generated' ? t('example.source.generated') : ''
)
const emptyText = computed(() => {
  if (!props.reason) return t('example.empty')
  return t('example.emptyWithReason', { reason: formatMessage(props.reason) })
})

async function copy(): Promise<void> {
  if (!props.text) return
  try {
    await navigator.clipboard.writeText(props.text)
    ElMessage.success(t('common.copied'))
  } catch {
    ElMessage.error(t('common.copyFailed'))
  }
}
</script>

<template>
  <div class="sx">
    <div class="sx-head">
      <span class="sx-title">{{ title ?? t('example.defaultTitle') }}</span>
      <span v-if="sourceLabel" class="sx-source" :class="source">{{ sourceLabel }}</span>
      <el-button v-if="text" size="small" text :icon="CopyDocument" class="sx-copy" @click="copy">{{ t('common.copy') }}</el-button>
    </div>
    <pre v-if="text" class="sx-body"><template v-if="isJson"><span v-for="(tok, i) in tokens" :key="i" class="tok" :class="`tok-${tok.type}`">{{ tok.value }}</span></template><template v-else>{{ text }}</template></pre>
    <div v-else class="sx-empty" :class="{ warn: source === 'none' }">{{ emptyText }}</div>
  </div>
</template>

<style scoped>
.sx {
  border: 1px solid var(--yaodoc-border);
  border-radius: var(--yaodoc-radius);
  overflow: hidden;
  margin-top: 12px;
}
.sx-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px 6px 12px;
  background: var(--yaodoc-bg);
  border-bottom: 1px solid var(--yaodoc-border);
}
.sx-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--yaodoc-subtext);
  font-family: 'SFMono-Regular', Consolas, monospace;
}
/* 来源标记为中性展示：正常示例不使用警告色 */
.sx-source {
  font-size: 11.5px;
  padding: 0 8px;
  line-height: 18px;
  border-radius: 10px;
  border: 1px solid var(--yaodoc-border);
  color: var(--yaodoc-muted);
  background: var(--yaodoc-panel);
}
.sx-copy {
  margin-left: auto;
}
.sx-body {
  margin: 0;
  padding: 12px 14px;
  max-height: 360px;
  overflow: auto;
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--yaodoc-text);
  background: var(--yaodoc-panel);
  white-space: pre-wrap;
  word-break: break-all;
}
.tok-key {
  color: var(--yaodoc-tok-key);
}
.tok-str {
  color: var(--yaodoc-tok-str);
}
.tok-num {
  color: var(--yaodoc-tok-num);
}
.tok-bool {
  color: var(--yaodoc-tok-bool);
}
.tok-null {
  color: var(--yaodoc-tok-null);
}
.tok-punct {
  color: var(--yaodoc-tok-punct);
}
.sx-empty {
  padding: 10px 14px;
  color: var(--yaodoc-muted);
  font-size: 12.5px;
}
.sx-empty.warn {
  color: #d4860b;
  background: #fff4e6;
}
</style>
