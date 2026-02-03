<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { AssignmentMap, Guest, Seat } from '../types'
import { exportSeatMap, exportSeatGrid } from '../utils/excel'
import { createId } from '../utils/id'
import { generateSeatGrid, seatKey } from '../utils/seats'

const props = defineProps<{
  guests: Guest[]
  originalRows: Record<string, unknown>[]
  maxRow: number
  maxCol: number
}>()

const seats = ref<Seat[]>([])
const selectedSeatId = ref<string | null>(null)

const guestList = ref<Guest[]>([])
const unassignedIds = ref<Set<string>>(new Set())
const assignments = ref<AssignmentMap>({})
const hoveredSeatId = ref<string | null>(null)
const draggingGuestId = ref<string | null>(null)
const dragSourceSeatKey = ref<string | null>(null)
const guestListRef = ref<HTMLElement | null>(null)

const addDialogOpen = ref(false)
const addForm = reactive({ name: '', cardText: '' })

const stageRef = ref<any>(null)
const transformerRef = ref<any>(null)

const stageSize = computed(() => {
  const cols = Math.max(props.maxCol, 1)
  const rows = Math.max(props.maxRow, 1)
  const seatW = 110
  const seatH = 70
  const gapX = 24
  const gapY = 24
  const paddingX = 40
  const paddingY = 40
  return {
    width: paddingX * 2 + cols * seatW + (cols - 1) * gapX,
    height: paddingY * 2 + rows * seatH + (rows - 1) * gapY,
  }
})

const guestById = computed(() => {
  const m = new Map<string, Guest>()
  for (const g of guestList.value) m.set(g.id, g)
  return m
})

const assignedGuests = computed(() => {
  const seen = new Set<string>()
  const list: Guest[] = []
  for (const gid of Object.values(assignments.value)) {
    if (!gid || seen.has(gid)) continue
    const g = guestById.value.get(gid)
    if (g) {
      seen.add(gid)
      list.push(g)
    }
  }
  return list
})

const assignedGuestBySeatKey = computed(() => {
  const m = new Map<string, Guest>()
  for (const [k, gid] of Object.entries(assignments.value)) {
    const g = guestById.value.get(gid)
    if (g) m.set(k, g)
  }
  return m
})

const selectedSeat = computed(() => seats.value.find((s) => s.id === selectedSeatId.value) ?? null)
const selectedSeatGuest = computed(() => {
  if (!selectedSeat.value) return null
  return assignedGuestBySeatKey.value.get(seatKey(selectedSeat.value.row, selectedSeat.value.col)) ?? null
})

function rebuildSeats() {
  seats.value = generateSeatGrid({ rows: props.maxRow, cols: props.maxCol })
  selectedSeatId.value = null
}

function rebuildGuests() {
  guestList.value = props.guests.map((g) => ({ ...g }))
  unassignedIds.value = new Set(guestList.value.map((g) => g.id))
  assignments.value = {}
}

watch(
  () => [props.maxRow, props.maxCol, props.guests],
  () => {
    rebuildSeats()
    rebuildGuests()
  },
  { immediate: true },
)

async function updateTransformer() {
  await nextTick()
  const tr = transformerRef.value?.getNode?.()
  const stage = stageRef.value?.getNode?.()
  if (!tr || !stage) return

  if (!selectedSeatId.value) {
    tr.nodes([])
    tr.getLayer()?.batchDraw()
    return
  }

  const node = stage.findOne(`#${selectedSeatId.value}`)
  if (node) {
    tr.nodes([node])
    tr.getLayer()?.batchDraw()
  }
}

watch(selectedSeatId, () => {
  void updateTransformer()
})

function onSelectSeat(seatId: string) {
  selectedSeatId.value = seatId
}

function onSeatHover(seatId: string) {
  hoveredSeatId.value = seatId
}

function onSeatLeave() {
  hoveredSeatId.value = null
}

