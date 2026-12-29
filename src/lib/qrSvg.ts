/**
 * Pure TypeScript, zero-dependency, 100% offline QR Code encoder (ISO/IEC 18004)
 * Supports Byte mode, Error Correction Level L, Versions 1–10 (up to 271 UTF-8 bytes).
 * Used to render Google Authenticator otpauth:// URIs locally without ever leaking
 * secrets to external third-party QR image APIs.
 */

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)

;(() => {
  let x = 1
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255]!
  }
})()

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1)
    for (let j = 0; j < poly.length; j += 1) {
      next[j]! ^= poly[j]!
      next[j + 1]! ^= gfMul(poly[j]!, GF_EXP[i]!)
    }
    poly = next
  }
  return poly
}

function rsEncode(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount)
  const res = new Uint8Array(ecCount)
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i]! ^ res[0]!
    for (let j = 0; j < ecCount - 1; j += 1) {
      res[j] = res[j + 1]! ^ gfMul(gen[j + 1]!, factor)
    }
    res[ecCount - 1] = gfMul(gen[ecCount]!, factor)
  }
  return res
}

interface VersionSpec {
  version: number
  totalDataBytes: number
  ecBytesPerBlock: number
  blocks: number[] // data bytes per block
  alignment: number[]
}

// ISO/IEC 18004 Table 7 & Table 9 for Error Correction Level L (Versions 1..10)
const VERSION_SPECS_L: VersionSpec[] = [
  { version: 1, totalDataBytes: 19, ecBytesPerBlock: 7, blocks: [19], alignment: [] },
  { version: 2, totalDataBytes: 34, ecBytesPerBlock: 10, blocks: [34], alignment: [6, 18] },
  { version: 3, totalDataBytes: 55, ecBytesPerBlock: 15, blocks: [55], alignment: [6, 22] },
  { version: 4, totalDataBytes: 80, ecBytesPerBlock: 20, blocks: [80], alignment: [6, 26] },
  { version: 5, totalDataBytes: 108, ecBytesPerBlock: 26, blocks: [108], alignment: [6, 30] },
  { version: 6, totalDataBytes: 136, ecBytesPerBlock: 18, blocks: [68, 68], alignment: [6, 34] },
  { version: 7, totalDataBytes: 156, ecBytesPerBlock: 20, blocks: [78, 78], alignment: [6, 22, 38] },
  { version: 8, totalDataBytes: 194, ecBytesPerBlock: 24, blocks: [97, 97], alignment: [6, 24, 42] },
  { version: 9, totalDataBytes: 232, ecBytesPerBlock: 30, blocks: [116, 116], alignment: [6, 26, 46] },
  { version: 10, totalDataBytes: 274, ecBytesPerBlock: 18, blocks: [68, 68, 69, 69], alignment: [6, 28, 50] },
]

// Format info bits for EC Level L (01) and masks 0..7, pre-masked with 0x5412 (BCH(15,5))
const FORMAT_INFO_L: number[] = [
  0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976,
]

// Version info bits for Versions 7..10 (Golay(18,6))
const VERSION_INFO: Record<number, number> = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
}

function chooseVersion(byteLen: number): VersionSpec {
  for (const spec of VERSION_SPECS_L) {
    const headerBytes = spec.version <= 9 ? 2 : 3 // 4-bit mode + 8/16-bit len
    if (byteLen + headerBytes <= spec.totalDataBytes) return spec
  }
  throw new Error('داده‌ی QR Code بیش از حد طولانی است')
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = []
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1)
    }
  }

  // Mode indicator: Byte = 0100
  pushBits(0b0100, 4)
  // Character count indicator
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16)
  // Data bytes
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i]!, 8)
  }
  // Terminator (up to 4 zero bits)
  const capacityBits = spec.totalDataBytes * 8
  const terminatorLen = Math.min(4, capacityBits - bits.length)
  for (let i = 0; i < terminatorLen; i += 1) bits.push(0)
  // Align to byte boundary
  while (bits.length % 8 !== 0) bits.push(0)

  const codewords: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0
    for (let j = 0; j < 8; j += 1) {
      b = (b << 1) | bits[i + j]!
    }
    codewords.push(b)
  }

  // Pad bytes alternating 0xEC, 0x11
  const padBytes = [0xec, 0x11]
  let p = 0
  while (codewords.length < spec.totalDataBytes) {
    codewords.push(padBytes[p % 2]!)
    p += 1
  }

  return new Uint8Array(codewords)
}

