import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { configureCustomerApp } from './lib/customerApp'
import { Dashboard } from './pages/Dashboard'
import { BookingDetail } from './pages/BookingDetail'
import { GigSheet } from './pages/GigSheet'
import { PricingOverview } from './pages/PricingOverview'
import { CustomerForm } from './pages/CustomerForm'
import { Agenda } from './pages/Agenda'
import { BlankForm } from './pages/BlankForm'
import { Venues } from './pages/Venues'
import { Templates } from './pages/Templates'
import { PartyTips } from './pages/PartyTips'
import { EventPortal } from './pages/EventPortal'

function AppRoutes() {
  const { pathname } = useLocation()
  useEffect(() => { configureCustomerApp() }, [pathname])
  return (
    <Routes>
      <Route path="/event/:slug" element={<EventPortal />} />
      <Route path="/vragenlijst/:slug" element={<CustomerForm />} />
      <Route path="/formulier/:id" element={<CustomerForm />} />
      <Route path="/" element={<Dashboard />} />
      <Route path="/agenda" element={<Agenda />} />
      <Route path="/boeking/:id" element={<BookingDetail />} />
      <Route path="/gigsheet/:id" element={<GigSheet />} />
      <Route path="/prijs/:id" element={<PricingOverview />} />
      <Route path="/leeg-formulier" element={<BlankForm />} />
      <Route path="/zalen" element={<Venues />} />
      <Route path="/templates" element={<Templates />} />
      <Route path="/feesttips" element={<PartyTips />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}

export default App
