import React from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { isSuperAdminUser } from "../../utils/superAdminAccess";
import SEO from "../SEO";

export const SuperAdminRoute: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const { user, userProfile, loading, profileLoading } = useAuth();
  const location = useLocation();

  const hasImmediateAccess = isSuperAdminUser(user, userProfile);

  if (loading || (user && !hasImmediateAccess && profileLoading)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <SEO title="সুপার অ্যাডমিন প্যানেল" path={location.pathname} noIndex={true} scope="template" />
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600"></div>
      </div>
    );
  }

  if (hasImmediateAccess) {
    return (
      <>
        <SEO title="সুপার অ্যাডমিন প্যানেল" path={location.pathname} noIndex={true} scope="template" />
        {children ? children : <Outlet />}
      </>
    );
  }

  return <Navigate to="/super-admin/login" state={{ from: location.pathname + location.search }} replace />;
};

export default SuperAdminRoute;

