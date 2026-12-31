import { WindowPopup } from './WindowPopup'
import { ThemeGallery } from './ThemeGallery'
import { AppIcon } from './AppIcon'

export function ThemeModal({ onClose }: { onClose: () => void }) {
  return (
    <WindowPopup
      title="انتخاب تم ظاهری"
      subtitle="۴ تم یکدست و برگزیده: تیره، مینیمال کاغذی، روشن شیشه‌ای و زمرد سلطنتی"
      icon="palette"
      iconNode={
        <span className="hy-header-svg-badge" aria-hidden="true">
          <AppIcon name="palette" size={18} />
        </span>
      }
      isOpen={true}
      onClose={onClose}
      defaultWidth={520}
      defaultHeight={480}
    >
      <div style={{ padding: '4px 2px 14px' }}>
        <ThemeGallery />
      </div>
    </WindowPopup>
  )
}
