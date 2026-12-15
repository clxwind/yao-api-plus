<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { User, Lock } from '@element-plus/icons-vue'
import { useDocStore } from '@/store/doc'

const doc = useDocStore()
const username = ref('')
const password = ref('')
const userInput = ref<InstanceType<typeof import('element-plus')['ElInput']> | null>(null)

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
      <div class="login-brand">
        <span class="login-logo">yao-api-plus</span>
        <span class="login-brand-text">API 文档</span>
      </div>

      <h1 class="login-title">{{ doc.title }}</h1>
      <p class="login-sub">请输入用户名和密码以访问接口文档</p>

      <el-alert
        v-if="doc.authError"
        class="login-err"
        type="error"
        :closable="false"
        :title="doc.authError"
      />

      <el-form @submit.prevent="onSubmit" label-position="top">
        <el-form-item>
          <el-input
            ref="userInput"
            v-model="username"
            size="large"
            :prefix-icon="User"
            placeholder="用户名"
            autocomplete="username"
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
            placeholder="密码"
            autocomplete="current-password"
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
          登 录
        </el-button>
      </el-form>

      <div class="login-foot">yao-api-plus · REST API 文档中心</div>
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
    radial-gradient(1100px 560px at 50% -12%, var(--yao-api-primary-soft), transparent 60%),
    var(--yao-api-bg);
  transition: background 0.2s ease;
}
.login-card {
  width: 384px;
  max-width: 92%;
  background: var(--yao-api-panel);
  border: 1px solid var(--yao-api-border);
  border-radius: var(--yao-api-radius-lg);
  padding: 34px 30px 24px;
  box-shadow: 0 14px 44px rgba(0, 0, 0, 0.08);
  transition: background 0.2s ease, border-color 0.2s ease;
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
  background: var(--yao-api-primary);
  border-radius: 6px;
  padding: 3px 10px;
  font-size: 16px;
}
.login-brand-text {
  font-size: 14px;
  color: var(--yao-api-muted);
}
.login-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--yao-api-text);
  margin: 0 0 4px;
}
.login-sub {
  font-size: 13px;
  color: var(--yao-api-muted);
  margin: 0 0 22px;
}
.login-err {
  margin-bottom: 16px;
}
.login-btn {
  width: 100%;
  letter-spacing: 4px;
}
.login-foot {
  margin-top: 18px;
  text-align: center;
  font-size: 12px;
  color: var(--yao-api-muted);
}
</style>