function onDragStartFromSeat(row: number, col: number, e: any) {
  const k = seatKey(row, col)
  const guestId = assignments.value[k]
  if (!guestId) return
  draggingGuestId.value = guestId
  dragSourceSeatKey.value = k
  
  // 创建拖拽效果
  if (e?.evt) {
    const ghost = document.createElement('div')
    const guest = guestById.value.get(guestId)
    ghost.textContent = guest?.name || '拖拽中'
    ghost.style.cssText = 'position:fixed;left:-1000px;top:0;padding:8px 12px;background:#3b82f6;color:white;border-radius:4px;pointer-events:none;z-index:9999;'
    document.body.appendChild(ghost)
    
    const moveHandler = (ev: MouseEvent) => {
      ghost.style.left = ev.clientX + 10 + 'px'
      ghost.style.top = ev.clientY + 10 + 'px'
    }
    
    const upHandler = (ev: MouseEvent) => {
      document.removeEventListener('mousemove', moveHandler)
      document.removeEventListener('mouseup', upHandler)
      ghost.remove()
      
      // 检查是否拖到了右侧列表区域
      const guestListEl = guestListRef.value
      if (guestListEl) {
        const rect = guestListEl.getBoundingClientRect()
        if (ev.clientX >= rect.left && ev.clientX <= rect.right && 
            ev.clientY >= rect.top && ev.clientY <= rect.bottom) {
          unassignGuest(guestId)
          ElMessage.success('已取消分配')
          draggingGuestId.value = null
          dragSourceSeatKey.value = null
          return
        }
      }
      
      // 检查是否拖到了另一个座位
      const stageEl = (stageRef.value?.getNode?.() as any)?.container?.() as HTMLElement | undefined
      if (stageEl) {
        const stageRect = stageEl.getBoundingClientRect()
        const x = ev.clientX - stageRect.left
        const y = ev.clientY - stageRect.top
        const targetSeat = findSeatByPoint(x, y)
        if (targetSeat) {
          const targetKey = seatKey(targetSeat.row, targetSeat.col)
          // 如果拖到不同座位，则移动人员
          if (targetKey !== dragSourceSeatKey.value) {
            // 如果目标座位已有人员，先将其放回未分配列表
            const existingGuestId = assignments.value[targetKey]
            if (existingGuestId) {
              unassignedIds.value.add(existingGuestId)
            }
            // 将人员从原座位移除
            if (dragSourceSeatKey.value) {
              delete assignments.value[dragSourceSeatKey.value]
            }
            // 分配到新座位
            assignments.value[targetKey] = guestId
            ElMessage.success(`已移动到 ${targetSeat.row}排${targetSeat.col}座`)
          }
        }
      }
      
      draggingGuestId.value = null
      dragSourceSeatKey.value = null
    }
    
    document.addEventListener('mousemove', moveHandler)
    document.addEventListener('mouseup', upHandler)
  }
}

function onDragStartGuest(guestId: string) {
  draggingGuestId.value = guestId
}

function findSeatByPoint(x: number, y: number): Seat | null {
  for (const s of seats.value) {
    if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) return s
  }
  return null
}

function assignGuestToSeat(guestId: string, row: number, col: number) {
  // 先检查这个人是否已经在其他座位上，如果在，先从那个座位移除
  for (const [k, gid] of Object.entries(assignments.value)) {
    if (gid === guestId) {
      delete assignments.value[k]
      break
    }
  }
  
  const k = seatKey(row, col)
  const existing = assignments.value[k]
  if (existing && existing !== guestId) {
    unassignedIds.value.add(existing)
  }
  assignments.value[k] = guestId
  unassignedIds.value.delete(guestId)
}

function unassignGuest(guestId: string) {
  for (const [k, gid] of Object.entries(assignments.value)) {
    if (gid === guestId) {
      delete assignments.value[k]
      unassignedIds.value.add(guestId)
      return
    }
  }
}

function unassignSelectedSeat() {
  const s = selectedSeat.value
  if (!s) return
  const k = seatKey(s.row, s.col)
  const gid = assignments.value[k]
  if (gid) {
    delete assignments.value[k]
    unassignedIds.value.add(gid)
  }
}

