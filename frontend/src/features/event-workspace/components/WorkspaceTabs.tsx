import { FileText, FolderOpen, MessageSquare, LayoutDashboard } from 'lucide-react'
import { WorkspaceTab } from '../types'

const tabs = [
  { key: 'overzicht', label: 'Overzicht', mobile: 'Overzicht', Icon: LayoutDashboard },
  { key: 'contract', label: 'Contract Info', mobile: 'Contract', Icon: FileText },
  { key: 'bestanden', label: 'Bestanden', mobile: 'Bestanden', Icon: FolderOpen },
  { key: 'communicatie', label: 'Communicatie', mobile: 'Berichten', Icon: MessageSquare },
] as const

export function WorkspaceTabs({ active, onChange }: { active: WorkspaceTab; onChange: (tab: WorkspaceTab) => void }) {
  return (
    <nav aria-label="Boekingsdossier" className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-xl border-t border-gray-200 pb-[env(safe-area-inset-bottom)] lg:static lg:border lg:rounded-2xl lg:p-2">
      <div className="grid grid-cols-4 lg:grid-cols-1 lg:gap-1">
        {tabs.map(({ key, label, mobile, Icon }) => (
          <button key={key} onClick={() => onChange(key)} aria-current={active === key ? 'page' : undefined}
            className={`min-w-0 flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-3 px-0.5 lg:px-3 py-3 lg:py-3 lg:rounded-xl transition-colors font-semibold ${active === key ? 'text-[#064C3D] lg:bg-blue-50' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900'}`}>
            <Icon size={20} className="shrink-0" />
            <span className="text-[10px] sm:text-xs lg:hidden">{mobile}</span>
            <span className="hidden lg:inline text-sm">{label}</span>
          </button>
        ))}
      </div>
    </nav>
  )
}
