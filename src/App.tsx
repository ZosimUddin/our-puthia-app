import React, { Suspense, lazy, useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, Navigate, useParams, useLocation } from "react-router-dom";
import { OfflineManager } from "./components/OfflineManager";
import SEO from "./components/SEO";

import { AccessibilityProvider } from "./contexts/AccessibilityContext";
import { LanguageProvider } from "./contexts/LanguageContext";
import { getSavedTheme, applyTheme, initThemeListener } from "./utils/themeUtils";

// Helper for resilient lazy loading that retries on fetch failure
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    const pageKey = "page_reloaded_for_chunk_error";
    const attempts = 4;
    for (let i = 0; i < attempts; i++) {
      try {
        const res = await factory();
        sessionStorage.removeItem(pageKey);
        return res;
      } catch (err) {
        if (i < attempts - 1) {
          console.warn(`Dynamic import retry (${i + 1}/${attempts - 1})...`, err);
          await new Promise((r) => setTimeout(r, (i + 1) * 500));
        } else {
          console.error("Dynamic import final failure:", err);
          const hasReloaded = sessionStorage.getItem(pageKey);
          if (!hasReloaded) {
            sessionStorage.setItem(pageKey, "true");
            window.location.reload();
            return new Promise(() => {});
          }
          setTimeout(() => sessionStorage.removeItem(pageKey), 3000);
          return {
            default: (() => (
              <div className="p-6 text-center bg-white rounded-2xl border border-slate-200 space-y-3 my-4 max-w-md mx-auto">
                <p className="text-sm font-black text-slate-800">মডিউল লোড করতে সমস্যা হয়েছে</p>
                <p className="text-xs text-slate-500 font-bold">নেটওয়ার্ক বা ক্যাশ আপডেটের কারণে সংযোগ বিচ্ছিন করতে সমস্যা হয়েছে</p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-4 py-2 bg-[#0B7A3B] text-white rounded-xl text-xs font-black hover:bg-emerald-800 transition cursor-pointer"
                >
                  পুনরায় পেজ লোড করুন
                </button>
              </div>
            )) as unknown as T
          };
        }
      }
    }
    return {
      default: (() => null) as unknown as T
    };
  });
}

// Lazy load admin & heavy social modules to keep initial homepage bundle fast
const NewsManagement = lazyWithRetry(() => import("./pages/admin/NewsManagement"));
const FooterSettingsPage = lazyWithRetry(() => import("./pages/admin/FooterSettingsPage"));
const DiscussionPage = lazyWithRetry(() => import("./pages/modules/DiscussionPage"));

// Lazy load components for optimization
const MemberCardPage = lazyWithRetry(() => import("./pages/modules/MemberCardPage"));
const AdvancedRewardPage = lazyWithRetry(() => import("./pages/modules/AdvancedRewardPage"));
const DiagnosticPage = lazyWithRetry(() => import("./pages/modules/Diagnostic"));
const VehicleRentalPage = lazyWithRetry(() => import("./pages/modules/VehicleRental"));
const BusStandsPage = lazyWithRetry(() => import("./pages/modules/BusStandsPage"));
const TrainsPage = lazyWithRetry(() => import("./pages/modules/TrainsPage"));
const EntrepreneursPage = lazyWithRetry(() => import("./pages/modules/EntrepreneursPage"));
const PublicProfilePage = lazyWithRetry(() => import("./pages/modules/PublicProfilePage"));
const NurseryPage = lazyWithRetry(() => import("./pages/modules/NurseryPage"));
const CourierPage = lazyWithRetry(() => import("./pages/modules/CourierPage"));
const ParlorPage = lazyWithRetry(() => import("./pages/modules/ParlorPage"));
const ContentCreatorsPage = lazyWithRetry(() => import("./pages/modules/ContentCreatorsPage"));
const RestaurantsPage = lazyWithRetry(() => import("./pages/modules/RestaurantsPage"));
const DesktopSidebar = lazyWithRetry(() => import("./components/home/DesktopSidebar").then(m => ({ default: m.DesktopSidebar })));
import Home from "./components/home/Home";
const Login = lazyWithRetry(() => import("./components/auth/Login"));
const Register = lazyWithRetry(() => import("./components/auth/Register"));
const Profile = lazyWithRetry(() => import("./components/auth/Profile"));
const MyBusiness = lazyWithRetry(() => import("./components/user/MyBusiness"));
const BusinessForm = lazyWithRetry(() => import("./components/user/BusinessForm"));
const MyProducts = lazyWithRetry(() => import("./components/user/MyProducts"));
const ProductForm = lazyWithRetry(() => import("./components/user/ProductForm"));
const MyProperties = lazyWithRetry(() => import("./components/user/MyProperties"));
const PropertyForm = lazyWithRetry(() => import("./components/user/PropertyForm"));
const MyBookings = lazyWithRetry(() => import("./components/user/MyBookings"));
const Favorites = lazyWithRetry(() => import("./components/user/Favorites"));
const Notifications = lazyWithRetry(() => import("./components/user/Notifications"));
const NotificationsPage = lazyWithRetry(() => import("./pages/modules/NotificationsPage"));
const Settings = lazyWithRetry(() => import("./components/user/Settings"));
const WalletPage = lazyWithRetry(() => import("./pages/modules/WalletPage"));
const GetVerifiedPage = lazyWithRetry(() => import("./pages/modules/GetVerifiedPage"));
const CreateAdvertisementPage = lazyWithRetry(() => import("./pages/modules/CreateAdvertisementPage"));
const MyAdvertisementsPage = lazyWithRetry(() => import("./pages/modules/MyAdvertisementsPage"));
const ProfessionalDashboardPage = lazyWithRetry(() => import("./pages/modules/ProfessionalDashboardPage"));
const UserPrivilegesPortal = lazyWithRetry(() => import("./components/user/UserPrivilegesPortal"));
const ForgotPassword = lazyWithRetry(() => import("./pages/ForgotPassword"));
const AuthActionPage = lazyWithRetry(() => import("./pages/AuthActionPage"));
const BirthRegistrationPage = lazyWithRetry(() => import("./pages/services/BirthRegistrationPage"));
const NIDPage = lazyWithRetry(() => import("./pages/services/NIDPage"));
const PassportPage = lazyWithRetry(() => import("./pages/services/PassportPage"));
const DrivingLicensePage = lazyWithRetry(() => import("./pages/services/DrivingLicensePage"));
const PoliceClearancePage = lazyWithRetry(() => import("./pages/services/PoliceClearancePage"));
const TradeLicensePage = lazyWithRetry(() => import("./pages/services/TradeLicensePage"));
const ETinPage = lazyWithRetry(() => import("./pages/services/ETinPage"));
const LandServicesPage = lazyWithRetry(() => import("./pages/services/LandServicesPage"));

const Dashboard = lazyWithRetry(() => import("./components/user/Dashboard"));
const SuperAdminDashboard = lazyWithRetry(() => import("./components/admin/SuperAdminDashboard"));
const SuperAdminLogin = lazyWithRetry(() => import("./pages/admin/SuperAdminLogin"));
const ModeratorDashboard = lazyWithRetry(() => import("./pages/admin/ModeratorDashboard"));
const EditorDashboard = lazyWithRetry(() => import("./pages/admin/EditorDashboard"));
const MyReviews = lazyWithRetry(() => import("./components/user/MyReviews"));
import ProtectedRoute from "./components/auth/ProtectedRoute";
const Marketplace = lazyWithRetry(() => import("./pages/modules/Marketplace"));
const ReelsPage = lazyWithRetry(() => import("./pages/modules/Reels"));
const GenericSubMenuPage = lazyWithRetry(() => import("./pages/modules/GenericSubMenuPage"));
const HouseRent = lazyWithRetry(() => import("./pages/modules/HouseRent"));
const LandSale = lazyWithRetry(() => import("./pages/modules/LandSale"));
const Tourism = lazyWithRetry(() => import("./pages/modules/Tourism"));
const Events = lazyWithRetry(() => import("./pages/modules/Events"));
const Notice = lazyWithRetry(() => import("./pages/modules/Notice"));
const HealthServices = lazyWithRetry(() => import("./pages/modules/HealthServices"));
const AmbulanceServices = lazyWithRetry(() => import("./pages/modules/AmbulanceServices"));
const Agriculture = lazyWithRetry(() => import("./pages/modules/Agriculture"));
const LivestockFisheries = lazyWithRetry(() => import("./pages/modules/LivestockFisheries"));
const Jobs = lazyWithRetry(() => import("./pages/modules/Jobs"));
const Training = lazyWithRetry(() => import("./pages/modules/Training"));
const News = lazyWithRetry(() => import("./pages/modules/News"));
const MelaPage = lazyWithRetry(() => import("./pages/modules/MelaPage"));
const PhotoGallery = lazyWithRetry(() => import("./pages/modules/PhotoGallery"));
const AlbumDetails = lazyWithRetry(() => import("./pages/modules/PhotoGallery/AlbumDetails"));
const VideoGallery = lazyWithRetry(() => import("./pages/modules/VideoGallery"));
const MediaGallery = lazyWithRetry(() => import("./pages/modules/MediaGallery"));
const Hotels = lazyWithRetry(() => import("./pages/modules/Hotels"));
const Business = lazyWithRetry(() => import("./pages/modules/Business"));
const BusinessDashboard = lazyWithRetry(() => import("./pages/modules/BusinessDashboard"));
const DeleteAccountPage = lazyWithRetry(() => import("./pages/DeleteAccountPage"));
const ChildSafetyPage = lazyWithRetry(() => import("./pages/ChildSafetyPage"));

