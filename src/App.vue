<script setup lang="ts">
import { computed, ref } from 'vue'
import ImportPanel from './components/ImportPanel.vue'
import SeatEditor from './components/SeatEditor.vue'
import type { ImportResult } from './types'

const importResult = ref<ImportResult | null>(null)

const canEdit = computed(() => {
  return !!importResult.value && importResult.value.guests.length > 0 && importResult.value.maxRow > 0 && importResult.value.maxCol > 0
})
</script>

<template>
  <div class="app">
    <el-container style="height: 100vh">
      <el-header class="header">
        <div class="title">座位图工具（Excel 导入 / 拖拽旋转 / 导出 Excel）</div>
      </el-header>
      <el-main class="main">
        <div class="grid">
          <ImportPanel @imported="(r) => (importResult = r)" />

          <div v-if="canEdit" class="editor">
            <SeatEditor
              :guests="importResult!.guests"
              :original-rows="importResult!.originalRows"
              :max-row="importResult!.maxRow"
              :max-col="importResult!.maxCol"
            />
          </div>
          <el-empty v-else description="请先导入 Excel 以生成座位图" />
        </div>
      </el-main>
    </el-container>
  </div>
</template>

<style scoped>
.app {
  height: 100vh;
}

.header {
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--tech-border);
  background: linear-gradient(90deg, #0a0f1c, #111827);
  box-shadow: 0 2px 20px rgba(6, 182, 212, 0.2);
}

.title {
  font-weight: 600;
  font-size: 18px;
  background: linear-gradient(135deg, #06b6d4, #3b82f6, #8b5cf6);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

.main {
  padding: 16px;
}

.grid {
  display: grid;
  gap: 16px;
}

.editor {
  min-height: 520px;
}
</style>
