import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AllToolsCalculators } from '../../components/AllToolsCalculators';
import Header from '../../components/home/Header';
import Footer from '../../components/home/Footer';
import BottomNavigation from '../../components/home/BottomNavigation';
import SEO from '../../components/SEO';

const ToolsPage: React.FC = () => {
  const navigate = useNavigate();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      <SEO
        title="ডিজিটাল টুলস ও ক্যালকুলেটর"
        description="দৈনন্দিন হিসাব-নিকাশ, বয়স ক্যালকুলেটর, জমি পরিমাপ, যাকাত ও প্রয়োজনীয় ডিজিটাল টুলস।"
        keywords="ডিজিটাল টুলস, ক্যালকুলেটর, জমি পরিমাপ, যাকাত ক্যালকুলেটর, পুঠিয়া"
        path="/tools"
      />
      <Header />
      
      <main className="flex-1">
        <AllToolsCalculators onGoBack={() => navigate(-1)} />
      </main>

      <Footer />
      <BottomNavigation activeTab="services" onTabChange={() => {}} />
    </div>
  );
};

export default ToolsPage;