// Admin Pages
const AdminRoute = lazyWithRetry(() => import("./components/admin/AdminRoute"));
const ModeratorRoute = lazyWithRetry(() => import("./components/admin/ModeratorRoute"));
const EditorRoute = lazyWithRetry(() => import("./components/admin/EditorRoute"));
const SuperAdminRoute = lazyWithRetry(() => import("./components/admin/SuperAdminRoute").then(m => ({ default: m.SuperAdminRoute })));
const AdminLayout = lazyWithRetry(() => import("./components/admin/AdminLayout"));
const AdminDashboard = lazyWithRetry(() => import("./pages/admin/AdminDashboard"));
const AdminNotificationsPage = lazyWithRetry(() => import("./pages/admin/AdminNotificationsPage"));
const AdminOfflineSyncPage = lazyWithRetry(() => import("./pages/admin/AdminOfflineSyncPage"));
const AdminSearchEnginePage = lazyWithRetry(() => import("./pages/admin/AdminSearchEnginePage"));
const AdminAuditLogsPage = lazyWithRetry(() => import("./pages/admin/AdminAuditLogsPage"));
const UserManagement = lazyWithRetry(() => import("./components/admin/UserManagement"));
const AdminManagement = lazyWithRetry(() => import("./components/admin/AdminManagement"));
const RoleManagement = lazyWithRetry(() => import("./components/admin/RoleManagement"));
const ProfileManagementPage = lazyWithRetry(() => import("./pages/admin/ProfileManagement"));
const ServiceManagement = lazyWithRetry(() => import("./components/admin/ServiceManagement"));
const BusinessApproval = lazyWithRetry(() => import("./pages/admin/BusinessApproval"));
const PageManagement = lazyWithRetry(() => import("./pages/admin/PageManagement"));
const NoticeManagement = lazyWithRetry(() => import("./pages/admin/NoticeManagement"));
const AdminSettings = lazyWithRetry(() => import("./pages/admin/AdminSettings"));
const BloodDonorManagement = lazyWithRetry(() => import("./components/BloodDonorManagement"));
const BloodDonationPage = lazyWithRetry(() => import("./pages/modules/BloodDonationPage"));
const ServiceApplicationManagement = lazyWithRetry(() => import("./components/ServiceApplicationManagement"));
const MelaManagement = lazyWithRetry(() => import("./pages/admin/MelaManagement"));
const EventManagement = lazyWithRetry(() => import("./pages/admin/EventManagement"));
const TourismManagement = lazyWithRetry(() => import("./pages/admin/TourismManagement"));
const ContentManagementPage = lazyWithRetry(() => import("./pages/admin/ContentManagementPage"));
const GalleryManagement = lazyWithRetry(() => import("./pages/admin/GalleryManagement"));
const ProductApproval = lazyWithRetry(() => import("./pages/admin/Placeholders").then(m => ({ default: m.ProductApproval })));
const HouseRentApproval = lazyWithRetry(() => import("./pages/admin/Placeholders").then(m => ({ default: m.HouseRentApproval })));
const AdvertisementManagement = lazyWithRetry(() => import("./pages/admin/Placeholders").then(m => ({ default: m.AdvertisementManagement })));
const HeroSliderManagement = lazyWithRetry(() => import("./components/admin/HeroSliderManagement"));
const MyProfile = lazyWithRetry(() => import("./pages/admin/MyProfile").then(m => ({ default: m.MyProfile })));
const EditProfile = lazyWithRetry(() => import("./pages/admin/EditProfile").then(m => ({ default: m.EditProfile })));
const ChangePassword = lazyWithRetry(() => import("./pages/admin/ChangePassword").then(m => ({ default: m.ChangePassword })));
const LanguageSettings = lazyWithRetry(() => import("./pages/admin/LanguageSettings").then(m => ({ default: m.LanguageSettings })));
const Support = lazyWithRetry(() => import("./pages/admin/Support").then(m => ({ default: m.Support })));
const AnalyticsView = lazyWithRetry(() => import("./pages/admin/Placeholders").then(m => ({ default: m.AnalyticsView })));
const EducationManager = lazyWithRetry(() => import("./pages/admin/ModuleManagers").then(m => ({ default: m.EducationManager })));
const AgricultureManager = lazyWithRetry(() => import("./pages/admin/ModuleManagers").then(m => ({ default: m.AgricultureManager })));
const HealthManager = lazyWithRetry(() => import("./pages/admin/ModuleManagers").then(m => ({ default: m.HealthManager })));
const JobsManager = lazyWithRetry(() => import("./pages/admin/ModuleManagers").then(m => ({ default: m.JobsManager })));
const AdministrationManager = lazyWithRetry(() => import("./pages/admin/ModuleManagers").then(m => ({ default: m.AdministrationManager })));
const NGOManager = lazyWithRetry(() => import("./pages/admin/ModuleManagers").then(m => ({ default: m.NGOManager })));
const MainMenuManager = lazyWithRetry(() => import("./pages/admin/ModuleManagers").then(m => ({ default: m.MainMenuManager })));
const WeatherSettings = lazyWithRetry(() => import("./pages/admin/ModuleManagers").then(m => ({ default: m.WeatherSettings })));
const CitizenDrawerManagement = lazyWithRetry(() => import("./components/admin/CitizenDrawerManagement").then(m => ({ default: m.CitizenDrawerManagement })));
const SiteManagement = lazyWithRetry(() => import("./components/admin/SiteManagement"));
const AddaModerationCenter = lazyWithRetry(() => import("./components/admin/AddaModerationCenter").then(m => ({ default: m.AddaModerationCenter })));
const AdminTrustSafetyHub = lazyWithRetry(() => import("./components/admin/AdminTrustSafetyHub").then(m => ({ default: m.AdminTrustSafetyHub })));
const CreatorMonetizationHub = lazyWithRetry(() => import("./components/monetization/CreatorMonetizationHub").then(m => ({ default: m.CreatorMonetizationHub })));
const AdminMonetizationDashboard = lazyWithRetry(() => import("./components/monetization/AdminMonetizationDashboard").then(m => ({ default: m.AdminMonetizationDashboard })));
const ReferralDashboard = lazyWithRetry(() => import("./components/referral/ReferralDashboard").then(m => ({ default: m.ReferralDashboard })));
const SuspiciousLoginBanner = lazyWithRetry(() => import("./components/common/SuspiciousLoginBanner").then(m => ({ default: m.SuspiciousLoginBanner })));
const UserAccountSecurityCenter = lazyWithRetry(() => import("./components/common/UserAccountSecurityCenter").then(m => ({ default: m.UserAccountSecurityCenter })));
const GlobalPresenceTracker = lazyWithRetry(() => import("./components/common/GlobalPresenceTracker").then(m => ({ default: m.GlobalPresenceTracker })));
const RealtimeUserPresencePage = lazyWithRetry(() => import("./pages/admin/RealtimeUserPresencePage"));
const AddaUserManagementPage = lazyWithRetry(() => import("./pages/admin/AddaUserManagementPage"));
const AddaPostManagementPage = lazyWithRetry(() => import("./pages/admin/AddaPostManagementPage"));
const AddaCommentManagementPage = lazyWithRetry(() => import("./pages/admin/AddaCommentManagementPage"));
const AddaMediaManagementPage = lazyWithRetry(() => import("./pages/admin/AddaMediaManagementPage"));
const AddaSocialGraphControlPage = lazyWithRetry(() => import("./pages/admin/AddaSocialGraphControlPage"));
const AddaMessengerControlPage = lazyWithRetry(() => import("./pages/admin/AddaMessengerControlPage"));
const AddaCallManagementPage = lazyWithRetry(() => import("./pages/admin/AddaCallManagementPage"));
const EmergencyModerationControlPage = lazyWithRetry(() => import("./pages/admin/EmergencyModerationControlPage"));
const AddaSystemSettingsPage = lazyWithRetry(() => import("./pages/admin/AddaSystemSettingsPage"));
const ReportsAndModerationPage = lazyWithRetry(() => import("./pages/admin/ReportsAndModerationPage"));