function onDropToCanvas(e: DragEvent) {
  e.preventDefault()
  const guestId = draggingGuestId.value
  if (!guestId) return
  const stageEl = (stageRef.value?.getNode?.() as any)?.container?.() as HTMLElement | undefined
  if (!stageEl) return
  const rect = stageEl.getBoundingClientRect()
  const x = e.clientX - rect.left
  const y = e.clientY - rect.top
  const seat = findSeatByPoint(x, y)
  if (!seat) {
    ElMessage.warning('请拖到具体座位上')
    return
  }
  assignGuestToSeat(guestId, seat.row, seat.col)
}

function onDropToGuestList(e: DragEvent) {
  e.preventDefault()
  const guestId = draggingGuestId.value
  if (!guestId) return
  unassignGuest(guestId)
}

function autoAssignBySeatInfo() {
  const seatSet = new Set(seats.value.map((s) => seatKey(s.row, s.col)))
  let assigned = 0
  for (const g of guestList.value) {
    if (!unassignedIds.value.has(g.id)) continue
    if (g.seatRow > 0 && g.seatCol > 0) {
      const k = seatKey(g.seatRow, g.seatCol)
      if (seatSet.has(k)) {
        assignGuestToSeat(g.id, g.seatRow, g.seatCol)
        assigned++
      }
    }
  }
  ElMessage.success(`已自动落座 ${assigned} 人`)
}

function openAddDialog() {
  addForm.name = ''
  addForm.cardText = ''
  addDialogOpen.value = true
}

function confirmAdd() {
  const name = addForm.name.trim()
  const cardText = addForm.cardText.trim()
  if (!name) {
    ElMessage.warning('请输入参会人姓名')
    return
  }
  const g: Guest = {
    id: createId('guest'),
    name,
    cardText: cardText || name,
    seatRow: 0,
    seatCol: 0,
    raw: {},
  }
  guestList.value.unshift(g)
  unassignedIds.value.add(g.id)
  addDialogOpen.value = false
}

function deleteGuest(guestId: string) {
  // 先取消分配（如果已分配）
  for (const [k, gid] of Object.entries(assignments.value)) {
    if (gid === guestId) {
      delete assignments.value[k]
      break
    }
  }
  // 从未分配集合中移除
  unassignedIds.value.delete(guestId)
  // 从列表中移除
  const idx = guestList.value.findIndex((g) => g.id === guestId)
  if (idx > -1) {
    guestList.value.splice(idx, 1)
  }
  ElMessage.success('已删除参会人')
}

function exportExcel() {
  exportSeatMap({
    guests: guestList.value,
    assignments: assignments.value,
    seats: seats.value,
    fileName: 'seatmap.xlsx',
  })
}

function exportExcelGrid() {
  exportSeatGrid({
    assignments: assignments.value,
    guests: guestList.value,
    maxRow: props.maxRow,
    maxCol: props.maxCol,
    fileName: '座位图.xlsx',
  })
}

function exportPng() {
  const stage = stageRef.value?.getNode?.()
  if (!stage) return
  const dataUrl = stage.toDataURL({ pixelRatio: 2 })

  const a = document.createElement('a')
  a.href = dataUrl
  a.download = 'seatmap.png'
  a.click()
}
</script>

