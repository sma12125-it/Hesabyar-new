const ALLOWED_RECEIPT_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
export const MAX_RECEIPT_RAW_BYTES = 10 * 1024 * 1024 // 10 MB
export const MAX_RECEIPT_DATA_URL_BYTES = 1_600_000 // ~1.6 MB base64 data URL
const MAX_DIMENSION = 1200

const SAFE_DATA_IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/

export function isSafeReceiptImageUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false
  if (value.length > MAX_RECEIPT_DATA_URL_BYTES) return false
  return SAFE_DATA_IMAGE_RE.test(value)
}

export function validateReceiptFile(file: { type: string; size: number }): string | null {
  const mime = (file.type || '').toLowerCase()
  if (!ALLOWED_RECEIPT_MIME_TYPES.has(mime)) {
    return 'فرمت تصویر مجاز نیست. لطفاً فایل JPG، PNG یا WebP انتخاب کنید.'
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return 'فایل انتخاب‌شده خالی یا نامعتبر است.'
  }
  if (file.size > MAX_RECEIPT_RAW_BYTES) {
    return 'حجم تصویر نباید بیشتر از ۱۰ مگابایت باشد.'
  }
  return null
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('خواندن تصویر فیش ناموفق بود.'))
    img.src = src
  })
}

/**
 * Validates, resizes, and compresses a receipt image on the client into a safe JPEG data URL.
 */
export async function processReceiptImageFile(file: File): Promise<string> {
  const validationError = validateReceiptFile(file)
  if (validationError) throw new Error(validationError)

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await loadImage(objectUrl)
    const naturalW = img.naturalWidth || img.width
    const naturalH = img.naturalHeight || img.height
    if (naturalW <= 0 || naturalH <= 0) {
      throw new Error('ابعاد تصویر نامعتبر است.')
    }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(naturalW, naturalH))
    const width = Math.max(1, Math.round(naturalW * scale))
    const height = Math.max(1, Math.round(naturalH * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('پردازش تصویر در این مرورگر پشتیبانی نمی‌شود.')

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)

    let dataUrl = canvas.toDataURL('image/jpeg', 0.78)
    if (dataUrl.length > MAX_RECEIPT_DATA_URL_BYTES) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.58)
    }
    if (dataUrl.length > MAX_RECEIPT_DATA_URL_BYTES) {
      const smallerScale = 0.65
      const smallCanvas = document.createElement('canvas')
      smallCanvas.width = Math.max(1, Math.round(width * smallerScale))
      smallCanvas.height = Math.max(1, Math.round(height * smallerScale))
      const sctx = smallCanvas.getContext('2d')
      if (!sctx) throw new Error('فشرده‌سازی تصویر ناموفق بود.')
      sctx.fillStyle = '#ffffff'
      sctx.fillRect(0, 0, smallCanvas.width, smallCanvas.height)
      sctx.drawImage(img, 0, 0, smallCanvas.width, smallCanvas.height)
      dataUrl = smallCanvas.toDataURL('image/jpeg', 0.55)
    }

    if (!isSafeReceiptImageUrl(dataUrl)) {
      throw new Error('حجم فیش پس از فشرده‌سازی همچنان زیاد است. لطفاً تصویر کوچک‌تری انتخاب کنید.')
    }

    return dataUrl
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
