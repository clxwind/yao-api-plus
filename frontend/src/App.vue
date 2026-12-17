<script setup lang="ts">
import { onMounted } from 'vue'
import { useDocStore } from '@/store/doc'
import { useGlobalParamsStore } from '@/store/globalParams'
import { useEpLocale } from '@/i18n/element-plus'
import DocLayout from '@/components/DocLayout.vue'

const store = useDocStore()
const gp = useGlobalParamsStore()
// 根级唯一的 Element Plus 语言 provider：组件库内置文案与命令式弹窗均跟随应用语言
const epLocale = useEpLocale()

onMounted(() => {
  gp.load()
  void store.initAuth()
})
</script>

<template>
  <el-config-provider :locale="epLocale">
    <DocLayout />
  </el-config-provider>
</template>
