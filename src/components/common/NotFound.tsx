import React from "react";
import { Home, ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import SEO from "../SEO";

const NotFound = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <SEO
        title="পৃষ্ঠাটি পাওয়া যায়নি (৪০৪)"
        description="দুঃখিত, আপনি যে পৃষ্ঠাটি খুঁজছেন তা সরিয়ে ফেলা হয়েছে অথবা বর্তমানে অনুপলব্ধ।"
        noIndex={true}
      />
      <div className="max-w-md w-full text-center">
        <div className="mb-8">
          <div className="relative inline-block">
            <span className="text-[120px] font-black text-emerald-100 leading-none">404</span>
            <div className="absolute inset-0 flex items-center justify-center">
              <p className="text-xl font-bold text-slate-800">পৃষ্ঠাটি খুঁজে পাওয়া যায়নি</p>
            </div>
          </div>
        </div>

        <p className="text-slate-500 mb-8">
          দুঃখিত, আপনি যে পৃষ্ঠাটি খুঁজছেন তা সরিয়ে ফেলা হয়েছে অথবা বর্তমানে অনুপলব্ধ। 
        </p>

        <div className="flex flex-col gap-4">
          <button
            onClick={() => navigate("/")}
            className="flex items-center justify-center gap-2 bg-emerald-600 text-white py-4 rounded-2xl font-bold shadow-lg shadow-emerald-200 hover:bg-emerald-700 transition-all active:scale-95"
          >
            <Home size={20} />
            হোম পেজে ফিরে যান
          </button>
          
          <button
            onClick={() => navigate(-1)}
            className="flex items-center justify-center gap-2 bg-white text-slate-600 py-4 rounded-2xl font-bold border border-slate-200 hover:bg-slate-50 transition-all active:scale-95"
          >
            <ArrowLeft size={20} />
            আগের পৃষ্ঠায় যান
          </button>
        </div>
      </div>
    </div>
  );
};

export default NotFound;
