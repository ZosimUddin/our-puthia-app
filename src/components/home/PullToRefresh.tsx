import React, { useState, useEffect, useRef } from "react";
import { RefreshCw, Check } from "lucide-react";

interface PullToRefreshProps {
  onRefresh: () => Promise<void>;
  children: React.ReactNode;
}

const PullToRefresh: React.FC<PullToRefreshProps> = ({ onRefresh, children }) => {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [showSuccess, setShowSuccess] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const startY = useRef(0);
  const isMounted = useRef(false);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY === 0) {
      startY.current = e.touches[0].pageY;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (window.scrollY === 0 && !isRefreshing && !showSuccess) {
      const currentY = e.touches[0].pageY;
      const distance = Math.max(0, currentY - startY.current);
      
      // Add resistance
      const dampedDistance = Math.pow(distance, 0.85) * 2;
      
      if (distance > 0 && dampedDistance < 180) {
        setPullDistance(dampedDistance);
        setOffsetY(dampedDistance / 1.5);
      }
    }
  };

  const handleTouchEnd = async () => {
    if (pullDistance > 80 && !isRefreshing && !showSuccess) {
      setIsRefreshing(true);
      setOffsetY(70);
      
      try {
        await onRefresh();
        if (isMounted.current) {
          setShowSuccess(true);
          setTimeout(() => {
            if (isMounted.current) {
              setShowSuccess(false);
              setPullDistance(0);
              setOffsetY(0);
            }
          }, 1000);
        }
      } catch (error) {
        if (isMounted.current) {
          setPullDistance(0);
          setOffsetY(0);
        }
      } finally {
        if (isMounted.current) {
          setIsRefreshing(false);
        }
      }
    } else {
      setPullDistance(0);
      setOffsetY(0);
    }
  };

  return (
    <div 
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="relative"
    >
      <div 
        className="absolute top-0 left-0 w-full overflow-hidden flex items-end justify-center pointer-events-none z-50 px-4"
        style={{ height: Math.max(pullDistance, 100), top: -100 }}
      >
        {pullDistance > 20 && (
          <div className="bg-white p-3 rounded-[24px] shadow-sm border border-slate-100 flex items-center justify-center mb-6 transition-all duration-200">
            {showSuccess ? (
              <div className="text-emerald-500">
                <Check size={24} strokeWidth={3} />
              </div>
            ) : (
              <div
                className={`text-slate-800 ${isRefreshing ? "animate-spin" : ""}`}
                style={isRefreshing ? undefined : { transform: `rotate(${pullDistance * 3}deg)` }}
              >
                <RefreshCw size={24} strokeWidth={2.5} />
              </div>
            )}
          </div>
        )}
      </div>

      <div
        className="transition-transform duration-200 ease-out"
        style={offsetY > 0 ? { transform: `translateY(${offsetY}px)` } : undefined}
      >
        {children}
      </div>
    </div>
  );
};

export default PullToRefresh;
