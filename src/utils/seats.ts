import type { Seat } from '../types'
import { createId } from './id'

export type GenerateSeatGridOptions = {
  rows: number
  cols: number
  seatW?: number
  seatH?: number
  gapX?: number
  gapY?: number
  paddingX?: number
  paddingY?: number
}

export function seatKey(row: number, col: number): string {
  return `${row}-${col}`
}

export function parseSeatInfo(seatInfo: unknown): { row: number; col: number } | null {
  if (typeof seatInfo !== 'string') return null
  const m = seatInfo.match(/(\d+)\s*排\s*(\d+)\s*座/)
  if (!m) return null
  const row = Number(m[1])
  const col = Number(m[2])
  if (!Number.isFinite(row) || !Number.isFinite(col) || row <= 0 || col <= 0) return null
  return { row, col }
}

export function formatSeatInfo(row: number, col: number): string {
  return `${row}排${col}座`
}

export function generateSeatGrid(opts: GenerateSeatGridOptions): Seat[] {
  const seatW = opts.seatW ?? 110
  const seatH = opts.seatH ?? 70
  const gapX = opts.gapX ?? 24
  const gapY = opts.gapY ?? 24
  const paddingX = opts.paddingX ?? 40
  const paddingY = opts.paddingY ?? 40

  const seats: Seat[] = []
  for (let row = 1; row <= opts.rows; row++) {
    for (let col = 1; col <= opts.cols; col++) {
      seats.push({
        id: createId('seat'),
        row,
        col,
        x: paddingX + (col - 1) * (seatW + gapX),
        y: paddingY + (row - 1) * (seatH + gapY),
        w: seatW,
        h: seatH,
        rotation: 0,
      })
    }
  }
  return seats
}
