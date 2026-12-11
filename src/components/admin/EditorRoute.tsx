import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import SEO from '../SEO';

interface EditorRouteProps {
  children?: React.ReactNode;
}

export const EditorRoute: React.FC<EditorRouteProps> = ({ children }) => {
  const { user, userProfile, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50">
        <SEO title="এডিটর প্যানেল" path={location.pathname} noIndex={true} scope="template" />
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  const isEditor = user && (
    userProfile?.role === 'editor' || 
    userProfile?.role === 'admin' || 
    userProfile?.role === 'super_admin' || 
    user.email === 'mdzosimuddin47@gmail.com'
  );

  if (!isEditor) {
    return <Navigate to="/login" replace />;
  }

  return (
    <>
      <SEO title="এডিটর প্যানেল" path={location.pathname} noIndex={true} scope="template" />
      {children ? children : <Outlet />}
    </>
  );
};

export default EditorRoute;

