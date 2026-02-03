import * as XLSX from 'xlsx'
import type { AssignmentMap, Guest, ImportResult, Seat } from '../types'
import { createId } from './id'
import { parseSeatInfo, seatKey } from './seats'

export type ImportExcelOptions = {
  nameHeader?: string
  phoneHeader?: string
  vipHeader?: string
  confirmedHeader?: string
  cardHeader?: string
  seatInfoHeader?: string
  noHeader?: string
}

function getCell(obj: Record<string, unknown>, key: string | undefined): unknown {
  if (!key) return undefined
  return obj[key]
}

function normalizeHeader(s: string): string {
  return s.replace(/\s+/g, '').trim().toLowerCase()
}

function resolveHeader(actualHeaders: string[], candidates: string[]): string | undefined {
  const normalized = new Map<string, string>()
  for (const h of actualHeaders) normalized.set(normalizeHeader(h), h)

  for (const c of candidates) {
    const hit = normalized.get(normalizeHeader(c))
    if (hit) return hit
  }
  return undefined
}

function formatBoolLike(v: boolean | undefined): string {
  if (v === true) return '是'
  if (v === false) return '否'
  return ''
}

function parseBoolLike(v: unknown): boolean | undefined {
  if (v === null || v === undefined) return undefined
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') {
    if (v === 1) return true
    if (v === 0) return false
    return undefined
  }
  if (typeof v !== 'string') return undefined
  const s = v.trim().toLowerCase()
  if (!s) return undefined
  if (['是', 'true', 'yes', 'y', '1', 'vip'].includes(s)) return true
  if (['否', 'false', 'no', 'n', '0'].includes(s)) return false
  return undefined
}

export async function importGuestsFromExcel(file: File, opts: ImportExcelOptions = {}): Promise<ImportResult> {
  const nameHeaderWanted = opts.nameHeader ?? '参会人姓名'
  const phoneHeaderWanted = opts.phoneHeader ?? '报名手机号'
  const vipHeaderWanted = opts.vipHeader ?? '是否vip'
  const confirmedHeaderWanted = opts.confirmedHeader ?? '是否确认参加'
  const cardHeaderWanted = opts.cardHeader ?? '席卡'
  const seatInfoHeaderWanted = opts.seatInfoHeader ?? '座位信息'
  const noHeaderWanted = opts.noHeader ?? '序号'

  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array' })
  const sheetName = wb.SheetNames[0]
  if (!sheetName) throw new Error('Excel 中未找到工作表')
  const ws = wb.Sheets[sheetName]
  if (!ws) throw new Error(`Excel 工作表不存在：${sheetName}`)

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' })
  const warnings: string[] = []

  const actualHeaders = rows[0] ? Object.keys(rows[0]) : []
  const nameHeader = resolveHeader(actualHeaders, [nameHeaderWanted, '参会人姓名', '姓名'])
  const cardHeader = resolveHeader(actualHeaders, [cardHeaderWanted, '席卡', '席卡内容'])
  const seatInfoHeader = resolveHeader(actualHeaders, [seatInfoHeaderWanted, '座席信息', '座位信息', '座位'])
  const phoneHeader = resolveHeader(actualHeaders, [phoneHeaderWanted, '报名手机号', '手机号', '手机'])
  const vipHeader = resolveHeader(actualHeaders, [vipHeaderWanted, '是否VIP', '是否vip', 'VIP', 'vip'])
  const confirmedHeader = resolveHeader(actualHeaders, [confirmedHeaderWanted, '是否确认参加', '是否确认', '确认参加', '确认'])
  const noHeader = resolveHeader(actualHeaders, [noHeaderWanted, '序号', '编号'])

  if (!seatInfoHeader) throw new Error('缺少列：座位信息/座席信息')
  if (!cardHeader) throw new Error('缺少列：席卡')
  if (!nameHeader) warnings.push('未找到列：参会人姓名（将使用席卡兜底）')

  let maxRow = 0
  let maxCol = 0
  const guests: Guest[] = []

  rows.forEach((r, idx) => {
    const name = String(getCell(r, nameHeader) ?? '').trim()
    const cardText = String(getCell(r, cardHeader) ?? '').trim()
    const phone = String(getCell(r, phoneHeader) ?? '').trim()
    const isVip = parseBoolLike(getCell(r, vipHeader))
    const confirmed = parseBoolLike(getCell(r, confirmedHeader))
    const seatInfo = getCell(r, seatInfoHeader)
    const pos = parseSeatInfo(seatInfo)

    if (!pos) {
      warnings.push(`第${idx + 2}行 座位信息解析失败：${String(seatInfo ?? '')}`)
      return
    }

    if (!name && !cardText) {
      warnings.push(`第${idx + 2}行 姓名/席卡为空，已跳过`)
      return
    }

    maxRow = Math.max(maxRow, pos.row)
    maxCol = Math.max(maxCol, pos.col)

    guests.push({
      id: createId('guest'),
      no: String(getCell(r, noHeader) ?? ''),
      name: name || cardText,
      phone: phone || undefined,
      isVip,
      confirmed,
      cardText: cardText || name,
      seatRow: pos.row,
      seatCol: pos.col,
      sourceRowIndex: idx,
      raw: r,
    })
  })

  const seen = new Set<string>()
  const dedupGuests: Guest[] = []
  for (const g of guests) {
    const k = seatKey(g.seatRow, g.seatCol)
    if (seen.has(k)) {
      warnings.push(`座位重复：${g.seatRow}排${g.seatCol}列，将保留第一次出现的记录`)
      continue
    }
    seen.add(k)
    dedupGuests.push(g)
  }

  return {
    guests: dedupGuests,
    originalRows: rows,
    maxRow,
    maxCol,
    warnings,
  }
}

