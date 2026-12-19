import { Booking } from '../../types/booking'
import { WorkspaceTab } from './types'
import { ContractInfoTab } from './tabs/ContractInfoTab'
import { FilesTab } from './tabs/FilesTab'
import { CommunicationTab } from './tabs/CommunicationTab'

export function EventWorkspace({ booking, activeTab }: {
  booking: Booking
  activeTab: WorkspaceTab
}) {
  if (activeTab === 'contract') return <ContractInfoTab booking={booking} />
  if (activeTab === 'bestanden') return <FilesTab booking={booking} />
  if (activeTab === 'communicatie') return <CommunicationTab booking={booking} />
  return null
}
