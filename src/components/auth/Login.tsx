import React from "react";
import { useNavigate } from "react-router-dom";
import { AuthModal } from "../AuthModal";
import SEO from "../SEO";

const Login: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[#f2fcf9] flex items-center justify-center p-4">
      <SEO
        title="লগইন"
        description="আমাদের পুঠিয়া অ্যাকাউন্টে লগইন করুন।"
        path="/login"
        noIndex={true}
      />
      <AuthModal isOpen={true} onClose={() => navigate("/")} />
    </div>
  );
};

export default Login;
