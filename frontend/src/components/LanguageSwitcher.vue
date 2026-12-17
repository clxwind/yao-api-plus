<script setup lang="ts">
// 语言切换入口：主布局头部与登录页共用。
// 选项固定使用语言自身名称（简体中文 / English），不参与翻译；
// 选择后立即生效（无页面刷新），并由 setLocale 持久化到当前文档实例。
import { computed } from 'vue'
import { ArrowDown } from '@element-plus/icons-vue'
import { LOCALES, setLocale, useI18n, type LocaleCode } from '@/i18n'

const { t, locale } = useI18n()

const current = computed(() => LOCALES.find((l) => l.code === locale.value) ?? LOCALES[LOCALES.length - 1])

function onCommand(code: LocaleCode): void {
  if (code !== locale.value) setLocale(code)
}
</script>

<template>
  <el-dropdown class="locale-switcher" trigger="click" @command="onCommand">
    <el-button
      text
      size="small"
      class="locale-btn"
      :title="t('locale.label')"
      :aria-label="t('locale.label')"
      data-testid="locale-trigger"
    >
      <span class="locale-name">{{ current.nativeName }}</span>
      <el-icon class="el-icon--right locale-arrow"><ArrowDown /></el-icon>
    </el-button>
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item
          v-for="l in LOCALES"
          :key="l.code"
          :command="l.code"
          :class="{ 'locale-active': l.code === locale }"
          :data-testid="`locale-option-${l.code}`"
        >
          {{ l.nativeName }}
        </el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
</template>

<style scoped>
.locale-btn {
  padding: 4px 6px;
}
.locale-name {
  font-size: 13px;
}
.locale-arrow {
  font-size: 12px;
}
.locale-active {
  color: var(--el-color-primary);
  font-weight: 600;
}
</style>