<template>
  <el-card shadow="never" style="height: 100%">
    <template #header>
      <div style="display: flex; align-items: center; justify-content: space-between">
        <div>2. 座位编辑</div>
        <div style="display: flex; gap: 8px">
          <el-button @click="autoAssignBySeatInfo">按座席信息自动落座</el-button>
          <el-button @click="unassignSelectedSeat" :disabled="!selectedSeat">清空选中座位</el-button>
          <el-button @click="exportPng">导出 PNG</el-button>
          <el-button @click="exportExcelGrid">导出 Excel 座位图</el-button>
          <el-button type="primary" @click="exportExcel">导出 Excel 数据</el-button>
        </div>
      </div>
    </template>

    <div style="display: grid; grid-template-columns: 1fr 380px; gap: 12px; align-items: start">
      <div
        style="position: relative; border: 1px solid var(--tech-border); border-radius: 12px; overflow: auto; background: linear-gradient(145deg, #0f172a, #1e293b); max-height: 70vh; box-shadow: inset 0 0 20px rgba(6, 182, 212, 0.1)"
        @dragover.prevent
        @drop="onDropToCanvas"
      >
        <v-stage ref="stageRef" :config="{ width: stageSize.width, height: stageSize.height }">
          <v-layer>
            <v-transformer
              v-if="false"
              ref="transformerRef"
              :config="{ rotateEnabled: true, enabledAnchors: [], ignoreStroke: true }"
            />

            <v-group
              v-for="s in seats"
              :key="s.id"
              :id="s.id"
              :config="{ x: s.x, y: s.y, rotation: s.rotation, draggable: false }"
              @click="onSelectSeat(s.id)"
              @tap="onSelectSeat(s.id)"
              @mouseenter="onSeatHover(s.id)"
              @mouseleave="onSeatLeave"
            >
              <v-rect
                :config="{
                  width: s.w,
                  height: s.h,
                  cornerRadius: 10,
                  fill: selectedSeatId === s.id ? 'rgba(6, 182, 212, 0.2)' : hoveredSeatId === s.id ? 'rgba(59, 130, 246, 0.15)' : 'rgba(30, 41, 59, 0.8)',
                  stroke: selectedSeatId === s.id ? '#06b6d4' : hoveredSeatId === s.id ? '#3b82f6' : '#475569',
                  strokeWidth: selectedSeatId === s.id ? 3 : hoveredSeatId === s.id ? 2 : 1,
                  shadowEnabled: selectedSeatId === s.id || hoveredSeatId === s.id,
                  shadowColor: selectedSeatId === s.id ? 'rgba(6, 182, 212, 0.6)' : 'rgba(59, 130, 246, 0.4)',
                  shadowBlur: selectedSeatId === s.id ? 20 : 12,
                  shadowOffset: { x: 0, y: 0 },
                }"
              />
              <v-text
                v-if="assignedGuestBySeatKey.get(`${s.row}-${s.col}`)"
                :config="{
                  text: assignedGuestBySeatKey.get(`${s.row}-${s.col}`)?.cardText ?? '',
                  width: s.w,
                  height: s.h,
                  align: 'center',
                  verticalAlign: 'middle',
                  fontSize: 14,
                  fontStyle: 'bold',
                  fill: '#06b6d4',
                  padding: 8,
                }"
                @mousedown="(e: any) => onDragStartFromSeat(s.row, s.col, e)"
              />
              <v-text
                :config="{
                  text: `${s.row}排${s.col}座`,
                  x: 6,
                  y: s.h - 18,
                  fontSize: 10,
                  fill: '#64748b',
                }"
              />
            </v-group>
          </v-layer>
        </v-stage>
      </div>

      <div style="display: grid; gap: 12px">
        <el-card shadow="never">
          <template #header>
            <div style="display: flex; justify-content: space-between; align-items: center">
              <div>参会人列表（拖到座位）</div>
              <el-button size="small" type="primary" @click="openAddDialog">新增</el-button>
            </div>
          </template>

          <div style="display: grid; gap: 8px">
            <div style="font-size: 12px; color: #94a3b8">
              未分配：{{ unassignedIds.size }} 人（拖动姓名到座位，座位上显示席卡）
            </div>

            <div
              ref="guestListRef"
              style="border: 1px dashed rgba(6, 182, 212, 0.5); border-radius: 8px; padding: 8px; background: rgba(6, 182, 212, 0.05); font-size: 12px; color: #94a3b8"
              @dragover.prevent
              @drop="onDropToGuestList"
            >
              把已分配的人拖到这里：取消分配（回到未分配列表）
            </div>

            <div style="max-height: 280px; overflow: auto; display: grid; gap: 6px">
              <div
                v-for="g in guestList.filter((x) => unassignedIds.has(x.id))"
                :key="g.id"
                draggable="true"
                @dragstart="() => onDragStartGuest(g.id)"
                style="border: 1px solid #334155; border-radius: 8px; padding: 8px; background: linear-gradient(135deg, #1e293b, #0f172a); cursor: grab; display: flex; justify-content: space-between; align-items: center"
              >
                <div>
                  <div style="font-weight: 600; font-size: 13px; color: #f1f5f9">{{ g.name }}</div>
                  <div style="font-size: 12px; color: #06b6d4">{{ g.cardText }}</div>
                </div>
                <el-button size="small" type="danger" text @click.stop="deleteGuest(g.id)" style="--el-button-text-color: #ef4444; --el-button-hover-text-color: #dc2626; padding: 4px; min-height: auto;">删除</el-button>
              </div>
            </div>

            <el-collapse v-if="assignedGuests.length > 0" style="--el-collapse-header-bg-color: transparent; --el-collapse-content-bg-color: transparent; --el-collapse-header-text-color: #f1f5f9;">
              <el-collapse-item :title="`已分配：${assignedGuests.length} 人（可拖回取消分配）`" name="assigned">
                <div style="max-height: 220px; overflow: auto; display: grid; gap: 6px">
                  <div
                    v-for="g in assignedGuests"
                    :key="g.id"
                    draggable="true"
                    @dragstart="() => onDragStartGuest(g.id)"
                    style="border: 1px solid #334155; border-radius: 8px; padding: 8px; background: linear-gradient(135deg, #1e293b, #0f172a); cursor: grab; display: flex; justify-content: space-between; align-items: center"
                  >
                    <div>
                      <div style="font-weight: 600; font-size: 13px; color: #f1f5f9">{{ g.name }}</div>
                      <div style="font-size: 12px; color: #06b6d4">{{ g.cardText }}</div>
                    </div>
                    <el-button size="small" type="danger" text @click.stop="deleteGuest(g.id)" style="--el-button-text-color: #ef4444; --el-button-hover-text-color: #dc2626; padding: 4px; min-height: auto;">删除</el-button>
                  </div>
                </div>
              </el-collapse-item>
            </el-collapse>
          </div>
        </el-card>

        <el-card shadow="never">
          <template #header><span style="color: #f1f5f9;">选中座位</span></template>
          <div v-if="selectedSeat" style="display: grid; gap: 8px; font-size: 13px; color: #e2e8f0;">
            <div>座位：{{ selectedSeat.row }}排{{ selectedSeat.col }}座</div>
            <el-divider style="border-color: #334155; margin: 8px 0;" />
            <div style="font-weight: 600; color: #06b6d4;">席卡</div>
            <div style="color: #f1f5f9;">
              {{ selectedSeatGuest?.cardText || '（空）' }}
            </div>
          </div>
          <div v-else style="color: #64748b;">点击任意座位进行选择</div>
        </el-card>

        <el-alert type="info" :closable="false" show-icon title="提示：座位固定不动；拖动右侧人员到座位即可分配；按住座位上的席卡文字拖动到右侧列表可取消分配" />
      </div>
    </div>

    <el-dialog
      v-model="addDialogOpen"
      width="420px"
      style="--el-dialog-bg-color: #1e293b; --el-dialog-box-shadow: 0 0 30px rgba(6, 182, 212, 0.3);"
      :body-style="{ background: '#1e293b', color: '#e2e8f0' }"
    >
      <template #header>
        <span style="color: #22d3ee; font-weight: 600; font-size: 16px;">新增参会人</span>
      </template>
      <div style="display: grid; gap: 12px">
        <el-input v-model="addForm.name" placeholder="参会人姓名" style="--el-input-bg-color: #0f172a; --el-input-text-color: #f1f5f9;" />
        <el-input v-model="addForm.cardText" placeholder="席卡（可选，默认等于姓名）" style="--el-input-bg-color: #0f172a; --el-input-text-color: #f1f5f9;" />
      </div>
      <template #footer>
        <el-button @click="addDialogOpen = false" style="--el-button-bg-color: #334155; --el-button-border-color: #475569; --el-button-text-color: #e2e8f0;">取消</el-button>
        <el-button type="primary" @click="confirmAdd">确定</el-button>
      </template>
    </el-dialog>
  </el-card>
</template>