function buildFinalCodewords(data: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []
  let offset = 0
  for (const size of spec.blocks) {
    const block = data.slice(offset, offset + size)
    offset += size
    dataBlocks.push(block)
    ecBlocks.push(rsEncode(block, spec.ecBytesPerBlock))
  }

  const out: number[] = []
  const maxDataLen = Math.max(...spec.blocks)
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) out.push(block[i]!)
    }
  }
  for (let i = 0; i < spec.ecBytesPerBlock; i += 1) {
    for (const ec of ecBlocks) {
      if (i < ec.length) out.push(ec[i]!)
    }
  }
  return new Uint8Array(out)
}

function placeFinder(grid: number[][], reserved: boolean[][], row: number, col: number) {
  const size = grid.length
  for (let r = -1; r <= 7; r += 1) {
    for (let c = -1; c <= 7; c += 1) {
      const rr = row + r
      const cc = col + c
      if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue
      const inOuter = r === 0 || r === 6 || c === 0 || c === 6
      const inInner = r >= 2 && r <= 4 && c >= 2 && c <= 4
      const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6
      grid[rr]![cc] = inBox && (inOuter || inInner) ? 1 : 0
      reserved[rr]![cc] = true
    }
  }
}

function placeAlignment(grid: number[][], reserved: boolean[][], row: number, col: number) {
  for (let r = -2; r <= 2; r += 1) {
    for (let c = -2; c <= 2; c += 1) {
      const rr = row + r
      const cc = col + c
      const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1
      grid[rr]![cc] = dark ? 1 : 0
      reserved[rr]![cc] = true
    }
  }
}

function reserveFormatAndVersion(grid: number[][], reserved: boolean[][], version: number) {
  const size = grid.length
  // Format info around top-left, top-right, bottom-left
  for (let i = 0; i <= 8; i += 1) {
    if (i < size) {
      reserved[8]![i] = true
      reserved[i]![8] = true
    }
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8]![size - 1 - i] = true
    if (i < 7) reserved[size - 1 - i]![8] = true
  }
  // Dark module
  grid[4 * version + 9]![8] = 1
  reserved[4 * version + 9]![8] = true

  if (version >= 7) {
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        reserved[i]![size - 11 + j] = true
        reserved[size - 11 + j]![i] = true
      }
    }
  }
}

function applyFormatAndVersion(grid: number[][], version: number, mask: number) {
  const size = grid.length
  const fmt = FORMAT_INFO_L[mask]!

  // Horizontal top-left: (8,0)..(8,5),(8,7),(8,8) = bits 14..7
  // Vertical top-left:   (7,8),(5,8)..(0,8)       = bits 6..0
  const tlH = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
  ]
  const tlV = [
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ]
  for (let i = 0; i < 8; i += 1) {
    const [r, c] = tlH[i]!
    grid[r!]![c!] = (fmt >>> (14 - i)) & 1
  }
  for (let i = 0; i < 7; i += 1) {
    const [r, c] = tlV[i]!
    grid[r!]![c!] = (fmt >>> (6 - i)) & 1
  }
  // Bottom-left vertical: (size-1,8)..(size-7,8) = bits 14..8
  for (let i = 0; i < 7; i += 1) {
    grid[size - 1 - i]![8] = (fmt >>> (14 - i)) & 1
  }
  // Dark module
  grid[size - 8]![8] = 1
  // Top-right horizontal: (8,size-8)..(8,size-1) = bits 7..0
  for (let i = 0; i < 8; i += 1) {
    grid[8]![size - 8 + i] = (fmt >>> (7 - i)) & 1
  }

  const vInfo = VERSION_INFO[version]
  if (vInfo !== undefined) {
    for (let i = 0; i < 18; i += 1) {
      const bit = (vInfo >>> i) & 1
      const a = Math.floor(i / 3)
      const b = i % 3
      grid[a]![size - 11 + b] = bit
      grid[size - 11 + b]![a] = bit
    }
  }
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0
    case 1: return r % 2 === 0
    case 2: return c % 3 === 0
    case 3: return (r + c) % 3 === 0
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    default: return false
  }
}

