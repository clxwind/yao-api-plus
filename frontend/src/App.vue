<script setup lang="ts">
import { onMounted } from 'vue'
import { useDocStore } from '@/store/doc'
import { useGlobalParamsStore } from '@/store/globalParams'
import DocLayout from '@/components/DocLayout.vue'

const store = useDocStore()
const gp = useGlobalParamsStore()
onMounted(() => {
  gp.load()
  void store.initAuth()
})
</script>

<template>
  <DocLayout />
</template>