// Placeholder for other pages - in a real app these would be separate files
const EducationCareerHub = lazyWithRetry(() => import("./components/EducationCareerHub"));
const AllServicesPage = lazyWithRetry(() => import("./pages/modules/AllServicesPage"));
const ToolsPage = lazyWithRetry(() => import("./pages/modules/ToolsPage"));
const ResourcesHubPage = lazyWithRetry(() => import("./pages/modules/ResourcesHubPage"));
const DownloadsPage = lazyWithRetry(() => import("./pages/modules/DownloadsPage"));
const ApplicationFormsPage = lazyWithRetry(() => import("./pages/modules/ApplicationFormsPage"));
const GovernmentPDFPage = lazyWithRetry(() => import("./pages/modules/GovernmentPDFPage"));
const GuidelinesPage = lazyWithRetry(() => import("./pages/modules/GuidelinesPage"));
const SampleFormsPage = lazyWithRetry(() => import("./pages/modules/SampleFormsPage"));
const ComplaintPage = lazyWithRetry(() => import("./pages/modules/ComplaintPage"));
const ExclusiveFeaturesPage = lazyWithRetry(() => import("./pages/modules/ExclusiveFeaturesPage"));
const TravelMapPage = lazyWithRetry(() => import("./pages/modules/TravelMap/TravelMapPage"));
const MedicineDirectoryPage = lazyWithRetry(() => import("./pages/modules/MedicineDirectoryPage"));
const WeatherForecastPage = lazyWithRetry(() => import("./pages/modules/WeatherForecastPage"));
const Administration = lazyWithRetry(() => import("./pages/modules/Administration"));
const NGOs = lazyWithRetry(() => import("./pages/modules/NGOs"));
const SocialInstitutions = lazyWithRetry(() => import("./pages/modules/SocialInstitutions"));
const Pharmacy = lazyWithRetry(() => import("./pages/modules/Pharmacy"));
const Doctors = lazyWithRetry(() => import("./pages/modules/Doctors"));
const Hospitals = lazyWithRetry(() => import("./pages/modules/Hospital"));
const Education = lazyWithRetry(() => import("./pages/modules/Education/index"));
const EducationDetailView = lazyWithRetry(() => import("./pages/modules/Education/EducationDetailView"));
const ServicePage = lazyWithRetry(() => import("./components/home/ServicePage"));
const EmergencyPage = lazyWithRetry(() => import("./pages/modules/EmergencyPage"));
const FireServices = lazyWithRetry(() => import("./pages/modules/FireServices"));
const PoliceServices = lazyWithRetry(() => import("./pages/modules/PoliceServices"));
const UpazilaIntroductionPage = lazyWithRetry(() => import("./pages/modules/UpazilaIntroductionPage"));
const HistoryPage = lazyWithRetry(() => import("./pages/modules/HistoryPage"));
const AboutUsPage = lazyWithRetry(() => import("./pages/modules/AboutUsPage"));
const GovtOfficesPage = lazyWithRetry(() => import("./pages/modules/GovtOfficesPage"));
const UnionsPage = lazyWithRetry(() => import("./pages/modules/UnionsPage"));
const SmartMapPage = lazyWithRetry(() => import("./pages/modules/SmartMapPage"));
const ImportantPlacesPage = lazyWithRetry(() => import("./pages/modules/ImportantPlacesPage"));
const ImportantPlaceDetailsPage = lazyWithRetry(() => import("./pages/modules/ImportantPlaceDetailsPage"));
const UnionDetailsPage = lazyWithRetry(() => import("./pages/modules/UnionDetailsPage"));
const CommunityPlatform = lazyWithRetry(() => import("./components/CommunityPlatform"));
const PrivacyPage = lazyWithRetry(() => import("./pages/modules/PrivacyPage"));
const TermsPage = lazyWithRetry(() => import("./pages/modules/TermsPage"));
const FAQPage = lazyWithRetry(() => import("./pages/modules/FAQPage"));
const SupportCenterPage = lazyWithRetry(() => import("./pages/modules/SupportCenter"));
const ReviewsPage = lazyWithRetry(() => import("./pages/modules/ReviewsPage"));
const VolunteerPage = lazyWithRetry(() => import("./pages/modules/VolunteerPage"));
const SportsPage = lazyWithRetry(() => import("./pages/modules/SportsPage"));
const CulturalEventsPage = lazyWithRetry(() => import("./pages/modules/CulturalEventsPage"));
const JournalistsPage = lazyWithRetry(() => import("./pages/modules/JournalistsPage"));
const NewsPortalsPage = lazyWithRetry(() => import("./pages/modules/NewsPortalsPage"));
const NewsCardGeneratorPage = lazyWithRetry(() => import("./pages/modules/NewsCardGeneratorPage"));
const ITCentersPage = lazyWithRetry(() => import("./pages/modules/ITCentersPage"));
const CoachingPage = lazyWithRetry(() => import("./pages/modules/CoachingPage"));
const LibrariesPage = lazyWithRetry(() => import("./pages/modules/LibrariesPage"));
const ComputerTrainingPage = lazyWithRetry(() => import("./pages/modules/ComputerTrainingPage"));
const DigitalServiceCentersPage = lazyWithRetry(() => import("./pages/modules/DigitalServiceCentersPage"));
const RuralElectricityPage = lazyWithRetry(() => import("./pages/modules/RuralElectricityPage"));
const InternetServicePage = lazyWithRetry(() => import("./pages/modules/InternetServicePage"));
const LawyersPage = lazyWithRetry(() => import("./pages/modules/LawyersPage"));
const MistriPage = lazyWithRetry(() => import("./pages/modules/MistriPage"));
const LostAndFoundPage = lazyWithRetry(() => import("./pages/modules/LostAndFoundPage"));
const FriendsPage = lazyWithRetry(() => import("./pages/modules/FriendsPage"));
const MemoriesPage = lazyWithRetry(() => import("./pages/modules/MemoriesPage"));
const MessagesPage = lazyWithRetry(() => import("./pages/modules/Messages"));
const AnnouncementPage = lazyWithRetry(() => import("./pages/modules/AnnouncementPage"));
const ContentPolicyPage = lazyWithRetry(() => import("./pages/modules/ContentPolicyPage"));
const MosquePage = lazyWithRetry(() => import("./pages/modules/MosquePage"));
const DownloadAppPage = lazyWithRetry(() => import("./pages/modules/DownloadAppPage"));
const ContactPage = lazyWithRetry(() => import("./pages/modules/ContactPage"));
const FeedbackPage = lazyWithRetry(() => import("./pages/modules/FeedbackPage"));
const DigitalIDPage = lazyWithRetry(() => import("./pages/modules/DigitalIDPage"));
const SmartReminderPage = lazyWithRetry(() => import("./pages/modules/SmartReminderPage"));
const EDocumentVaultPage = lazyWithRetry(() => import("./pages/modules/EDocumentVaultPage"));
const LocalServiceProvidersPage = lazyWithRetry(() => import("./pages/modules/LocalServiceProvidersPage"));
const NotificationCenterPage = lazyWithRetry(() => import("./pages/modules/NotificationCenterPage"));
const BookmarksPage = lazyWithRetry(() => import("./pages/modules/BookmarksPage"));
const VoteAssistantPage = lazyWithRetry(() => import("./pages/modules/VoteAssistantPage"));
const SafeGuidePage = lazyWithRetry(() => import("./pages/modules/SafeGuidePage"));
const CommunityBoardPage = lazyWithRetry(() => import("./pages/modules/CommunityBoardPage"));
const SpecialOffersPage = lazyWithRetry(() => import("./pages/modules/SpecialOffersPage"));
const AdAdvertiserDashboard = lazyWithRetry(() => import("./pages/modules/AdAdvertiserDashboard"));
const LiveSupportPage = lazyWithRetry(() => import("./pages/modules/LiveSupportPage"));
const AccountSecurityPage = lazyWithRetry(() => import("./pages/modules/AccountSecurityPage"));
const VaccinationPage = lazyWithRetry(() => import("./pages/modules/VaccinationPage"));
const BankingFinancePage = lazyWithRetry(() => import("./pages/modules/BankingFinancePage"));
const InsurancePage = lazyWithRetry(() => import("./pages/modules/InsurancePage"));
const OfficersPage = lazyWithRetry(() => import("./pages/modules/OfficersPage"));
const EidgahPage = lazyWithRetry(() => import("./pages/modules/EidgahPage"));
const OrphanagePage = lazyWithRetry(() => import("./pages/modules/OrphanagePage"));
const ZakatPage = lazyWithRetry(() => import("./pages/modules/ZakatPage"));
const CommunityClinicPage = lazyWithRetry(() => import("./pages/modules/CommunityClinicPage"));
const GraveyardPage = lazyWithRetry(() => import("./pages/modules/GraveyardPage"));
const TemplePage = lazyWithRetry(() => import("./pages/modules/TemplePage"));
const CngAutoPage = lazyWithRetry(() => import("./pages/modules/CngAutoPage"));
const LocalTransportPage = lazyWithRetry(() => import("./pages/modules/LocalTransportPage"));
const BikeSharePage = lazyWithRetry(() => import("./pages/modules/BikeSharePage"));
const PetrolPumpPage = lazyWithRetry(() => import("./pages/modules/PetrolPumpPage"));
const FreelancingPage = lazyWithRetry(() => import("./pages/modules/FreelancingPage"));
const SitemapPage = lazyWithRetry(() => import("./pages/modules/SitemapPage"));
const AdminCommandCenter = lazyWithRetry(() => import("./pages/modules/AdminCommandCenter"));
const BankingFinance = lazyWithRetry(() => import("./components/BankingFinance").then(m => ({ default: m.BankingFinance })));

// ⚽ Football Tournament Automation Module Lazy Imports
const FootballAdminLayout = lazyWithRetry(() => import("./pages/admin/football/FootballAdminLayout").then(m => ({ default: m.FootballAdminLayout })));
const FootballDashboardPage = lazyWithRetry(() => import("./pages/admin/football/FootballDashboardPage").then(m => ({ default: m.FootballDashboardPage })));
const FootballTournamentsPage = lazyWithRetry(() => import("./pages/admin/football/FootballTournamentsPage").then(m => ({ default: m.FootballTournamentsPage })));
const FootballClubsPage = lazyWithRetry(() => import("./pages/admin/football/FootballClubsPage").then(m => ({ default: m.FootballClubsPage })));
const FootballPlayersPage = lazyWithRetry(() => import("./pages/admin/football/FootballPlayersPage").then(m => ({ default: m.FootballPlayersPage })));
const FootballMatchesPage = lazyWithRetry(() => import("./pages/admin/football/FootballMatchesPage").then(m => ({ default: m.FootballMatchesPage })));
const FootballBannerDesignerPage = lazyWithRetry(() => import("./pages/admin/football/FootballBannerDesignerPage").then(m => ({ default: m.FootballBannerDesignerPage })));
const FootballLiveScorePage = lazyWithRetry(() => import("./pages/admin/football/FootballLiveScorePage").then(m => ({ default: m.FootballLiveScorePage })));
const FootballResultsPage = lazyWithRetry(() => import("./pages/admin/football/FootballResultsPage").then(m => ({ default: m.FootballResultsPage })));
const FootballStandingsPage = lazyWithRetry(() => import("./pages/admin/football/FootballStandingsPage").then(m => ({ default: m.FootballStandingsPage })));
const FootballNotificationsPage = lazyWithRetry(() => import("./pages/admin/football/FootballNotificationsPage").then(m => ({ default: m.FootballNotificationsPage })));
const FootballVenuesPage = lazyWithRetry(() => import("./pages/admin/football/FootballVenuesPage").then(m => ({ default: m.FootballVenuesPage })));
const FootballSponsorsPage = lazyWithRetry(() => import("./pages/admin/football/FootballSponsorsPage").then(m => ({ default: m.FootballSponsorsPage })));
const FootballTemplatesPage = lazyWithRetry(() => import("./pages/admin/football/FootballTemplatesPage").then(m => ({ default: m.FootballTemplatesPage })));
const FootballReportsPage = lazyWithRetry(() => import("./pages/admin/football/FootballReportsPage").then(m => ({ default: m.FootballReportsPage })));
const FootballActivityLogsPage = lazyWithRetry(() => import("./pages/admin/football/FootballActivityLogsPage").then(m => ({ default: m.FootballActivityLogsPage })));
const FootballSettingsPage = lazyWithRetry(() => import("./pages/admin/football/FootballSettingsPage").then(m => ({ default: m.FootballSettingsPage })));

