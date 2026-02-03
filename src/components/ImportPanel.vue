<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { ImportResult } from '../types'
import { importGuestsFromExcel } from '../utils/excel'

const emit = defineEmits<{
  (e: 'imported', v: ImportResult): void
}>()

const fileRef = ref<File | null>(null)
const importing = ref(false)
const result = ref<ImportResult | null>(null)

const previewRows = computed(() => {
  if (!result.value) return []
  return result.value.guests.map((g) => ({
    name: g.name,
    cardText: g.cardText,
    seatInfo: `${g.seatRow}排${g.seatCol}座`,
  }))
})

async function onFileChange(uploadFile: { raw?: File }) {
  const f = uploadFile.raw
  if (!f) return
  fileRef.value = f
  importing.value = true
  try {
    const r = await importGuestsFromExcel(f)
    result.value = r
    emit('imported', r)

    if (r.warnings.length > 0) {
      ElMessage.warning(`已导入，但有 ${r.warnings.length} 条提醒（可在下方查看）`)
    } else {
      ElMessage.success('导入成功')
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    ElMessage.error(`导入失败：${msg}`)
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <el-card shadow="never">
    <template #header>
      <div style="display: flex; align-items: center; justify-content: space-between">
        <div>1. 导入 Excel</div>
        <el-upload
          accept=".xlsx,.xls"
          :auto-upload="false"
          :show-file-list="false"
          :on-change="onFileChange"
          :disabled="importing"
        >
          <el-button type="primary" :loading="importing">选择文件</el-button>
        </el-upload>
      </div>
    </template>

    <div v-if="result" style="display: grid; gap: 12px">
      <el-alert
        type="success"
        :closable="false"
        show-icon
        :title="`已读取 ${result.guests.length} 条记录；座位范围：${result.maxRow} 排 × ${result.maxCol} 列`"
        style="background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3);"
      />

      <el-table :data="previewRows" size="small" max-height="280" style="--el-table-bg-color: transparent; --el-table-tr-bg-color: #0f172a; --el-table-header-bg-color: #1e293b; --el-table-border-color: #334155; --el-table-row-hover-bg-color: #22d3ee; --el-table-text-color: #e2e8f0;">
        <el-table-column label="座位信息" width="120">
          <template #default="{ row }">
            <span style="color: #94a3b8;">{{ row.seatInfo }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="name" label="参会人姓名" width="160" />
        <el-table-column prop="cardText" label="席卡" />
      </el-table>

      <el-collapse v-if="result.warnings.length > 0" style="--el-collapse-header-bg-color: transparent; --el-collapse-content-bg-color: transparent;">
        <el-collapse-item title="提醒 / 跳过项" name="warnings">
          <div style="display: grid; gap: 6px">
            <div v-for="(w, i) in result.warnings" :key="i" style="font-size: 12px; color: #f59e0b;">
              {{ w }}
            </div>
          </div>
        </el-collapse-item>
      </el-collapse>
    </div>

    <div v-else style="color: #64748b;">
      请选择 Excel（建议包含列：序号 / 参会人姓名 / 报名手机号 / 是否vip / 是否确认参加 / 座位信息 / 席卡；程序会用到：参会人姓名 / 座位信息 / 席卡。座位信息格式：x排x座）
    </div>
  </el-card>
</template>