function penaltyScore(grid: number[][]): number {
  const size = grid.length
  let score = 0

  // Rule 1: runs of 5+
  for (let r = 0; r < size; r += 1) {
    let runLen = 1
    for (let c = 1; c < size; c += 1) {
      if (grid[r]![c] === grid[r]![c - 1]) {
        runLen += 1
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5)
        runLen = 1
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5)
  }
  for (let c = 0; c < size; c += 1) {
    let runLen = 1
    for (let r = 1; r < size; r += 1) {
      if (grid[r]![c] === grid[r - 1]![c]) {
        runLen += 1
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5)
        runLen = 1
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5)
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = grid[r]![c]!
      if (v === grid[r]![c + 1] && v === grid[r + 1]![c] && v === grid[r + 1]![c + 1]) {
        score += 3
      }
    }
  }

  return score
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text)
  const spec = chooseVersion(bytes.length)
  const size = 17 + spec.version * 4
  const dataCodewords = encodeDataCodewords(bytes, spec)
  const finalCodewords = buildFinalCodewords(dataCodewords, spec)

  const baseGrid: number[][] = Array.from({ length: size }, () => Array<number>(size).fill(0))
  const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false))

  // Finder patterns
  placeFinder(baseGrid, reserved, 0, 0)
  placeFinder(baseGrid, reserved, 0, size - 7)
  placeFinder(baseGrid, reserved, size - 7, 0)

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    const bit = i % 2 === 0 ? 1 : 0
    if (!reserved[6]![i]) {
      baseGrid[6]![i] = bit
      reserved[6]![i] = true
    }
    if (!reserved[i]![6]) {
      baseGrid[i]![6] = bit
      reserved[i]![6] = true
    }
  }

  // Alignment patterns
  const align = spec.alignment
  for (let i = 0; i < align.length; i += 1) {
    for (let j = 0; j < align.length; j += 1) {
      const r = align[i]!
      const c = align[j]!
      if (reserved[r]![c]) continue
      placeAlignment(baseGrid, reserved, r, c)
    }
  }

  reserveFormatAndVersion(baseGrid, reserved, spec.version)

  // Place data bits in zig-zag order
  let bitIdx = 0
  const totalBits = finalCodewords.length * 8
  let upward = true
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5
    for (let i = 0; i < size; i += 1) {
      const r = upward ? size - 1 - i : i
      for (let dc = 0; dc < 2; dc += 1) {
        const c = col - dc
        if (reserved[r]![c]) continue
        let bit = 0
        if (bitIdx < totalBits) {
          bit = (finalCodewords[bitIdx >>> 3]! >>> (7 - (bitIdx & 7))) & 1
          bitIdx += 1
        }
        baseGrid[r]![c] = bit
      }
    }
    upward = !upward
  }

  // Choose lowest penalty mask
  let bestGrid = baseGrid
  let bestScore = Number.POSITIVE_INFINITY
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseGrid.map((row) => [...row])
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!reserved[r]![c] && maskBit(mask, r, c)) {
          candidate[r]![c] ^= 1
        }
      }
    }
    applyFormatAndVersion(candidate, spec.version, mask)
    const s = penaltyScore(candidate)
    if (s < bestScore) {
      bestScore = s
      bestGrid = candidate
    }
  }

  return bestGrid.map((row) => row.map((v) => v === 1))
}

export function generateQrSvgDataUrl(text: string, margin = 3): string {
  const matrix = generateQrMatrix(text)
  const size = matrix.length
  const total = size + margin * 2
  const paths: string[] = []
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (matrix[r]![c]) {
        paths.push(`M${c + margin},${r + margin}h1v1h-1z`)
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${paths.join('')}" fill="#0f172a"/></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