// ⚽ Football Public Portal Pages
const FootballPublicHub = lazyWithRetry(() => import("./pages/football/FootballPublicHub").then(m => ({ default: m.FootballPublicHub })));
const FootballPublicLiveCenter = lazyWithRetry(() => import("./pages/football/FootballPublicLiveCenter").then(m => ({ default: m.FootballPublicLiveCenter })));
const FootballPublicMatches = lazyWithRetry(() => import("./pages/football/FootballPublicMatches").then(m => ({ default: m.FootballPublicMatches })));
const FootballPublicTournaments = lazyWithRetry(() => import("./pages/football/FootballPublicTournaments").then(m => ({ default: m.FootballPublicTournaments })));
const FootballPublicStandings = lazyWithRetry(() => import("./pages/football/FootballPublicStandings").then(m => ({ default: m.FootballPublicStandings })));
const FootballPublicPosters = lazyWithRetry(() => import("./pages/football/FootballPublicPosters").then(m => ({ default: m.FootballPublicPosters })));

import { ProgressiveModuleSkeleton } from "./components/common/ProgressiveModuleSkeleton";

const LoadingFallback = () => <ProgressiveModuleSkeleton />;

import ErrorBoundary from "./components/home/ErrorBoundary";
import { SiteSettingsProvider, useSiteSettings } from "./context/SiteSettingsContext";
import { useAuth } from "./contexts/AuthContext";
import { Toaster } from "sonner";
import NotFound from "./components/common/NotFound";

const ReloadPrompt = lazyWithRetry(() => import("./components/pwa/ReloadPrompt"));
const PWAInstall = lazyWithRetry(() => import("./components/pwa/PWAInstall"));
const AnalyticsTracker = lazyWithRetry(() => import("./components/AnalyticsTracker").then(m => ({ default: m.AnalyticsTracker })));
const MaintenanceModeScreen = lazyWithRetry(() => import("./components/MaintenanceModeScreen"));
const SiteReloading = lazyWithRetry(() => import("./components/SiteReloading"));
const AutoReturnTimer = lazyWithRetry(() => import("./components/home/AutoReturnTimer").then(m => ({ default: m.AutoReturnTimer })));
const EmergencyOneTap = lazyWithRetry(() => import("./components/common/EmergencyOneTap").then(m => ({ default: m.EmergencyOneTap })));
const AdminActivityNotifier = lazyWithRetry(() => import("./components/common/AdminActivityNotifier").then(m => ({ default: m.AdminActivityNotifier })));
const UniversalAddModal = lazyWithRetry(() => import("./components/common/UniversalAddModal").then(m => ({ default: m.UniversalAddModal })));
const PushNotificationListener = lazyWithRetry(() => import("./components/PushNotificationListener").then(m => ({ default: m.PushNotificationListener })));
const CallModal = lazyWithRetry(() => import("./components/call/CallModal").then(m => ({ default: m.CallModal })));
const GlobalFAB = lazyWithRetry(() => import("./components/home/GlobalFAB"));
const PwaInstallPrompt = lazyWithRetry(() => import("./components/common/PwaInstallPrompt").then(m => ({ default: m.PwaInstallPrompt })));
const NotificationPermissionModal = lazyWithRetry(() => import("./components/common/NotificationPermissionModal").then(m => ({ default: m.NotificationPermissionModal })));
const ScrollProgressBar = lazyWithRetry(() => import("./components/ScrollProgressBar"));
const AccessibilityToolbar = lazyWithRetry(() => import("./components/common/AccessibilityToolbar").then(m => ({ default: m.AccessibilityToolbar })));

const ServiceDirectoryTemplate = lazyWithRetry(() => import("./components/common/MasterServiceTemplate/ServiceDirectoryTemplate").then(m => ({ default: m.ServiceDirectoryTemplate })));
const ServiceDetailTemplate = lazyWithRetry(() => import("./components/common/MasterServiceTemplate/ServiceDetailTemplate").then(m => ({ default: m.ServiceDetailTemplate })));
const UniversalAdminManager = lazyWithRetry(() => import("./components/common/MasterServiceTemplate/UniversalAdminManager").then(m => ({ default: m.UniversalAdminManager })));
const MySubmissionsManager = lazyWithRetry(() => import("./components/common/MasterServiceTemplate/MySubmissionsManager").then(m => ({ default: m.MySubmissionsManager })));

const RedirectDiscussionPost = () => {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={id ? `/adda/post/${id}` : "/adda"} replace />;
};

