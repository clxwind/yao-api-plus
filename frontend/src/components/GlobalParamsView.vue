<script setup lang="ts">
import { ref, reactive } from 'vue'
import { Plus, Delete, Edit } from '@element-plus/icons-vue'
import { useGlobalParamsStore, type GlobalParam, type GlobalParamType } from '@/store/globalParams'

const store = useGlobalParamsStore()

const dialogVisible = ref(false)
const isEdit = ref(false)
const form = reactive({ id: '', name: '', value: '', type: 'header' as GlobalParamType })

function resetForm(): void {
  form.id = ''
  form.name = ''
  form.value = ''
  form.type = 'header'
  isEdit.value = false
}

function openAdd(): void {
  resetForm()
  dialogVisible.value = true
}

function openEdit(row: GlobalParam): void {
  form.id = row.id
  form.name = row.name
  form.value = row.value
  form.type = row.type
  isEdit.value = true
  dialogVisible.value = true
}

function submit(): void {
  if (!form.name.trim()) return
  const payload = {
    name: form.name.trim(),
    value: form.value.trim(),
    type: form.type
  }
  if (isEdit.value) {
    store.update(form.id, payload)
  } else {
    store.add(payload)
  }
  dialogVisible.value = false
  resetForm()
}

function onDelete(row: GlobalParam): void {
  store.remove(row.id)
}
</script>

<template>
  <div class="gp-view">
    <div class="page-head">
      <h1 class="page-title">全局参数设置</h1>
    </div>

    <el-alert
      type="info"
      :closable="false"
      title="全局参数说明"
      description="在此添加全局参数后，所有接口的「调试」标签页会在发送时自动合并该参数（接口局部填写的值优先）。支持 header 与 query 两种方式。参数明文保存在当前浏览器的 localStorage 中（按文档实例隔离，跨会话保留），请勿在共用设备上保存真实长期凭证。"
      class="gp-alert"
    />

    <el-card shadow="never" class="gp-card">
      <template #header>
        <div class="gp-card-head">
          <span class="card-title">全局参数列表</span>
          <el-button type="primary" size="small" :icon="Plus" @click="openAdd">添加参数</el-button>
        </div>
      </template>

      <el-table :data="store.params" size="small" border stripe>
        <el-table-column prop="name" label="参数名称" min-width="160" />
        <el-table-column prop="value" label="参数值" min-width="220" />
        <el-table-column prop="type" label="参数类型" width="110">
          <template #default="{ row }">
            <el-tag size="small" effect="plain" :type="row.type === 'header' ? 'primary' : 'success'">{{ row.type }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="130" align="center">
          <template #default="{ row }">
            <div class="gp-actions">
              <el-button type="primary" link size="small" :icon="Edit" @click="openEdit(row)">编辑</el-button>
              <el-divider direction="vertical" />
              <el-button type="danger" link size="small" :icon="Delete" @click="onDelete(row)">删除</el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>

      <el-empty v-if="!store.params.length" description="暂无全局参数" :image-size="80" />
    </el-card>

    <el-dialog
      v-model="dialogVisible"
      :title="isEdit ? '编辑参数' : '新增参数'"
      width="420px"
      :close-on-click-modal="false"
      class="gp-dialog"
    >
      <el-form label-width="80px" size="default">
        <el-form-item label="参数名称" required>
          <el-input v-model="form.name" placeholder="请输入参数名称" />
        </el-form-item>
        <el-form-item label="参数值">
          <el-input v-model="form.value" placeholder="请输入参数值（可为空）" />
        </el-form-item>
        <el-form-item label="参数类型" required>
          <el-select v-model="form.type" style="width: 100%">
            <el-option label="header" value="header" />
            <el-option label="query" value="query" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button size="small" @click="dialogVisible = false">取消</el-button>
        <el-button size="small" type="primary" @click="submit">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.gp-view {
  max-width: 960px;
  margin: 0 auto;
  padding: 8px 0 24px;
}
.gp-alert {
  margin-bottom: 16px;
}
.gp-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.gp-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}
.gp-actions :deep(.el-divider--vertical) {
  margin: 0;
}
</style>
