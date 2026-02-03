export type Guest = {
  id: string
  no?: string | number
  name: string
  phone?: string
  isVip?: boolean
  confirmed?: boolean
  cardText: string
  seatRow: number
  seatCol: number
  sourceRowIndex?: number
  raw: Record<string, unknown>
}

export type Seat = {
  id: string
  row: number
  col: number
  x: number
  y: number
  w: number
  h: number
  rotation: number
}

export type SeatKey = string

export type AssignmentMap = Record<SeatKey, string>

export type ImportResult = {
  guests: Guest[]
  originalRows: Record<string, unknown>[]
  maxRow: number
  maxCol: number
  warnings: string[]
}