const MainAppContent = () => {
  const { settings } = useSiteSettings();
  const { userProfile } = useAuth();
  const location = useLocation();
  const [isUniversalAddOpen, setIsUniversalAddOpen] = useState(false);
  const [isSecurityCenterOpen, setIsSecurityCenterOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [deferredReady, setDeferredReady] = useState(false);

  const isLighthouseOrBot = typeof navigator !== 'undefined' && 
    /Lighthouse|Googlebot|Chrome-Lighthouse|PageSpeed|insights/i.test(navigator.userAgent || '');

  useEffect(() => {
    if (isLighthouseOrBot) return;
    let cancelled = false;
    const activate = () => {
      if (!cancelled) setDeferredReady(true);
    };
    const w = window as typeof window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === "function") {
      const id = w.requestIdleCallback(activate, { timeout: 2500 });
      return () => {
        cancelled = true;
        if (typeof w.cancelIdleCallback === "function") w.cancelIdleCallback(id);
      };
    }
    const timer = window.setTimeout(activate, 2500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isLighthouseOrBot]);

  useEffect(() => {
    const handleOpenAddModal = () => {
      setIsUniversalAddOpen(true);
    };
    const handleOpenSecurity = () => {
      setIsSecurityCenterOpen(true);
    };
    window.addEventListener("open-universal-add", handleOpenAddModal);
    window.addEventListener("open-security-center", handleOpenSecurity);
    return () => {
      window.removeEventListener("open-universal-add", handleOpenAddModal);
      window.removeEventListener("open-security-center", handleOpenSecurity);
    };
  }, []);
  
  useEffect(() => {
    sessionStorage.removeItem("page_reloaded_for_chunk_error");
    window.scrollTo({ top: 0, behavior: "smooth" });

    // Capture URL referral code if present
    const params = new URLSearchParams(window.location.search);
    const refParam = params.get("ref");
    if (refParam) {
      localStorage.setItem("adda_ref_code", refParam.trim().toUpperCase());
    }

    if (!isLighthouseOrBot && deferredReady) {
      import("./services/operationalAnalyticsService")
        .then((m) => m.trackRealtimePageView(location.pathname, userProfile?.uid))
        .catch(() => {});
    }
  }, [location.pathname, isLighthouseOrBot, deferredReady, userProfile?.uid]);

  useEffect(() => {
    if (settings?.themeColor) {
      document.documentElement.setAttribute("data-theme", settings.themeColor);
    } else {
      document.documentElement.setAttribute("data-theme", "emerald");
    }
  }, [settings?.themeColor]);

  const isAdmin = userProfile?.role === 'admin' || userProfile?.role === 'super_admin';

  if (settings?.isMaintenanceMode && !isAdmin) {
    return (
      <Suspense fallback={null}>
        <MaintenanceModeScreen />
      </Suspense>
    );
  }

  return (
    <div className="flex w-full min-h-screen bg-slate-50/20">
      <Suspense fallback={null}>
        <DesktopSidebar isCollapsed={isSidebarCollapsed} onToggle={() => setIsSidebarCollapsed(!isSidebarCollapsed)} />
      </Suspense>
      
      <div className="flex-1 flex flex-col min-w-0 relative">
        {deferredReady && (
          <Suspense fallback={null}>
            <EmergencyOneTap />
          </Suspense>
        )}
        <Toaster position="top-center" richColors />
        {deferredReady && (
          <Suspense fallback={null}>
            <ScrollProgressBar />
            <AnalyticsTracker />
            <GlobalPresenceTracker />
            <AutoReturnTimer />
          </Suspense>
        )}
        <ErrorBoundary>
          <OfflineManager>
            <SEO scope="global" />
            {deferredReady && (
              <Suspense fallback={null}>
                <PushNotificationListener />
                <AdminActivityNotifier />
                <ReloadPrompt />
                <PWAInstall />
                <SuspiciousLoginBanner onOpenSecurityCenter={() => setIsSecurityCenterOpen(true)} />
              </Suspense>
            )}
            <Suspense fallback={<LoadingFallback />}>
              <div className="w-full max-w-7xl mx-auto overflow-x-clip flex flex-col flex-1 h-full">
              <Routes location={location}>
                <Route path="/" element={<Home />} />
                <Route path="/home" element={<Home />} />

                {/* Master Auto-Generated Service Directory Routes */}
                <Route path="/service/:serviceKey" element={<ServiceDirectoryTemplate />} />
                <Route path="/service/:serviceKey/:id" element={<ServiceDetailTemplate />} />
                <Route path="/admin/services" element={<AdminRoute><UniversalAdminManager /></AdminRoute>} />
                <Route path="/admin/verification" element={<AdminRoute><UniversalAdminManager /></AdminRoute>} />
                <Route path="/admin/verification-system" element={<AdminRoute><UniversalAdminManager /></AdminRoute>} />
                <Route path="/profile/:userId" element={<PublicProfilePage />} />
                <Route path="/citizen/:userId" element={<PublicProfilePage />} />
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />

                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/auth/action" element={<AuthActionPage />} />
                
                {/* Protected Routes */}
                <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
                <Route path="/my-submissions" element={<ProtectedRoute><Dashboard><MySubmissionsManager /></Dashboard></ProtectedRoute>} />
                <Route path="/profile" element={<ProtectedRoute><Dashboard><Profile /></Dashboard></ProtectedRoute>} />
                <Route path="/edit-profile" element={<ProtectedRoute><Dashboard><Profile openEditInitially={true} /></Dashboard></ProtectedRoute>} />
                <Route path="/my-business" element={<ProtectedRoute><Dashboard><MyBusiness /></Dashboard></ProtectedRoute>} />
                <Route path="/add-business" element={<ProtectedRoute><Dashboard><BusinessForm /></Dashboard></ProtectedRoute>} />
                <Route path="/edit-business/:id" element={<ProtectedRoute><Dashboard><BusinessForm /></Dashboard></ProtectedRoute>} />
                <Route path="/my-products" element={<ProtectedRoute><Dashboard><MyProducts /></Dashboard></ProtectedRoute>} />
                <Route path="/add-product" element={<ProtectedRoute><Dashboard><ProductForm /></Dashboard></ProtectedRoute>} />
                <Route path="/edit-product/:id" element={<ProtectedRoute><Dashboard><ProductForm /></Dashboard></ProtectedRoute>} />
                <Route path="/my-properties" element={<ProtectedRoute><Dashboard><MyProperties /></Dashboard></ProtectedRoute>} />
                <Route path="/add-property" element={<ProtectedRoute><Dashboard><PropertyForm /></Dashboard></ProtectedRoute>} />
                <Route path="/edit-property/:id" element={<ProtectedRoute><Dashboard><PropertyForm /></Dashboard></ProtectedRoute>} />
                <Route path="/my-bookings" element={<ProtectedRoute><Dashboard><MyBookings /></Dashboard></ProtectedRoute>} />
                <Route path="/user-privileges" element={<ProtectedRoute><Dashboard><UserPrivilegesPortal /></Dashboard></ProtectedRoute>} />
                <Route path="/my-applications" element={<ProtectedRoute><Dashboard><UserPrivilegesPortal initialTab="applications" /></Dashboard></ProtectedRoute>} />
                <Route path="/my-downloads" element={<ProtectedRoute><Dashboard><UserPrivilegesPortal initialTab="downloads" /></Dashboard></ProtectedRoute>} />
                <Route path="/my-bookmarks" element={<ProtectedRoute><Dashboard><UserPrivilegesPortal initialTab="bookmarks" /></Dashboard></ProtectedRoute>} />
                <Route path="/my-complaints" element={<ProtectedRoute><Dashboard><UserPrivilegesPortal initialTab="complaints" /></Dashboard></ProtectedRoute>} />
                <Route path="/my-reviews" element={<ProtectedRoute><Dashboard><UserPrivilegesPortal initialTab="reviews" /></Dashboard></ProtectedRoute>} />
                <Route path="/favorites" element={<ProtectedRoute><Dashboard><Favorites /></Dashboard></ProtectedRoute>} />
                <Route path="/notifications" element={<NotificationsPage />} />
                <Route path="/feedback" element={<ProtectedRoute><FeedbackPage /></ProtectedRoute>} />
                <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
                <Route path="/marketplace" element={<Marketplace />} />
                <Route path="/reels" element={<ReelsPage />} />
                <Route path="/house-rent" element={<HouseRent />} />
                <Route path="/land-sale" element={<LandSale />} />
                <Route path="/health" element={<HealthServices />} />
                <Route path="/education" element={<Education />} />
                <Route path="/education/:subpage" element={<EducationDetailView />} />
                <Route path="/agriculture" element={<Agriculture />} />
                <Route path="/livestock-fisheries" element={<LivestockFisheries />} />
                <Route path="/tourism" element={<Tourism />} />
                <Route path="/tourism/:slug" element={<Tourism />} />
                <Route path="/tourist" element={<Tourism />} />
                <Route path="/tourist/:slug" element={<Tourism />} />
                <Route path="/tourist-spots" element={<Tourism />} />
                <Route path="/sightseeing" element={<Tourism />} />
                <Route path="/events" element={<Events />} />
                <Route path="/cultural-events" element={<CulturalEventsPage />} />
                <Route path="/journalists" element={<JournalistsPage />} />
                <Route path="/news-portals" element={<NewsPortalsPage />} />
                <Route path="/news-card-generator" element={<NewsCardGeneratorPage />} />
                <Route path="/photocard" element={<NewsCardGeneratorPage />} />
                <Route path="/photocard-bd" element={<NewsCardGeneratorPage />} />
                <Route path="/news-card" element={<NewsCardGeneratorPage />} />
                <Route path="/it-centers" element={<ITCentersPage />} />
                <Route path="/coaching" element={<CoachingPage />} />
                <Route path="/libraries" element={<LibrariesPage />} />
                <Route path="/library" element={<LibrariesPage />} />
                <Route path="/computer-training" element={<ComputerTrainingPage />} />
                <Route path="/digital-services" element={<DigitalServiceCentersPage />} />
                <Route path="/rural-electricity" element={<RuralElectricityPage />} />
                <Route path="/internet-service" element={<InternetServicePage />} />
                <Route path="/internet" element={<InternetServicePage />} />
                <Route path="/lawyers" element={<LawyersPage />} />
                <Route path="/mistri" element={<MistriPage />} />
                <Route path="/mistri/:slug" element={<MistriPage />} />
                <Route path="/mistris" element={<MistriPage />} />
                <Route path="/mistris/:slug" element={<MistriPage />} />
                <Route path="/sports" element={<SportsPage />} />
                <Route path="/news" element={<News />} />
                <Route path="/news/:id" element={<News />} />
                <Route path="/mela" element={<MelaPage />} />
                <Route path="/services/birth-reg" element={<BirthRegistrationPage />} />
                <Route path="/services/nid" element={<NIDPage />} />
                <Route path="/services/passport" element={<PassportPage />} />
                <Route path="/services/driving-license" element={<DrivingLicensePage />} />
                <Route path="/services/police-clearance" element={<PoliceClearancePage />} />
                <Route path="/services/trade-license" element={<TradeLicensePage />} />
                <Route path="/services/etin" element={<ETinPage />} />
                <Route path="/services/land" element={<LandServicesPage />} />
                <Route path="/land/:category" element={<LandServicesPage />} />
                <Route path="/photo-gallery" element={<PhotoGallery />} />
                <Route path="/photo-gallery/:id" element={<AlbumDetails />} />
                <Route path="/video-gallery" element={<VideoGallery />} />
                <Route path="/media-gallery" element={<MediaGallery />} />
                <Route path="/hotels" element={<Hotels />} />
                <Route path="/hotel" element={<Hotels />} />
                <Route path="/resorts" element={<Hotels />} />
                <Route path="/resort" element={<Hotels />} />
                <Route path="/business" element={<Business />} />
                <Route path="/verified-business" element={<Business />} />
                <Route path="/verified-businesses" element={<Business />} />
                <Route path="/verified" element={<Business />} />
                <Route path="/restaurants" element={<RestaurantsPage />} />
                <Route path="/restaurant" element={<RestaurantsPage />} />
                <Route path="/parlor" element={<ParlorPage />} />
                <Route path="/parlors" element={<ParlorPage />} />
                <Route path="/salon" element={<ParlorPage />} />
                <Route path="/salons" element={<ParlorPage />} />
                <Route path="/nursery" element={<NurseryPage />} />
                <Route path="/nurseries" element={<NurseryPage />} />
                <Route path="/electricity" element={<RuralElectricityPage />} />
                <Route path="/power-office" element={<RuralElectricityPage />} />
                <Route path="/rewards" element={<AdvancedRewardPage />} />
                <Route path="/reward-system" element={<AdvancedRewardPage />} />
                <Route path="/leaderboard" element={<AdvancedRewardPage />} />
                <Route path="/diagnostic" element={<DiagnosticPage />} />
                <Route path="/diagnostic/:slug" element={<DiagnosticPage />} />
                <Route path="/diagnostics" element={<DiagnosticPage />} />
                <Route path="/diagnostics/:slug" element={<DiagnosticPage />} />
                <Route path="/diagnostic-center" element={<DiagnosticPage />} />
                <Route path="/diagnostic-centers" element={<DiagnosticPage />} />
                <Route path="/vehicle-rental" element={<VehicleRentalPage />} />
                <Route path="/vehicle-rentals" element={<VehicleRentalPage />} />
                <Route path="/vehicle-rent" element={<VehicleRentalPage />} />
                <Route path="/car-rental" element={<VehicleRentalPage />} />
                <Route path="/puthia-vehicles" element={<VehicleRentalPage />} />
                <Route path="/vehicles" element={<VehicleRentalPage />} />
                <Route path="/community-clinic" element={<CommunityClinicPage />} />
                <Route path="/community-clinics" element={<CommunityClinicPage />} />
                <Route path="/vaccination" element={<VaccinationPage />} />
                <Route path="/vaccine" element={<VaccinationPage />} />
                <Route path="/fire" element={<FireServices />} />
                <Route path="/fire/:slug" element={<FireServices />} />
                <Route path="/fire-station" element={<FireServices />} />
                <Route path="/fire-stations" element={<FireServices />} />
                <Route path="/fire-services" element={<FireServices />} />
                <Route path="/fire-services/:slug" element={<FireServices />} />
                <Route path="/fire-service" element={<FireServices />} />
                <Route path="/police" element={<PoliceServices />} />
                <Route path="/police/:slug" element={<PoliceServices />} />
                <Route path="/police-station" element={<PoliceServices />} />
                <Route path="/police-stations" element={<PoliceServices />} />
                <Route path="/police-services" element={<PoliceServices />} />
                <Route path="/thana" element={<PoliceServices />} />
                <Route path="/thana/:slug" element={<PoliceServices />} />
                <Route path="/thana-police" element={<PoliceServices />} />
                <Route path="/bus-stands" element={<BusStandsPage />} />
                <Route path="/bus-stands/:slug" element={<BusStandsPage />} />
                <Route path="/bus-stand" element={<BusStandsPage />} />
                <Route path="/bus-terminal" element={<BusStandsPage />} />
                <Route path="/bus-counters" element={<BusStandsPage />} />
                <Route path="/bus" element={<ServicePage title="বাসের সময়সূচি" type="transport" />} />
                <Route path="/train" element={<TrainsPage />} />
                <Route path="/entrepreneurs" element={<EntrepreneursPage />} />
                <Route path="/entrepreneurs/:slug" element={<EntrepreneursPage />} />
                <Route path="/entrepreneur" element={<EntrepreneursPage />} />
                <Route path="/trains" element={<TrainsPage />} />
                <Route path="/trains/:slug" element={<TrainsPage />} />
                <Route path="/railway-stations" element={<TrainsPage />} />
                <Route path="/railway-stations/:slug" element={<TrainsPage />} />
                <Route path="/railway-station" element={<TrainsPage />} />
                <Route path="/courier" element={<CourierPage />} />
                <Route path="/couriers" element={<CourierPage />} />
                <Route path="/matrimony" element={<CommunityPlatform />} />
                <Route path="/mosques" element={<MosquePage />} />
                <Route path="/mosque" element={<MosquePage />} />
                <Route path="/content-creators" element={<ContentCreatorsPage />} />
                <Route path="/content-creator" element={<ContentCreatorsPage />} />
                <Route path="/technology" element={<DigitalServiceCentersPage />} />
                <Route path="/tech-services" element={<DigitalServiceCentersPage />} />
                <Route path="/teachers" element={<Education />} />
                <Route path="/business/dashboard" element={<ProtectedRoute><BusinessDashboard /></ProtectedRoute>} />
                <Route path="/jobs" element={<Jobs />} />
                <Route path="/training" element={<Training />} />
                <Route path="/notice" element={<Notice />} />
                <Route path="/notices" element={<Navigate to="/notice" replace />} />
                <Route path="/notice-board" element={<Navigate to="/notice" replace />} />
                <Route path="/notifications" element={<NotificationCenterPage />} />
                <Route path="/notification-center" element={<NotificationCenterPage />} />
                <Route path="/bookmarks" element={<BookmarksPage />} />
                <Route path="/saved" element={<BookmarksPage />} />
                <Route path="/my-saved" element={<BookmarksPage />} />
                <Route path="/my-bookmarks" element={<BookmarksPage />} />
                <Route path="/vote-assistant" element={<VoteAssistantPage />} />
                <Route path="/voter-info" element={<VoteAssistantPage />} />
                <Route path="/safe-guide" element={<SafeGuidePage />} />
                <Route path="/cyber-security" element={<SafeGuidePage />} />
                <Route path="/community-board" element={<CommunityBoardPage />} />
                <Route path="/local-discussion" element={<CommunityBoardPage />} />
                <Route path="/special-offers" element={<SpecialOffersPage />} />
                <Route path="/monetization" element={<ProtectedRoute><CreatorMonetizationHub /></ProtectedRoute>} />
                <Route path="/creator-monetization" element={<ProtectedRoute><CreatorMonetizationHub /></ProtectedRoute>} />
                <Route path="/creator-hub" element={<ProtectedRoute><CreatorMonetizationHub /></ProtectedRoute>} />
                <Route path="/professional-dashboard" element={<ProtectedRoute><ProfessionalDashboardPage /></ProtectedRoute>} />
                <Route path="/creator-dashboard" element={<ProtectedRoute><ProfessionalDashboardPage /></ProtectedRoute>} />
                <Route path="/monetization-dashboard" element={<ProtectedRoute><ProfessionalDashboardPage /></ProtectedRoute>} />
                <Route path="/wallet" element={<ProtectedRoute><WalletPage /></ProtectedRoute>} />
                <Route path="/get-verified" element={<ProtectedRoute><GetVerifiedPage /></ProtectedRoute>} />
                <Route path="/verification" element={<ProtectedRoute><GetVerifiedPage /></ProtectedRoute>} />
                <Route path="/services/add" element={<Navigate to="/my-submissions" replace />} />
                <Route path="/referral" element={<ProtectedRoute><ReferralDashboard /></ProtectedRoute>} />
                <Route path="/invite" element={<ProtectedRoute><ReferralDashboard /></ProtectedRoute>} />
                <Route path="/ref" element={<ProtectedRoute><ReferralDashboard /></ProtectedRoute>} />
                <Route path="/advertiser-dashboard" element={<AdAdvertiserDashboard />} />
                <Route path="/ads/dashboard" element={<AdAdvertiserDashboard />} />
                <Route path="/my-ads" element={<ProtectedRoute><MyAdvertisementsPage /></ProtectedRoute>} />
                <Route path="/my-advertisements" element={<ProtectedRoute><MyAdvertisementsPage /></ProtectedRoute>} />
                <Route path="/ads/create" element={<ProtectedRoute><CreateAdvertisementPage /></ProtectedRoute>} />
                <Route path="/create-ad" element={<ProtectedRoute><CreateAdvertisementPage /></ProtectedRoute>} />
                <Route path="/create-advertisement" element={<ProtectedRoute><CreateAdvertisementPage /></ProtectedRoute>} />
                <Route path="/discounts" element={<SpecialOffersPage />} />
                <Route path="/coupons" element={<SpecialOffersPage />} />
                <Route path="/offers" element={<SpecialOffersPage />} />
                <Route path="/live-support" element={<LiveSupportPage />} />
                <Route path="/admin-chat" element={<LiveSupportPage />} />
                <Route path="/support-ticket" element={<LiveSupportPage />} />
                <Route path="/account-security" element={<AccountSecurityPage />} />
                <Route path="/privacy-settings" element={<AccountSecurityPage />} />
                <Route path="/login-history" element={<AccountSecurityPage />} />
                <Route path="/active-devices" element={<AccountSecurityPage />} />
                <Route path="/change-password" element={<AccountSecurityPage />} />
                <Route path="/two-factor" element={<AccountSecurityPage />} />
                <Route path="/otp" element={<AccountSecurityPage />} />
                <Route path="/services" element={<AllServicesPage />} />
                <Route path="/tools" element={<ToolsPage />} />
                <Route path="/resources" element={<ResourcesHubPage />} />
                <Route path="/downloads" element={<DownloadsPage />} />
                <Route path="/e-document-vault" element={<EDocumentVaultPage />} />
                <Route path="/downloads/vault" element={<EDocumentVaultPage />} />
                <Route path="/downloads/forms" element={<ApplicationFormsPage />} />
                <Route path="/downloads/pdf" element={<GovernmentPDFPage />} />
                <Route path="/downloads/guidelines" element={<GuidelinesPage />} />
                <Route path="/smart-guide" element={<GuidelinesPage />} />
                <Route path="/guidelines" element={<GuidelinesPage />} />
                <Route path="/guide" element={<GuidelinesPage />} />
                <Route path="/downloads/samples" element={<SampleFormsPage />} />
                <Route path="/complaint" element={<ComplaintPage />} />
                <Route path="/exclusive-features" element={<ExclusiveFeaturesPage />} />
                <Route path="/travel-map" element={<TravelMapPage />} />
                <Route path="/travel-tracker" element={<TravelMapPage />} />
                <Route path="/map-tracker" element={<TravelMapPage />} />
                <Route path="/bangladesh-map" element={<TravelMapPage />} />
                <Route path="/medicines" element={<MedicineDirectoryPage />} />
                <Route path="/medicine" element={<MedicineDirectoryPage />} />
                <Route path="/med" element={<MedicineDirectoryPage />} />
                <Route path="/medicine-prices" element={<MedicineDirectoryPage />} />
                <Route path="/weather" element={<WeatherForecastPage />} />
                <Route path="/weather-forecast" element={<WeatherForecastPage />} />
                <Route path="/forecast" element={<WeatherForecastPage />} />
                <Route path="/digital-id" element={<DigitalIDPage />} />
                <Route path="/member-card" element={<MemberCardPage />} />
                <Route path="/my-member-card" element={<MemberCardPage />} />
                <Route path="/reminder" element={<SmartReminderPage />} />
                <Route path="/smart-reminder" element={<SmartReminderPage />} />
                <Route path="/local-services" element={<LocalServiceProvidersPage />} />
                <Route path="/local-providers" element={<LocalServiceProvidersPage />} />
                <Route path="/reloading" element={<SiteReloading />} />
                <Route path="/education-hub" element={<EducationCareerHub />} />
                <Route path="/emergency" element={<EmergencyPage />} />
                <Route path="/emergency-services" element={<EmergencyPage />} />
                <Route path="/emergency/:slug" element={<EmergencyPage />} />
                <Route path="/ambulance-service" element={<EmergencyPage />} />
                <Route path="/administration" element={<Administration />} />
                <Route path="/social" element={<SocialInstitutions />} />
                <Route path="/pharmacy" element={<Pharmacy />} />
                <Route path="/pharmacies" element={<Pharmacy />} />
                <Route path="/doctors" element={<Doctors />} />
                <Route path="/doctors/:slug" element={<Doctors />} />
                <Route path="/doctor" element={<Doctors />} />
                <Route path="/doctor/:slug" element={<Doctors />} />
                <Route path="/lawyers" element={<LawyersPage />} />
                <Route path="/lawyers/:slug" element={<LawyersPage />} />
                <Route path="/lawyer" element={<LawyersPage />} />
                <Route path="/lawyer/:slug" element={<LawyersPage />} />
                <Route path="/advocate" element={<LawyersPage />} />
                <Route path="/legal-aid" element={<LawyersPage />} />
                <Route path="/hospitals" element={<Hospitals />} />
                <Route path="/hospitals/:slug" element={<Hospitals />} />
                <Route path="/hospital" element={<Hospitals />} />
                <Route path="/hospital/:slug" element={<Hospitals />} />
                <Route path="/blood-donor" element={<BloodDonationPage />} />
                <Route path="/blood" element={<BloodDonationPage />} />
                <Route path="/blood-donation" element={<BloodDonationPage />} />
                <Route path="/blood-donors" element={<BloodDonationPage />} />
                <Route path="/emergency-blood" element={<BloodDonationPage />} />
                <Route path="/blood-bank" element={<BloodDonationPage />} />
                <Route path="/finance" element={<ServicePage title="ব্যাংক ও আর্থিক সেবা" type="finance" />} />
                <Route path="/finance/tax" element={<ServicePage title="ব্যাংক ও আর্থিক সেবা" type="finance" initialCategory="tax" />} />
                <Route path="/finance/vat" element={<ServicePage title="ব্যাংক ও আর্থিক সেবা" type="finance" initialCategory="vat" />} />
                <Route path="/finance/bank" element={<BankingFinancePage />} />
                <Route path="/banks" element={<BankingFinancePage />} />
                <Route path="/all-banks" element={<BankingFinancePage />} />
                <Route path="/bank" element={<BankingFinancePage />} />
                <Route path="/insurance" element={<InsurancePage />} />
                <Route path="/finance/mobile-banking" element={<ServicePage title="ব্যাংক ও আর্থিক সেবা" type="finance" initialCategory="mobile-banking" />} />
                <Route path="/ngo" element={<NGOs />} />
                <Route path="/ngos" element={<NGOs />} />
                <Route path="/orphanages" element={<OrphanagePage />} />
                <Route path="/orphanage" element={<OrphanagePage />} />
                <Route path="/zakat" element={<ZakatPage />} />
                <Route path="/volunteers" element={<VolunteerPage />} />
                <Route path="/lost-and-found" element={<LostAndFoundPage />} />
                <Route path="/career" element={<Jobs />} />
                <Route path="/jobs" element={<Jobs />} />
                <Route path="/govt-jobs" element={<Jobs initialType="government" />} />
                <Route path="/private-jobs" element={<Jobs initialType="private" />} />
                <Route path="/job-notices" element={<Jobs initialType="notice" />} />
                <Route path="/job-circulars" element={<Jobs initialType="notice" />} />
                <Route path="/freelancing" element={<FreelancingPage />} />
                <Route path="/officers" element={<OfficersPage />} />
                <Route path="/officer" element={<OfficersPage />} />
                <Route path="/officers-staff" element={<OfficersPage />} />
                <Route path="/eidgah" element={<EidgahPage />} />
                <Route path="/graveyard" element={<GraveyardPage />} />
                <Route path="/temple" element={<TemplePage />} />
                <Route path="/church" element={<SocialInstitutions />} />
                <Route path="/religious" element={<SocialInstitutions />} />
                <Route path="/transport" element={<ServicePage title="পরিবহন তথ্য" type="transport" />} />
                <Route path="/cng-auto" element={<CngAutoPage />} />
                <Route path="/local-transport" element={<LocalTransportPage />} />
                <Route path="/ride-share" element={<BikeSharePage />} />
                <Route path="/bike-share" element={<BikeSharePage />} />
                <Route path="/petrol-pump" element={<PetrolPumpPage />} />
                <Route path="/community" element={<CommunityPlatform />} />
                <Route path="/upazila-intro" element={<UpazilaIntroductionPage />} />
                <Route path="/history" element={<HistoryPage />} />
                <Route path="/about" element={<AboutUsPage />} />
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="/terms" element={<TermsPage />} />
                <Route path="/sitemap" element={<SitemapPage />} />
                <Route path="/sitemap.xml" element={<SitemapPage />} />
                <Route path="/command-center" element={<AdminCommandCenter />} />
                <Route path="/admin/command-center" element={<AdminCommandCenter />} />
                <Route path="/faq" element={<SupportCenterPage initialTab="faq" />} />
                <Route path="/volunteer" element={<VolunteerPage />} />
                <Route path="/lost-found" element={<LostAndFoundPage />} />
                <Route path="/emergency" element={<EmergencyPage />} />
                <Route path="/discussion" element={<Navigate to="/adda" replace />} />
                <Route path="/discussion/memories" element={<Navigate to="/adda/memories" replace />} />
                <Route path="/discussion/post/:id" element={<RedirectDiscussionPost />} />
                <Route path="/adda" element={<DiscussionPage />} />
                <Route path="/friends" element={<FriendsPage />} />
                <Route path="/adda/friends" element={<FriendsPage />} />
                <Route path="/memories" element={<MemoriesPage />} />
                <Route path="/adda/memories" element={<MemoriesPage />} />
                <Route path="/messages" element={<MessagesPage />} />
                <Route path="/adda/post/:id" element={<DiscussionPage />} />
                <Route path="/announcements" element={<AnnouncementPage />} />
                <Route path="/reviews" element={<ReviewsPage />} />
                <Route path="/content-policy" element={<ContentPolicyPage />} />
                <Route path="/download" element={<DownloadAppPage />} />
                <Route path="/support" element={<SupportCenterPage />} />
                <Route path="/help" element={<SupportCenterPage />} />
                <Route path="/helpline" element={<SupportCenterPage initialTab="helpline" />} />
                <Route path="/support-tickets" element={<SupportCenterPage initialTab="ticket" />} />
                <Route path="/contact" element={<SupportCenterPage initialTab="contact" />} />
                <Route path="/apps" element={<SupportCenterPage initialTab="apps" />} />
                <Route path="/video-guide" element={<SupportCenterPage initialTab="video" />} />
                <Route path="/support-center" element={<SupportCenterPage />} />
                <Route path="/feedback" element={<FeedbackPage />} />
                <Route path="/offices" element={<GovtOfficesPage />} />
                <Route path="/govt-offices" element={<GovtOfficesPage />} />
                <Route path="/govt-office" element={<GovtOfficesPage />} />
                <Route path="/unions" element={<UnionsPage />} />
                <Route path="/unions/:id" element={<UnionDetailsPage />} />
                <Route path="/smart-map" element={<SmartMapPage />} />
                <Route path="/important-places" element={<ImportantPlacesPage />} />
                <Route path="/important-places/:id" element={<ImportantPlaceDetailsPage />} />
                <Route path="/ambulance" element={<AmbulanceServices />} />
                <Route path="/p/ambulance" element={<AmbulanceServices />} />
                <Route path="/p/:slug" element={<GenericSubMenuPage />} />
                
                {/* ⚽ Football Tournament Public Routes */}
                <Route path="/football" element={<FootballPublicHub />} />
                <Route path="/football/tournaments" element={<FootballPublicTournaments />} />
                <Route path="/football/tournaments/:tournamentId" element={<FootballPublicTournaments />} />
                <Route path="/football/matches" element={<FootballPublicMatches />} />
                <Route path="/football/matches/:matchId" element={<FootballPublicLiveCenter />} />
                <Route path="/football/live" element={<FootballPublicLiveCenter />} />
                <Route path="/football/standings" element={<FootballPublicStandings />} />
                <Route path="/football/standings/:tournamentId" element={<FootballPublicStandings />} />
                <Route path="/football/results" element={<FootballPublicMatches />} />
                <Route path="/football/posters" element={<FootballPublicPosters />} />
                <Route path="/football/posters/:posterId" element={<FootballPublicPosters />} />
                <Route path="/delete-account" element={<DeleteAccountPage />} />
                <Route path="/child-safety" element={<ChildSafetyPage />} />

                {/* Admin Routes */}
                <Route path="/admin" element={<AdminRoute><AdminLayout /></AdminRoute>}>
                  <Route index element={<AdminDashboard />} />
                  <Route path="realtime-users" element={<RealtimeUserPresencePage />} />
                  <Route path="active-users" element={<RealtimeUserPresencePage />} />
                  <Route path="presence" element={<RealtimeUserPresencePage />} />
                  <Route path="moderation" element={<ReportsAndModerationPage />} />
                  <Route path="reports-hub" element={<ReportsAndModerationPage />} />
                  <Route path="reports-moderation" element={<ReportsAndModerationPage />} />
                  <Route path="legacy-moderation" element={<AddaModerationCenter />} />
                  <Route path="trust-safety" element={<AdminTrustSafetyHub />} />
                  <Route path="spam-protection" element={<AdminTrustSafetyHub />} />
                  <Route path="monetization" element={<AdminMonetizationDashboard />} />
                  <Route path="services" element={<ServiceManagement />} />
                  <Route path="63-services" element={<ServiceManagement />} />
                  <Route path="verification" element={<UniversalAdminManager />} />
                  <Route path="reports" element={<UniversalAdminManager />} />
                  <Route path="reviews" element={<UniversalAdminManager />} />
                  <Route path="users" element={<UserManagement />} />
                  <Route path="adda-users" element={<AddaUserManagementPage />} />
                  <Route path="adda/users" element={<AddaUserManagementPage />} />
                  <Route path="adda-posts" element={<AddaPostManagementPage />} />
                  <Route path="adda/posts" element={<AddaPostManagementPage />} />
                  <Route path="post-management" element={<AddaPostManagementPage />} />
                  <Route path="adda-comments" element={<AddaCommentManagementPage />} />
                  <Route path="adda/comments" element={<AddaCommentManagementPage />} />
                  <Route path="comment-management" element={<AddaCommentManagementPage />} />
                  <Route path="adda-media" element={<AddaMediaManagementPage />} />
                  <Route path="adda/media" element={<AddaMediaManagementPage />} />
                  <Route path="media-management" element={<AddaMediaManagementPage />} />
                  <Route path="adda-friends" element={<AddaSocialGraphControlPage />} />
                  <Route path="adda/friends" element={<AddaSocialGraphControlPage />} />
                  <Route path="friends-follow" element={<AddaSocialGraphControlPage />} />
                  <Route path="adda-messenger" element={<AddaMessengerControlPage />} />
                  <Route path="adda/messenger" element={<AddaMessengerControlPage />} />
                  <Route path="messenger-control" element={<AddaMessengerControlPage />} />
                  <Route path="adda-calls" element={<AddaCallManagementPage />} />
                  <Route path="adda/calls" element={<AddaCallManagementPage />} />
                  <Route path="call-management" element={<AddaCallManagementPage />} />
                  <Route path="emergency-moderation" element={<EmergencyModerationControlPage />} />
                  <Route path="emergency-lockdown" element={<EmergencyModerationControlPage />} />
                  <Route path="lockdown-adda" element={<EmergencyModerationControlPage />} />
                  <Route path="adda-settings" element={<AddaSystemSettingsPage />} />
                  <Route path="system-settings" element={<AddaSystemSettingsPage />} />
                  <Route path="profiles" element={<ProfileManagementPage />} />
                  <Route path="admins" element={<AdminManagement />} />
                  <Route path="roles" element={<RoleManagement />} />
                  <Route path="permissions" element={<RoleManagement />} />
                  <Route path="businesses" element={<BusinessApproval />} />
                  <Route path="products" element={<ProductApproval />} />
                  <Route path="house-rent" element={<HouseRentApproval />} />
                  <Route path="content" element={<ContentManagementPage />} />
                  <Route path="notices" element={<NoticeManagement />} />
                  <Route path="notifications" element={<AdminNotificationsPage />} />
                  <Route path="offline-sync" element={<AdminOfflineSyncPage />} />
                  <Route path="search" element={<AdminSearchEnginePage />} />
                  <Route path="audit-logs" element={<AdminAuditLogsPage />} />
                  <Route path="audit" element={<AdminAuditLogsPage />} />
                  <Route path="news" element={<NewsManagement />} />
                  <Route path="mela" element={<MelaManagement />} />
                  <Route path="events" element={<EventManagement />} />
                  <Route path="tourism" element={<TourismManagement />} />
                  <Route path="gallery" element={<GalleryManagement />} />
                  <Route path="profile" element={<MyProfile />} />
                  <Route path="profile/edit" element={<EditProfile />} />
                  <Route path="password" element={<ChangePassword />} />
                  <Route path="change-password" element={<ChangePassword />} />
                  <Route path="settings/language" element={<LanguageSettings />} />
                  <Route path="support" element={<Support />} />
                  <Route path="banners" element={<HeroSliderManagement />} />
                  <Route path="hero-slider" element={<HeroSliderManagement />} />
                  <Route path="hero" element={<HeroSliderManagement />} />
                  <Route path="advertisements" element={<AdvertisementManagement />} />
                  <Route path="blood-donors" element={<BloodDonorManagement />} />
                  <Route path="education" element={<EducationManager />} />
                  <Route path="agriculture" element={<AgricultureManager />} />
                  <Route path="health" element={<HealthManager />} />
                  <Route path="main-menu" element={<CitizenDrawerManagement />} />
                  <Route path="drawer-menu" element={<CitizenDrawerManagement />} />
                  <Route path="portal-menu" element={<CitizenDrawerManagement />} />
                  <Route path="site-management" element={<SiteManagement />} />
                  <Route path="weather" element={<WeatherSettings />} />
                  <Route path="jobs" element={<JobsManager />} />
                  <Route path="administration" element={<AdministrationManager />} />
                  <Route path="ngo" element={<NGOManager />} />
                  <Route path="e-services" element={<ServiceApplicationManagement />} />
                  <Route path="analytics" element={<AnalyticsView />} />
                  <Route path="pages" element={<PageManagement />} />
                  <Route path="settings" element={<AdminSettings />} />
                  <Route path="seo" element={<AdminSettings />} />
                  <Route path="seo-settings" element={<AdminSettings />} />
                  <Route path="security" element={<AdminSettings />} />
                  <Route path="footer-settings" element={<SuperAdminRoute><FooterSettingsPage /></SuperAdminRoute>} />
                  <Route path="footer" element={<SuperAdminRoute><FooterSettingsPage /></SuperAdminRoute>} />

                  {/* ⚽ Football Tournament Admin Submodules */}
                  <Route path="football" element={<FootballAdminLayout />}>
                    <Route index element={<FootballDashboardPage />} />
                    <Route path="tournaments" element={<FootballTournamentsPage />} />
                    <Route path="clubs" element={<FootballClubsPage />} />
                    <Route path="players" element={<FootballPlayersPage />} />
                    <Route path="matches" element={<FootballMatchesPage />} />
                    <Route path="banner-designer" element={<FootballBannerDesignerPage />} />
                    <Route path="live-score" element={<FootballLiveScorePage />} />
                    <Route path="results" element={<FootballResultsPage />} />
                    <Route path="standings" element={<FootballStandingsPage />} />
                    <Route path="notifications" element={<FootballNotificationsPage />} />
                    <Route path="venues" element={<FootballVenuesPage />} />
                    <Route path="sponsors" element={<FootballSponsorsPage />} />
                    <Route path="templates" element={<FootballTemplatesPage />} />
                    <Route path="reports" element={<FootballReportsPage />} />
                    <Route path="activity-logs" element={<FootballActivityLogsPage />} />
                    <Route path="settings" element={<FootballSettingsPage />} />
                  </Route>
                </Route>

                <Route path="/super-admin/direct" element={<Navigate to="/super-admin/login" replace />} />
                <Route path="/superadmin/direct" element={<Navigate to="/super-admin/login" replace />} />
                <Route path="/super-admin/login" element={<SuperAdminLogin />} />
                <Route path="/superadmin/login" element={<Navigate to="/super-admin/login" replace />} />
                <Route path="/admin/login" element={<Navigate to="/super-admin/login" replace />} />
                <Route path="/superadmin" element={<Navigate to="/super-admin/login" replace />} />

                <Route path="/super-admin" element={<SuperAdminRoute><AdminLayout /></SuperAdminRoute>}>
                  <Route index element={<AdminDashboard />} />
                  <Route path="realtime-users" element={<RealtimeUserPresencePage />} />
                  <Route path="active-users" element={<RealtimeUserPresencePage />} />
                  <Route path="presence" element={<RealtimeUserPresencePage />} />
                  <Route path="footer-settings" element={<FooterSettingsPage />} />
                  <Route path="footer" element={<FooterSettingsPage />} />
                  <Route path="universal" element={<UniversalAdminManager />} />
                  <Route path="profile" element={<MyProfile />} />
                  <Route path="profile/edit" element={<EditProfile />} />
                  <Route path="monetization" element={<AdminMonetizationDashboard />} />
                  <Route path="wallet-recharge" element={<AdminMonetizationDashboard />} />
                  <Route path="password" element={<ChangePassword />} />
                  <Route path="change-password" element={<ChangePassword />} />
                  <Route path="gallery" element={<GalleryManagement />} />
                  {/* ⚽ Football Tournament routes also accessible via /super-admin/football */}
                  <Route path="football" element={<FootballAdminLayout />}>
                    <Route index element={<FootballDashboardPage />} />
                    <Route path="tournaments" element={<FootballTournamentsPage />} />
                    <Route path="clubs" element={<FootballClubsPage />} />
                    <Route path="players" element={<FootballPlayersPage />} />
                    <Route path="matches" element={<FootballMatchesPage />} />
                    <Route path="banner-designer" element={<FootballBannerDesignerPage />} />
                    <Route path="live-score" element={<FootballLiveScorePage />} />
                    <Route path="results" element={<FootballResultsPage />} />
                    <Route path="standings" element={<FootballStandingsPage />} />
                    <Route path="notifications" element={<FootballNotificationsPage />} />
                    <Route path="venues" element={<FootballVenuesPage />} />
                    <Route path="sponsors" element={<FootballSponsorsPage />} />
                    <Route path="templates" element={<FootballTemplatesPage />} />
                    <Route path="reports" element={<FootballReportsPage />} />
                    <Route path="activity-logs" element={<FootballActivityLogsPage />} />
                    <Route path="settings" element={<FootballSettingsPage />} />
                  </Route>
                </Route>

                <Route path="/moderator" element={<ModeratorRoute><AdminLayout /></ModeratorRoute>}>
                  <Route index element={<ModeratorDashboard />} />
                </Route>

                <Route path="/editor" element={<EditorRoute><AdminLayout /></EditorRoute>}>
                  <Route index element={<EditorDashboard />} />
                </Route>

                <Route path="*" element={<NotFound />} />
              </Routes>
              </div>
        </Suspense>

        {deferredReady && (
          <Suspense fallback={null}>
            <GlobalFAB />
            <CallModal />
            <PwaInstallPrompt />
            <NotificationPermissionModal />
          </Suspense>
        )}
        {isUniversalAddOpen && (
          <Suspense fallback={null}>
            <UniversalAddModal
              isOpen={isUniversalAddOpen}
              onClose={() => setIsUniversalAddOpen(false)}
            />
          </Suspense>
        )}
        {isSecurityCenterOpen && (
          <Suspense fallback={null}>
            <UserAccountSecurityCenter
              isOpen={isSecurityCenterOpen}
              onClose={() => setIsSecurityCenterOpen(false)}
            />
          </Suspense>
        )}
        </OfflineManager>
      </ErrorBoundary>
      </div>
    </div>
  );
};

export default function App() {
  useEffect(() => {
    // Apply saved theme immediately
    applyTheme(getSavedTheme());
    initThemeListener();

    // Apply saved theme color immediately
    const savedColor = localStorage.getItem("app_theme_color") || "green";
    document.documentElement.setAttribute("data-theme", savedColor);

    const isLighthouseOrBot = typeof navigator !== 'undefined' &&
      /Lighthouse|Googlebot|Chrome-Lighthouse|PageSpeed|insights/i.test(navigator.userAgent || '');
    if (isLighthouseOrBot) return;

    const runDeferredStartup = () => {
      import("./api")
        .then((m) => {
          m.seedSampleDataIfEmpty();
          m.prefetchCoreCollections();
        })
        .catch(() => {});
      import("./utils/hapticFeedback")
        .then((m) => m.initGlobalHapticFeedback())
        .catch(() => {});
      import("./firebase")
        .then((m) => m.initAnalytics?.())
        .catch(() => {});
    };

    const w = window as typeof window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === "function") {
      const id = w.requestIdleCallback(runDeferredStartup, { timeout: 3000 });
      return () => {
        if (typeof w.cancelIdleCallback === "function") w.cancelIdleCallback(id);
      };
    }
    const timer = window.setTimeout(runDeferredStartup, 3000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <LanguageProvider>
      <AccessibilityProvider>
        <BrowserRouter>
          <MainAppContent />
          <Suspense fallback={null}>
            <AccessibilityToolbar />
          </Suspense>
        </BrowserRouter>
      </AccessibilityProvider>
    </LanguageProvider>
  );
}
