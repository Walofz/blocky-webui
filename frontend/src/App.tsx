import React, { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import AuthGate from './components/AuthGate'
import Layout from './components/Layout'
import { ThemeProvider } from './theme/ThemeContext'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const AdsProfiles = lazy(() => import('./pages/AdsProfiles'))
const Groups = lazy(() => import('./pages/Groups'))
const CustomDNS = lazy(() => import('./pages/CustomDNS'))
const ListFiles = lazy(() => import('./pages/ListFiles'))
const Logs = lazy(() => import('./pages/Logs'))
const UpstreamSettings = lazy(() => import('./pages/UpstreamSettings'))
const ListUpdates = lazy(() => import('./pages/ListUpdates'))
const Reports = lazy(() => import('./pages/Reports'))

function RouteFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <p className="text-sm text-slate-500">Loading page...</p>
    </div>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthGate>
        <BrowserRouter>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<Dashboard />} />
                <Route path="ads-profiles" element={<AdsProfiles />} />
                <Route path="groups" element={<Groups />} />
                <Route path="dns" element={<CustomDNS />} />
                <Route path="list-files" element={<ListFiles />} />
                <Route path="logs" element={<Logs />} />
                <Route path="upstreams" element={<UpstreamSettings />} />
                <Route path="list-updates" element={<ListUpdates />} />
                <Route path="reports" element={<Reports />} />
              </Route>
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthGate>
    </ThemeProvider>
  )
}
