import { Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import AnimePage from './pages/AnimePage'
import NotFoundPage from './pages/NotFoundPage'
import ProfilePage from './pages/ProfilePage'
import SearchImportPage from './pages/SearchImportPage'
import SeriesPage from './pages/SeriesPage'
import StatsPage from './pages/StatsPage'
import TvShowsPage from './pages/TvShowsPage'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Navigate to="/profile" replace />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="search" element={<SearchImportPage />} />
        <Route path="anime" element={<AnimePage />} />
        <Route path="tv" element={<TvShowsPage />} />
        <Route path="stats" element={<StatsPage />} />
        <Route path="series/:showId" element={<SeriesPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
