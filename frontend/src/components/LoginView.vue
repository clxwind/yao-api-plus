<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { User, Lock } from '@element-plus/icons-vue'
import { useDocStore } from '@/store/doc'
import { formatMessage, useI18n } from '@/i18n'
import LanguageSwitcher from './LanguageSwitcher.vue'

const doc = useDocStore()
const { t } = useI18n()
const username = ref('')
const password = ref('')
const userInput = ref<InstanceType<typeof import('element-plus')['ElInput']> | null>(null)

// 登录失败原因：store 只保存消息描述符，这里按当前语言渲染（切换语言后提示随之更新）
const authErrorText = computed(() => formatMessage(doc.authError))

onMounted(() => {
  // 进入登录页即聚焦用户名输入框
  userInput.value?.focus()
})

async function onSubmit(): Promise<void> {
  if (!username.value || !password.value) return
  await doc.login(username.value, password.value)
}
</script>

<template>
  <div class="login-wrap">
    <div class="login-card">
      <!-- 语言切换：登录页无顶部操作区，单独提供入口；切换不重置已输入内容 -->
      <div class="login-locale">
        <LanguageSwitcher />
      </div>

      <div class="login-brand">
        <span class="login-logo">YaoDoc</span>
        <span class="login-brand-text">{{ t('app.apiDocs') }}</span>
      </div>

      <h1 class="login-title">{{ doc.title }}</h1>
      <p class="login-sub">{{ t('login.subtitle') }}</p>

      <el-alert
        v-if="doc.authError"
        class="login-err"
        type="error"
        :closable="false"
        :title="authErrorText"
      />

      <el-form @submit.prevent="onSubmit" label-position="top">
        <el-form-item>
          <el-input
            ref="userInput"
            v-model="username"
            size="large"
            :prefix-icon="User"
            :placeholder="t('login.username')"
            autocomplete="username"
            data-testid="login-username"
            @keyup.enter="onSubmit"
          />
        </el-form-item>
        <el-form-item>
          <el-input
            v-model="password"
            size="large"
            type="password"
            show-password
            :prefix-icon="Lock"
            :placeholder="t('login.password')"
            autocomplete="current-password"
            data-testid="login-password"
            @keyup.enter="onSubmit"
          />
        </el-form-item>
        <el-button
          type="primary"
          class="login-btn"
          size="large"
          :loading="doc.authBusy"
          @click="onSubmit"
        >
          {{ t('login.submit') }}
        </el-button>
      </el-form>

      <div class="login-foot">{{ t('login.footer') }}</div>
    </div>
  </div>
</template>

<style scoped>
.login-wrap {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background:
    radial-gradient(1100px 560px at 50% -12%, var(--yaodoc-primary-soft), transparent 60%),
    var(--yaodoc-bg);
  transition: background 0.2s ease;
}
.login-card {
  position: relative;
  width: 384px;
  max-width: 92%;
  background: var(--yaodoc-panel);
  border: 1px solid var(--yaodoc-border);
  border-radius: var(--yaodoc-radius-lg);
  padding: 34px 30px 24px;
  box-shadow: 0 14px 44px rgba(0, 0, 0, 0.08);
  transition: background 0.2s ease, border-color 0.2s ease;
}
.login-locale {
  position: absolute;
  top: 8px;
  right: 10px;
}
.login-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 20px;
}
.login-logo {
  font-weight: 700;
  color: #fff;
  background: var(--yaodoc-primary);
  border-radius: 6px;
  padding: 3px 10px;
  font-size: 16px;
}
.login-brand-text {
  font-size: 14px;
  color: var(--yaodoc-muted);
}
.login-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--yaodoc-text);
  margin: 0 0 4px;
}
.login-sub {
  font-size: 13px;
  color: var(--yaodoc-muted);
  margin: 0 0 22px;
}
.login-err {
  margin-bottom: 16px;
}
.login-btn {
  width: 100%;
  letter-spacing: 4px;
}
/* 英文按钮文案不使用中文字距 */
.login-btn:lang(en) {
  letter-spacing: normal;
}
.login-foot {
  margin-top: 18px;
  text-align: center;
  font-size: 12px;
  color: var(--yaodoc-muted);
}
</style>
