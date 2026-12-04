import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AdminPortal } from './routes/admin/AdminPortal';
import { HomePage } from './routes/public/HomePage';
import { ApplicationPage } from './routes/public/ApplicationPage';
import { PlansPage } from './routes/public/PlansPage';
import { ServicesPage } from './routes/public/ServicesPage';
import { PublicOrderStatusPage } from './routes/public/PublicOrderStatusPage';
import { PartnerPortal } from './routes/partner/PartnerPortal';
import './styles.css';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/apply" element={<ApplicationPage />} />
        <Route path="/plans" element={<PlansPage />} />
        <Route path="/services" element={<ServicesPage />} />
        <Route path="/status" element={<PublicOrderStatusPage />} />
        <Route path="/apply/verify-email" element={<ApplicationPage verify />} />
        <Route path="/partner" element={<Navigate to="/partner/login" replace />} />
        <Route path="/partner/*" element={<PartnerPortal />} />
        <Route path="/admin" element={<Navigate to="/admin/login" replace />} />
        <Route path="/admin/*" element={<AdminPortal />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
