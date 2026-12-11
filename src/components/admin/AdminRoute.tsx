import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import SEO from '../SEO';

export const AdminRoute: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const { user, userProfile, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <SEO title="অ্যাডমিন প্যানেল" path={location.pathname} noIndex={true} scope="template" />
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600"></div>
      </div>
    );
  }

  // Allow both 'super_admin' and 'admin' roles (and developer email fallback)
  const isAuthorized = user && (
    userProfile?.role === 'super_admin' || 
    userProfile?.role === 'admin' || 
    user.email === 'mdzosimuddin31@gmail.com'
  );

  if (isAuthorized) {
    return (
      <>
        <SEO title="অ্যাডমিন প্যানেল" path={location.pathname} noIndex={true} scope="template" />
        {children ? children : <Outlet />}
      </>
    );
  }

  return <Navigate to="/super-admin/login" replace />;
};

export default AdminRoute;

