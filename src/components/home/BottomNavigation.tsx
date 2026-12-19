import React, { useState, useEffect, useRef, useCallback } from "react";
import { Home, LayoutGrid, MessagesSquare, Newspaper, User, ArrowLeft } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { db } from "../../firebase";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import { getCleanAvatar, getUserInitial } from "../../utils/avatarUtils";

interface BottomNavProps {
  activeTab?: string;
  onTabChange?: (tab: string) => void;
}

const BottomNavigation: React.FC<BottomNavProps> = ({
  activeTab: initialActiveTab = "home",
  onTabChange = () => {},
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, userProfile } = useAuth();
  const [unreadMsgCount, setUnreadMsgCount] = useState(0);
  const [avatarErr, setAvatarErr] = useState(false);

  const cleanAvatar = getCleanAvatar(userProfile, user);
  const userInitial = getUserInitial(userProfile, user, 'আ');

  useEffect(() => {
    setAvatarErr(false);
  }, [cleanAvatar, userProfile?.photoURL, user?.photoURL]);

  const toBengaliNumber = (num: number | string): string => {
    if (num === null || num === undefined) return '';
    const bengaliDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
    return num
      .toString()
      .replace(/[0-9]/g, (digit) => bengaliDigits[parseInt(digit, 10)]);
  };

  // Real-time unread messages count
  useEffect(() => {
    if (!user) {
      setUnreadMsgCount(0);
      return;
    }

    let unreadFromChats = 0;
    let unreadFromConversations = 0;
    let unreadFromNotifications = 0;

    const updateTotal = () => {
      setUnreadMsgCount(unreadFromChats + unreadFromConversations + unreadFromNotifications);
    };

    // 1. Listen to 'chats' collection
    let unsub1 = () => {};
    try {
      const q1 = query(
        collection(db, 'chats'),
        where('participants', 'array-contains', user.uid)
      );
      unsub1 = onSnapshot(q1, (snapshot) => {
        let total = 0;
        snapshot.docs.forEach(d => {
          const data = d.data();
          if (data.unreadCount) {
            if (typeof data.unreadCount === 'object') {
              total += Number(data.unreadCount[user.uid] || data.unreadCount['guest_or_user'] || 0);
            } else if (typeof data.unreadCount === 'number' && data.lastSenderId !== user.uid) {
              total += data.unreadCount;
            }
          } else if (data.unread && typeof data.unread === 'object') {
            total += Number(data.unread[user.uid] || 0);
          }
        });
        unreadFromChats = total;
        updateTotal();
      }, () => {});
    } catch (e) {
      console.warn("Unread chats error", e);
    }

    // 2. Listen to 'conversations' collection
    let unsub2 = () => {};
    try {
      const q2 = query(
        collection(db, 'conversations'),
        where('participants', 'array-contains', user.uid)
      );
      unsub2 = onSnapshot(q2, (snapshot) => {
        let total = 0;
        snapshot.docs.forEach(d => {
          const data = d.data();
          if (data.unreadCount) {
            if (typeof data.unreadCount === 'object') {
              total += Number(data.unreadCount[user.uid] || data.unreadCount['guest_or_user'] || 0);
            } else if (typeof data.unreadCount === 'number' && data.lastSenderId !== user.uid) {
              total += data.unreadCount;
            }
          } else if (data.unread && typeof data.unread === 'object') {
            total += Number(data.unread[user.uid] || 0);
          }
        });
        unreadFromConversations = total;
        updateTotal();
      }, () => {});
    } catch (e) {
      console.warn("Unread conversations error", e);
    }

    // 3. Listen to message-type notifications if any
    let unsub3 = () => {};
    try {
      const q3 = query(
        collection(db, 'notifications'),
        where('recipientId', '==', user.uid),
        where('read', '==', false)
      );
      unsub3 = onSnapshot(q3, (snapshot) => {
        let count = 0;
        snapshot.docs.forEach(d => {
          const data = d.data();
          if (['message', 'chat', 'chat_message', 'direct_message'].includes(data.type)) {
            count++;
          }
        });
        unreadFromNotifications = count;
        updateTotal();
      }, () => {});
    } catch (e) {
      console.warn("Unread msg notifs error", e);
    }

    return () => {
      unsub1();
      unsub2();
      unsub3();
    };
  }, [user]);

  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressActive = useRef(false);

  const startLongPress = useCallback(() => {
    isLongPressActive.current = false;
    timerRef.current = setTimeout(() => {
      window.dispatchEvent(new CustomEvent('open-role-switcher'));
      isLongPressActive.current = true;
    }, 600);
  }, []);

  const endLongPress = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    if (isLongPressActive.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const getActiveTab = () => {
    if (location.pathname === "/") return "home";
    if (location.pathname === "/news" || location.pathname === "/news-portals" || location.pathname === "/notice") return "news";
    if (location.pathname === "/services") return "services";
    if (location.pathname === "/discussion" || location.pathname === "/adda" || location.pathname.startsWith("/adda/")) return "adda";
    if (location.pathname === "/dashboard" || location.pathname === "/profile") return "profile";
    return initialActiveTab;
  };

  const activeTab = getActiveTab();

  const handleTabClick = (id: string) => {
    if (onTabChange) onTabChange(id);
    
    switch (id) {
      case "home":
        navigate("/");
        break;
      case "services":
        navigate("/services");
        break;
      case "adda":
        navigate("/adda");
        break;
      case "news":
      case "notices":
        navigate("/news");
        break;
      case "profile":
        if (user) {
          navigate("/dashboard");
        } else {
          navigate("/login");
          window.dispatchEvent(new CustomEvent('open-auth-modal'));
        }
        break;
      default:
        break;
    }
  };

  interface NavItem {
    id: string;
    label: string;
    icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
    isAction?: boolean;
    badge?: number;
  }

  const navItems: NavItem[] = [
    { id: "home", label: "হোম", icon: Home },
    { id: "services", label: "সেবা সমূহ", icon: LayoutGrid },
    { id: "adda", label: "আড্ডা", icon: MessagesSquare, isAction: true },
    { id: "news", label: "খবর", icon: Newspaper },
    { id: "profile", label: "প্রোফাইল", icon: User },
  ];

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 w-full h-[66px] pb-[env(safe-area-inset-bottom,0px)] z-[60] bg-white border-t border-slate-200/80 px-2 flex items-center justify-between shadow-[0_-4px_20px_rgba(0,0,0,0.06)] md:hidden"
      id="bottom-navigation-bar"
      aria-label="প্রধান নেভিগেশন"
    >
      <div className="flex-1 flex items-center justify-around h-full max-w-lg mx-auto">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          const Icon = item.icon;

          if (item.isAction) {
            return (
              <button
                key={item.id}
                onClick={() => handleTabClick(item.id)}
                className="flex-1 flex flex-col items-center justify-center h-full relative cursor-pointer select-none focus:outline-none min-h-[48px]"
                aria-label="আড্ডা"
              >
                <div className={`w-12 h-12 -mt-4 rounded-full ${isActive ? 'bg-[#00523c] ring-4 ring-emerald-200' : 'bg-[#006a4e] hover:bg-[#00543e]'} text-white flex items-center justify-center shadow-lg shadow-emerald-900/30 border-2 border-white active:scale-95 transition-all relative`}>
                  <MessagesSquare size={22} strokeWidth={2.3} className="text-white" />
                  {unreadMsgCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-4.5 px-1 bg-red-600 text-white text-[10px] font-black rounded-full flex items-center justify-center border-2 border-white shadow-xs leading-none">
                      {toBengaliNumber(unreadMsgCount > 99 ? '99+' : unreadMsgCount)}
                    </span>
                  )}
                </div>
                <span className={`text-[10px] ${isActive ? 'text-[#006a4e] font-black' : 'font-black text-slate-700'} mt-1 tracking-tight`}>
                  {item.label}
                </span>
              </button>
            );
          }

          return (
            <button
              key={item.id}
              onClick={() => handleTabClick(item.id)}
              className="flex-1 flex flex-col items-center justify-center gap-0.5 h-full px-1 cursor-pointer focus:outline-none select-none min-h-[48px] active:scale-95 transition-transform"
              aria-label={item.label}
              aria-current={isActive ? "page" : undefined}
            >
              <div
                className={`w-9 h-9 flex items-center justify-center rounded-full transition-colors duration-150 relative ${
                  isActive
                    ? "bg-emerald-100 text-[#006a4e]"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                {item.id === "profile" && user ? (
                  <div
                    className={`w-7 h-7 rounded-full overflow-hidden flex items-center justify-center transition-all ${
                      isActive
                        ? "ring-2 ring-[#006a4e] ring-offset-1 shadow-sm"
                        : "border border-emerald-600/30 shadow-xs"
                    }`}
                  >
                    {cleanAvatar && !avatarErr ? (
                      <img
                        key={cleanAvatar}
                        src={cleanAvatar}
                        alt="Profile"
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarErr(true)}
                      />
                    ) : (
                      <div className="w-full h-full bg-[#006a4e] text-white flex items-center justify-center font-black text-xs select-none">
                        {userInitial}
                      </div>
                    )}
                  </div>
                ) : (
                  <Icon size={20} strokeWidth={isActive ? 2.5 : 2} />
                )}
                
                {/* Notification Badge */}
                {item.badge && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-red-600 text-white text-[9px] font-black rounded-full flex items-center justify-center border-2 border-white shadow-xs">
                    {item.badge}
                  </span>
                )}
              </div>
              
              <span className={`text-[10px] tracking-tight truncate max-w-[64px] text-center ${isActive ? "text-[#006a4e] font-black" : "text-slate-600 font-bold"}`}>
                {item.label}
              </span>

              {isActive && (
                <div className="w-4 h-0.5 bg-[#006a4e] rounded-full mt-0.5" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default BottomNavigation;
