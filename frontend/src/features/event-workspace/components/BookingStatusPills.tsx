import { CheckCircle2, Clock } from 'lucide-react'
import type { Booking } from '../../../types/booking'

export function BookingStatusPills({ booking }: { booking: Pick<Booking, 'status_contract' | 'status_voorschot' | 'status_vragenlijst'> }) {
  const items = [
    { label: 'Contract', ready: !!booking.status_contract },
    { label: 'Voorschot', ready: !!booking.status_voorschot },
    { label: 'Vragenlijst', ready: !!booking.status_vragenlijst },
  ]
  return (
    <ul aria-label="Boekingsstatus" className="grid grid-cols-3 gap-2 list-none">
      {items.map(item => (
        <li key={item.label} className={`min-w-0 flex flex-col items-center justify-center rounded-full px-1.5 py-3 sm:px-4 sm:py-3.5 text-center border ${item.ready
          ? 'bg-green-100 border-green-300 text-green-900'
          : 'bg-red-100 border-red-300 text-red-900'
        }`}>
          <div className="flex flex-wrap justify-center items-center gap-1 sm:gap-1.5 text-xs sm:text-sm font-bold">
            {item.ready ? <CheckCircle2 size={16} aria-hidden="true" className="text-green-700 shrink-0" /> : <Clock size={16} aria-hidden="true" className="text-red-700 shrink-0" />}
            {item.label}
          </div>
          <span className={`mt-0.5 text-[11px] sm:text-xs font-medium ${item.ready ? 'text-green-800' : 'text-red-800'}`}>{item.ready ? 'In orde' : 'Nog open'}</span>
        </li>
      ))}
    </ul>
  )
}
