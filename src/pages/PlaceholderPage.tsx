import { AppPageHeader } from '../components/AppPageHeader'

export function PlaceholderPage({
  title,
  subtitle,
  icon,
  message,
  onBack,
}: {
  title: string
  subtitle?: string
  icon: string
  message: string
  onBack?: () => void
}) {
  return (
    <div className="app-scroll">
      <AppPageHeader title={title} subtitle={subtitle} onBack={onBack} />
      <div className="empty-state lg">
        <div className="empty-ico">{icon}</div>
        <h2>به‌زودی</h2>
        <p>{message}</p>
      </div>
    </div>
  )
}
