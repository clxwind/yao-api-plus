<script setup lang="ts">
import { ref, reactive } from 'vue'
import { Plus, Delete, Edit } from '@element-plus/icons-vue'
import { useGlobalParamsStore, type GlobalParam, type GlobalParamType } from '@/store/globalParams'
import { useI18n } from '@/i18n'

const store = useGlobalParamsStore()
const { t } = useI18n()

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
      <h1 class="page-title">{{ t('globalParams.title') }}</h1>
    </div>

    <el-alert
      type="info"
      :closable="false"
      :title="t('globalParams.alertTitle')"
      :description="t('globalParams.alertText')"
      class="gp-alert"
    />

    <el-card shadow="never" class="gp-card">
      <template #header>
        <div class="gp-card-head">
          <span class="card-title">{{ t('globalParams.list') }}</span>
          <el-button type="primary" size="small" :icon="Plus" @click="openAdd">{{ t('globalParams.add') }}</el-button>
        </div>
      </template>

      <el-table :data="store.params" size="small" border stripe>
        <el-table-column prop="name" :label="t('globalParams.columns.name')" min-width="160" />
        <el-table-column prop="value" :label="t('globalParams.columns.value')" min-width="220" />
        <el-table-column prop="type" :label="t('globalParams.columns.type')" width="110">
          <template #default="{ row }">
            <el-tag size="small" effect="plain" :type="row.type === 'header' ? 'primary' : 'success'">{{ row.type }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('globalParams.columns.actions')" width="130" align="center">
          <template #default="{ row }">
            <div class="gp-actions">
              <el-button type="primary" link size="small" :icon="Edit" @click="openEdit(row)">{{ t('common.edit') }}</el-button>
              <el-divider direction="vertical" />
              <el-button type="danger" link size="small" :icon="Delete" @click="onDelete(row)">{{ t('common.delete') }}</el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>

      <el-empty v-if="!store.params.length" :description="t('globalParams.empty')" :image-size="80" />
    </el-card>

    <el-dialog
      v-model="dialogVisible"
      :title="isEdit ? t('globalParams.editTitle') : t('globalParams.addTitle')"
      width="420px"
      :close-on-click-modal="false"
      class="gp-dialog"
    >
      <el-form label-width="80px" size="default">
        <el-form-item :label="t('globalParams.columns.name')" required>
          <el-input v-model="form.name" :placeholder="t('globalParams.namePlaceholder')" />
        </el-form-item>
        <el-form-item :label="t('globalParams.columns.value')">
          <el-input v-model="form.value" :placeholder="t('globalParams.valuePlaceholder')" />
        </el-form-item>
        <el-form-item :label="t('globalParams.columns.type')" required>
          <el-select v-model="form.type" style="width: 100%">
            <el-option label="header" value="header" />
            <el-option label="query" value="query" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button size="small" @click="dialogVisible = false">{{ t('common.cancel') }}</el-button>
        <el-button size="small" type="primary" @click="submit">{{ t('common.confirm') }}</el-button>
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