export function exportExcelWithGeometry(params: {
  originalRows: Record<string, unknown>[]
  seats: Seat[]
  fileName?: string
  seatInfoHeader?: string
}): void {
  const seatInfoHeader = params.seatInfoHeader ?? '座位信息'

  const seatByKey = new Map<string, Seat>()
  for (const s of params.seats) seatByKey.set(seatKey(s.row, s.col), s)

  const rows = params.originalRows.map((r) => {
    const out: Record<string, unknown> = { ...r }
    const pos = parseSeatInfo(out[seatInfoHeader])
    if (!pos) {
      out.seat_x = ''
      out.seat_y = ''
      out.seat_rotation = ''
      return out
    }

    const seat = seatByKey.get(seatKey(pos.row, pos.col))
    if (!seat) {
      out.seat_x = ''
      out.seat_y = ''
      out.seat_rotation = ''
      return out
    }

    out.seat_x = Math.round(seat.x * 100) / 100
    out.seat_y = Math.round(seat.y * 100) / 100
    out.seat_rotation = Math.round(seat.rotation * 100) / 100
    return out
  })

  const ws = XLSX.utils.json_to_sheet(rows)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'seatmap')
  XLSX.writeFile(wb, params.fileName ?? 'seatmap.xlsx')
}

export function exportSeatMap(params: {
  guests: Guest[]
  assignments: AssignmentMap
  seats: Seat[]
  fileName?: string
}): void {
  const seatByKey = new Map<string, Seat>()
  for (const s of params.seats) seatByKey.set(seatKey(s.row, s.col), s)

  const seatKeyByGuestId = new Map<string, string>()
  for (const [k, guestId] of Object.entries(params.assignments)) {
    if (guestId) seatKeyByGuestId.set(guestId, k)
  }

  const rows = params.guests.map((g, idx) => {
    const sk = seatKeyByGuestId.get(g.id)
    const seat = sk ? seatByKey.get(sk) : undefined
    const out: Record<string, unknown> = {
      序号: g.no ?? String(idx + 1),
      参会人姓名: g.name ?? '',
      报名手机号: g.phone ?? '',
      是否VIP: formatBoolLike(g.isVip),
      是否确认参加: formatBoolLike(g.confirmed),
      座席信息: sk ? `${seat?.row ?? ''}排${seat?.col ?? ''}座` : '',
      席卡: g.cardText ?? '',
      seat_x: seat ? Math.round(seat.x * 100) / 100 : '',
      seat_y: seat ? Math.round(seat.y * 100) / 100 : '',
      seat_rotation: seat ? Math.round(seat.rotation * 100) / 100 : '',
    }
    return out
  })

  const ws = XLSX.utils.json_to_sheet(rows)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'seatmap')
  XLSX.writeFile(wb, params.fileName ?? 'seatmap.xlsx')
}

/**
 * 导出Excel座位图（网格形式）
 * 行列对应座位，单元格显示席卡
 */
export function exportSeatGrid(params: {
  assignments: AssignmentMap
  guests: Guest[]
  maxRow: number
  maxCol: number
  fileName?: string
}): void {
  // 构建嘉宾ID -> 嘉宾对象 的映射
  const guestById = new Map<string, Guest>()
  for (const g of params.guests) {
    guestById.set(g.id, g)
  }

  // 构建网格数据
  const grid: string[][] = []

  // 第一行是列标题（第1座、第2座...）
  const headerRow: string[] = ['']
  for (let col = 1; col <= params.maxCol; col++) {
    headerRow.push(`第${col}座`)
  }
  grid.push(headerRow)

  // 每行代表一排
  for (let row = 1; row <= params.maxRow; row++) {
    const rowData: string[] = [`第${row}排`]
    for (let col = 1; col <= params.maxCol; col++) {
      const k = seatKey(row, col)
      const guestId = params.assignments[k]
      const guest = guestId ? guestById.get(guestId) : undefined
      rowData.push(guest?.cardText || '')
    }
    grid.push(rowData)
  }

  // 创建工作表
  const ws = XLSX.utils.aoa_to_sheet(grid)

  // 设置列宽（让席卡显示更友好）
  const colWidths: { wch: number }[] = [{ wch: 10 }] // 第一列（第x排）宽度
  for (let col = 1; col <= params.maxCol; col++) {
    colWidths.push({ wch: 16 }) // 每座宽度
  }
  ws['!cols'] = colWidths

  // 设置行高
  const rowHeights: { hpt: number }[] = []
  for (let i = 0; i <= params.maxRow; i++) {
    rowHeights.push({ hpt: 30 }) // 每行高度
  }
  ws['!rows'] = rowHeights

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '座位图')
  XLSX.writeFile(wb, params.fileName ?? '座位图.xlsx')
}
