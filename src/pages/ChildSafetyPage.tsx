import React, { useEffect } from "react";
import { ArrowLeft, Shield } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import SEO from "../components/SEO";

export default function ChildSafetyPage() {
  const navigate = useNavigate();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans pb-16 text-slate-900">
      <SEO
        title="শিশু সুরক্ষা নীতি - আমাদের পুঠিয়া"
        description="আমাদের পুঠিয়া (ourputhia.com ও Android অ্যাপ)-এর শিশু সুরক্ষা নীতি ও CSAE/CSAM প্রতিরোধ মানদণ্ড।"
        path="/child-safety"
      />

      {/* Sticky Header */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-100 shadow-2xs">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center gap-3">
          <button
            type="button"
            onClick={handleBack}
            aria-label="ফিরে যান"
            className="w-10 h-10 -ml-2 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-800 active:scale-95 transition cursor-pointer border-none"
          >
            <ArrowLeft size={20} className="stroke-[2.5]" />
          </button>
          <h1 className="text-lg sm:text-xl font-black text-slate-950 tracking-tight">
            শিশু সুরক্ষা নীতি
          </h1>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-5 space-y-7">
        {/* Highlight Zero-Tolerance Card */}
        <section className="bg-rose-50/90 border border-rose-100 rounded-2xl p-4 sm:p-5 flex gap-3.5 items-start">
          <div className="w-9 h-9 rounded-xl bg-white/80 border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
            <Shield size={20} className="text-rose-800" />
          </div>
          <p className="text-[14px] sm:text-[15px] font-medium text-rose-950 leading-relaxed">
            শিশুদের যৌন নির্যাতন ও শোষণ (CSAE) এবং শিশু যৌন নির্যাতনের যেকোনো ছবি, ভিডিও বা লেখা (CSAM) আমাদের পুঠিয়া ওয়েবসাইট ও Android অ্যাপে{" "}
            <strong className="font-black">সম্পূর্ণ নিষিদ্ধ — কোনো ছাড় নেই।</strong>{" "}
            সর্বশেষ হালনাগাদ: ১২ ডিসেম্বর ২০২৬।
          </p>
        </section>

        {/* Section 1 */}
        <section className="space-y-3.5">
          <h2 className="text-lg sm:text-xl font-black text-slate-950">
            ১. যা নিষিদ্ধ
          </h2>
          <ul className="space-y-2.5 pl-5 list-disc text-[15px] text-slate-700 leading-relaxed marker:text-slate-900">
            <li>
              শিশুকে (১৮ বছরের কম বয়সী) যৌনভাবে উপস্থাপন করে এমন যেকোনো ছবি, ভিডিও, লেখা বা লিংক পোস্ট, পাঠানো বা শেয়ার করা।
            </li>
            <li>
              যৌন উদ্দেশ্যে শিশুর সাথে যোগাযোগ, বন্ধুত্ব পাতানো বা প্রলোভন দেখানো (গ্রুমিং)।
            </li>
            <li>
              শিশুর ছবি বা তথ্য দিয়ে ভয় দেখানো, টাকা বা ছবি আদায় (সেক্সটরশন), শিশু পাচার বা শোষণে সহায়তা।
            </li>
            <li>
              উপরের কোনো কাজের প্রচার, উৎসাহ বা তা কোথায় পাওয়া যায় জানানো।
            </li>
          </ul>
          <p className="text-[15px] text-slate-700 leading-relaxed pt-1">
            এই প্ল্যাটফর্ম প্রাপ্তবয়স্কদের জন্য তৈরি এলাকাভিত্তিক তথ্য ও কমিউনিটি সেবা।
          </p>
        </section>

        {/* Section 2 */}
        <section className="space-y-3.5">
          <h2 className="text-lg sm:text-xl font-black text-slate-950">
            ২. কীভাবে জানাবেন
          </h2>
          <ul className="space-y-2.5 pl-5 list-disc text-[15px] text-slate-700 leading-relaxed marker:text-slate-900">
            <li>
              <strong className="font-bold text-slate-900">অ্যাপ ও ওয়েবসাইটের ভেতরে:</strong>{" "}
              আড্ডার প্রতিটি পোস্ট, কমেন্ট, স্টোরি ও মেসেজে “রিপোর্ট” অপশন আছে; যেকোনো সদস্যকে “ব্লক”ও করা যায়।
            </li>
            <li>
              <strong className="font-bold text-slate-900">সরাসরি:</strong>{" "}
              ইমেইল{" "}
              <a
                href="mailto:mdzosimuddin31@gmail.com"
                className="font-bold text-emerald-700 hover:underline"
              >
                mdzosimuddin31@gmail.com
              </a>{" "}
              অথবা{" "}
              <Link
                to="/contact"
                className="font-bold text-emerald-700 hover:underline"
              >
                মতামত দিন
              </Link>{" "}
              পেজে লিখুন।
            </li>
            <li>
              <strong className="font-bold text-slate-900">শিশু তাৎক্ষণিক বিপদে থাকলে:</strong>{" "}
              আগে জাতীয় জরুরি সেবা{" "}
              <a href="tel:999" className="font-black text-slate-950 hover:underline">
                ৯৯৯
              </a>
              , শিশু সহায়তা হেল্পলাইন{" "}
              <a href="tel:1098" className="font-black text-slate-950 hover:underline">
                ১০৯৮
              </a>{" "}
              বা নারী ও শিশু নির্যাতন প্রতিরোধ হেল্পলাইন{" "}
              <a href="tel:109" className="font-black text-slate-950 hover:underline">
                ১০৯
              </a>
              -এ ফোন করুন।
            </li>
          </ul>
        </section>

        {/* Section 3 */}
        <section className="space-y-3.5">
          <h2 className="text-lg sm:text-xl font-black text-slate-950">
            ৩. আমরা যা করি
          </h2>
          <ul className="space-y-2.5 pl-5 list-disc text-[15px] text-slate-700 leading-relaxed marker:text-slate-900">
            <li>
              এমন রিপোর্ট সবার আগে দেখা হয়; বিষয়বস্তু দ্রুত সরিয়ে ফেলা হয় এবং জড়িত অ্যাকাউন্ট স্থায়ীভাবে বন্ধ করা হয়।
            </li>
            <li>
              একাধিক রিপোর্ট পেলে পোস্ট নিজে থেকেই লুকিয়ে যায়; অশালীন শব্দ ফিল্টার করা হয় এবং বারবার চেষ্টা করলে সদস্য নিজে থেকেই নিষিদ্ধ (mute) হন।
            </li>
            <li>
              শিশু যৌন নির্যাতনের বিষয়বস্তু বা চেষ্টার প্রমাণ সংরক্ষণ করে বাংলাদেশ পুলিশসহ সংশ্লিষ্ট আইন প্রয়োগকারী সংস্থাকে জানানো হয়, এবং প্রযোজ্য ক্ষেত্রে আন্তর্জাতিক সংস্থাকেও (যেমন NCMEC)।
            </li>
            <li>
              আমরা বাংলাদেশের শিশু আইন ২০১৩, পর্নোগ্রাফি নিয়ন্ত্রণ আইন ২০১২ সহ প্রযোজ্য সকল শিশু সুরক্ষা আইন মেনে চলি এবং কর্তৃপক্ষের তদন্তে সহযোগিতা করি।
            </li>
          </ul>
        </section>

        {/* Section 4 */}
        <section className="space-y-3">
          <h2 className="text-lg sm:text-xl font-black text-slate-950">
            ৪. শিশু সুরক্ষা বিষয়ে যোগাযোগ
          </h2>
          <p className="text-[15px] text-slate-700 leading-relaxed">
            এ বিষয়ে দায়িত্বপ্রাপ্ত:{" "}
            <strong className="font-bold text-slate-950">মো. জসিম উদ্দিন</strong> —{" "}
            <a
              href="mailto:mdzosimuddin31@gmail.com"
              className="font-bold text-emerald-700 hover:underline"
            >
              mdzosimuddin31@gmail.com
            </a>
            । আরও দেখুন:{" "}
            <Link
              to="/terms"
              className="font-bold text-emerald-700 hover:underline"
            >
              ব্যবহারের শর্তাবলী
            </Link>{" "}
            ও{" "}
            <Link
              to="/privacy"
              className="font-bold text-emerald-700 hover:underline"
            >
              গোপনীয়তা নীতি
            </Link>
            ।
          </p>
        </section>

        {/* English Summary Card */}
        <section className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-2xs space-y-3">
          <h2 className="text-[15px] font-black text-slate-950">
            Child Safety Standards (English summary)
          </h2>
          <p className="text-[13.5px] text-slate-600 leading-relaxed">
            Amader Puthia (ourputhia.com and the “আমাদের পুঠিয়া” / “Amader Puthia” Android app) has zero tolerance for child sexual abuse and exploitation (CSAE) and child sexual abuse material (CSAM). Sexualising minors, grooming, sextortion, trafficking and sharing or linking to CSAM are prohibited.
          </p>
          <p className="text-[13.5px] text-slate-600 leading-relaxed">
            Users can report any post, comment, story or message in the app and block other users, or contact us at{" "}
            <a
              href="mailto:mdzosimuddin31@gmail.com"
              className="font-bold text-emerald-700 hover:underline"
            >
              mdzosimuddin31@gmail.com
            </a>
            . Reported CSAE content is reviewed first, removed promptly, and the accounts involved are permanently banned. We preserve evidence and report to Bangladesh law enforcement and, where applicable, to NCMEC or other relevant authorities, and we comply with the child safety laws of Bangladesh. Child safety point of contact: Md. Zosim Uddin (মো. জসিম উদ্দিন).
          </p>
        </section>
      </main>
    </div>
  );
}
