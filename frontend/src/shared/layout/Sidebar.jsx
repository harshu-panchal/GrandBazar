import React, { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "@core/context/AuthContext";
import { useSettings } from "@core/context/SettingsContext";
import { cn } from "@/lib/utils";
import { HiChevronDown } from "react-icons/hi2";
import { motion, AnimatePresence } from "framer-motion";
import { X, LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { StoreSwitcherSidebar } from "@/modules/seller/components/StoreSwitcher";

const colorMap = {
  indigo:
    "text-brand-600 bg-brand-50 border-brand-100 group-hover:bg-brand-100/50",
  rose: "text-rose-600 bg-rose-50 border-rose-100 group-hover:bg-rose-100/50",
  amber:
    "text-amber-600 bg-amber-50 border-amber-100 group-hover:bg-amber-100/50",
  blue: "text-brand-600 bg-brand-50 border-brand-100 group-hover:bg-brand-100/50",
  emerald:
    "text-brand-600 bg-brand-50 border-brand-100 group-hover:bg-brand-100/50",
  violet:
    "text-violet-600 bg-violet-50 border-violet-100 group-hover:bg-violet-100/50",
  cyan: "text-brand-600 bg-brand-50 border-brand-100 group-hover:bg-brand-100/50",
  orange:
    "text-orange-600 bg-orange-50 border-orange-100 group-hover:bg-orange-100/50",
  green:
    "text-brand-600 bg-brand-50 border-brand-100 group-hover:bg-brand-100/50",
  sky: "text-brand-600 bg-brand-50 border-brand-100 group-hover:bg-brand-100/50",
  pink: "text-pink-600 bg-pink-50 border-pink-100 group-hover:bg-pink-100/50",
  fuchsia:
    "text-fuchsia-600 bg-fuchsia-50 border-fuchsia-100 group-hover:bg-fuchsia-100/50",
  red: "text-red-600 bg-red-50 border-red-100 group-hover:bg-red-100/50",
  slate:
    "text-slate-600 bg-slate-50 border-slate-100 group-hover:bg-slate-100/50",
  dark: "text-gray-800 bg-gray-100 border-gray-200 group-hover:bg-gray-200/50",
};

const SidebarItem = ({
  item,
  isOpen,
  onToggle,
  isHovered,
  onMouseEnter,
  onMouseLeave,
}) => {
  const { role } = useAuth();
  const location = useLocation();
  const isLightTheme =
    role === "admin" ||
    role === "seller" ||
    location.pathname.startsWith("/admin") ||
    location.pathname.startsWith("/seller");
  const badgeCount = Number(item?.badgeCount || 0);
  const badgeLabel = badgeCount > 99 ? "99+" : String(badgeCount);

  const hasChildren = item.children && item.children.length > 0;
  const isChildActive =
    hasChildren &&
    item.children.some((child) => location.pathname === child.path);

  if (hasChildren) {
    return (
      <div className="space-y-1">
        <button
          onClick={onToggle}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          className={cn(
            "w-full flex items-center justify-between rounded-lg px-3 pr-12 py-2.5 transition-all duration-300 group relative overflow-hidden",
            isChildActive || isOpen
              ? isLightTheme
                ? "bg-primary/10 text-primary ring-1 ring-primary/10"
                : "bg-white/10 text-white ring-1 ring-white/10"
              : isLightTheme
                ? "text-slate-500 hover:text-slate-900"
                : "text-gray-400 hover:text-white",
          )}>
          <AnimatePresence>
            {isHovered && (
              <motion.div
                layoutId="hover-highlight"
                className={cn(
                  "absolute inset-0 rounded-lg -z-10",
                  isLightTheme ? "bg-slate-100" : "bg-white/5"
                )}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{
                  type: "spring",
                  stiffness: 400,
                  damping: 30,
                }}
              />
            )}
          </AnimatePresence>

          <div className="flex items-center space-x-2.5 z-10">
            <div
              className={cn(
                "p-1.5 rounded-lg transition-all duration-500 shadow-lg",
                isChildActive || isOpen
                  ? "bg-primary text-primary-foreground ring-2 ring-primary/20"
                  : isLightTheme
                    ? "bg-slate-50 text-slate-400 group-hover:bg-slate-100 group-hover:text-slate-650"
                    : "bg-white/5 text-gray-500 group-hover:bg-white/10 group-hover:text-gray-300",
              )}>
              {item.icon && <item.icon className="h-4 w-4" />}
            </div>
            <span
              className={cn(
                "text-xs tracking-tight transition-all duration-300",
                isChildActive || isOpen ? "font-bold" : "font-semibold",
              )}>
              {item.label}
            </span>
          </div>
          {badgeCount > 0 && !isOpen && (
            <span className={cn(
              "pointer-events-none absolute top-2 right-3 min-w-5 h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center shadow-lg shadow-rose-500/30 ring-2",
              isLightTheme ? "ring-white" : "ring-[#0a0c10]"
            )}>
              {badgeLabel}
            </span>
          )}
          <div
            className={cn(
              "transition-all duration-300 z-10",
              isOpen
                ? "rotate-180 text-primary"
                : isLightTheme
                  ? "rotate-0 text-slate-400 group-hover:text-slate-600"
                  : "rotate-0 text-gray-600 group-hover:text-gray-400",
            )}>
            <HiChevronDown className="h-4 w-4" />
          </div>
        </button>
        {isOpen && (
          <div className="pl-9 pr-3 py-1 space-y-1 animate-in slide-in-from-top-2 fade-in duration-500">
            {item.children.map((child) => {
              const badgePath = item?.badgePath || "/admin/support-tickets";
              // A child carrying its own badgeCount shows that, so siblings
              // with separate backlogs can each badge their own number
              // instead of one of them borrowing the parent's total.
              const childBadgeCount = Number(child?.badgeCount || 0);
              const showChildBadge =
                childBadgeCount > 0
                || (badgeCount > 0 && String(child?.path || "") === badgePath);
              const childBadgeLabel =
                childBadgeCount > 0
                  ? (childBadgeCount > 99 ? "99+" : String(childBadgeCount))
                  : badgeLabel;

              return (
              <NavLink
                key={child.path}
                to={child.path}
                end={child.end !== undefined ? child.end : false}
                className={({ isActive }) =>
                  cn(
                    "block text-xs py-1.5 px-2.5 rounded-lg transition-all duration-300 relative",
                    isActive
                      ? isLightTheme
                        ? "text-primary font-bold bg-primary/5 shadow-sm ring-1 ring-primary/5"
                        : "text-white font-bold bg-white/10 shadow-sm ring-1 ring-white/5"
                      : isLightTheme
                        ? "text-slate-500 hover:text-slate-900 hover:bg-slate-50"
                        : "text-gray-500 hover:text-gray-300 hover:bg-white/5",
                    showChildBadge && "pr-9",
                  )
                }>
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <div className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-3 rounded-full bg-primary shadow-[0_0_10px_rgba(var(--primary),0.5)]" />
                    )}
                    {child.label}
                    {showChildBadge && (
                      <span className={cn(
                        "pointer-events-none absolute top-1 right-2 min-w-5 h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center shadow-lg shadow-rose-500/30 ring-2",
                        isLightTheme ? "ring-white" : "ring-[#0a0c10]"
                      )}>
                        {childBadgeLabel}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <NavLink
      to={item.path}
      end={item.end !== undefined ? item.end : false}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={({ isActive }) =>
        cn(
          "flex items-center space-x-2.5 rounded-lg px-3 py-2.5 transition-all duration-300 group relative overflow-hidden",
          isActive
            ? "bg-primary text-primary-foreground"
            : isLightTheme
              ? "text-slate-500 hover:text-slate-900"
              : "text-gray-400 hover:text-white",
        )
      }>
      {({ isActive }) => (
        <>
          <AnimatePresence>
            {isHovered && !isActive && (
              <motion.div
                layoutId="hover-highlight"
                className={cn(
                  "absolute inset-0 rounded-lg -z-10",
                  isLightTheme ? "bg-slate-100" : "bg-white/5"
                )}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{
                  type: "spring",
                  stiffness: 400,
                  damping: 30,
                }}
              />
            )}
          </AnimatePresence>

          <div
            className={cn(
              "p-1.5 rounded-lg transition-all duration-500 shadow-md z-10",
              isActive
                ? "bg-white/20 text-white"
                : isLightTheme
                  ? "bg-slate-50 text-slate-400 group-hover:bg-slate-100 group-hover:text-slate-650"
                  : "bg-white/5 text-gray-500 group-hover:bg-white/10 group-hover:text-gray-300",
            )}>
            {item.icon && <item.icon className="h-4 w-4" />}
          </div>
          <span
            className={cn(
              "text-xs tracking-tight transition-all duration-300 z-10",
              isActive ? "font-bold" : "font-semibold",
            )}>
            {item.label}
          </span>
          {badgeCount > 0 && (
            <span className={cn(
              "pointer-events-none absolute top-2 right-3 min-w-5 h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center shadow-lg shadow-rose-500/30 ring-2 z-10",
              isLightTheme ? "ring-white" : "ring-[#0a0c10]"
            )}>
              {badgeLabel}
            </span>
          )}
          {isActive && (
            <div className="absolute right-0 top-0 bottom-0 w-1 bg-white/30 rounded-l-full animate-in slide-in-from-right-1" />
          )}
        </>
      )}
    </NavLink>
  );
};

const SidebarContent = ({ items, title, onClose, openMenu, handleToggle, hoveredIdx, setHoveredIdx }) => {
  const [showLogoutConfirm, setShowLogoutConfirm] = React.useState(false);
  const { settings } = useSettings();
  const appName = settings?.appName || 'App';
  const { role, logout } = useAuth();
  const location = useLocation();
  const isLightTheme =
    role === "admin" ||
    role === "seller" ||
    location.pathname.startsWith("/admin") ||
    location.pathname.startsWith("/seller");

  return (
    <div
      data-lenis-prevent
      data-lenis-prevent-wheel
      data-lenis-prevent-touch
      className="flex flex-col h-full min-h-0 overscroll-contain"
      style={{ overscrollBehavior: 'contain' }}
    >
      <div className={cn(
        "flex-shrink-0 flex h-16 items-center justify-between px-5 border-b z-10",
        isLightTheme
          ? "border-slate-100 bg-gradient-to-b from-slate-50/50 to-transparent"
          : "border-white/5 bg-gradient-to-b from-white/[0.02] to-transparent"
      )}>
        <div className="flex items-center space-x-2.5">
          {settings?.logoUrl ? (
            <div className={cn(
              "h-10 w-[7.5rem] rounded-xl overflow-hidden shadow-sm transition-all duration-500 ease-out flex items-center justify-center p-1",
              isLightTheme ? "ring-1 ring-slate-200 bg-white" : "ring-1 ring-white/10 bg-white/5"
            )}>
              <img src={settings.logoUrl} alt={appName} className="h-full w-full object-contain" />
            </div>
          ) : (
            <div className="h-9 w-9 rounded-xl bg-primary flex items-center justify-center text-white shadow-sm transform -rotate-6 hover:rotate-0 transition-all duration-500 ease-out">
              <span className="text-lg font-black italic">{appName.charAt(0)}</span>
            </div>
          )}
          <div>
            <h1 className={cn(
              "text-base font-black tracking-tight leading-none",
              isLightTheme ? "text-slate-900" : "text-white"
            )}>
              {appName}
            </h1>
            <span className="text-[9px] font-black text-primary uppercase tracking-[0.2em] mt-1 block">
              {title}
            </span>
          </div>
        </div>

        {/* Mobile Close Button */}
        <button
          onClick={onClose}
          className={cn(
            "p-2 md:hidden transition-colors",
            isLightTheme ? "text-slate-400 hover:text-slate-900" : "text-gray-500 hover:text-white"
          )}
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {role === "seller" && title?.toLowerCase().includes("seller") && (
        <div className="flex-shrink-0 pt-3">
          <StoreSwitcherSidebar />
        </div>
      )}

      <nav
        data-lenis-prevent
        data-lenis-prevent-wheel
        data-lenis-prevent-touch
        onMouseLeave={() => setHoveredIdx(null)}
        className={cn(
          "mt-4 px-3 space-y-1.5 flex-1 overflow-y-auto overscroll-contain min-h-0 pb-6 relative z-20",
          isLightTheme ? "custom-scrollbar-light" : "custom-scrollbar-dark"
        )}
        style={{ WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' }}
      >
        <p className={cn(
          "px-3 text-[9px] font-black uppercase tracking-[0.3em] mb-3",
          isLightTheme ? "text-slate-400" : "text-gray-600"
        )}>
          Core Management
        </p>
        <AnimatePresence>
          {items.map((item, idx) => (
            <SidebarItem
              key={idx}
              item={item}
              isOpen={openMenu === item.label}
              onToggle={() => handleToggle(item.label)}
              isHovered={hoveredIdx === idx}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseEnterWithClose={() => {
                setHoveredIdx(idx);
              }}
              onMouseLeave={() => { }} // Handle in nav container
            />
          ))}
        </AnimatePresence>
      </nav>

      <div className={cn(
        "p-4 border-t flex-shrink-0",
        isLightTheme
          ? "border-slate-100 bg-gradient-to-t from-slate-50/50 to-transparent"
          : "border-white/5 bg-gradient-to-t from-white/[0.02] to-transparent"
      )}>
        <div className={cn(
          "rounded-lg p-3 shadow-sm border transition-all flex items-center justify-between",
          isLightTheme
            ? "bg-slate-50 border-slate-100 hover:bg-slate-100/80 hover:border-slate-200"
            : "bg-white/5 border-white/5 hover:bg-white/[0.08] hover:border-white/10"
        )}>
          <div className="flex items-center space-x-2.5 flex-1 min-w-0 cursor-default">
            <div className="relative group shrink-0">
              {settings?.logoUrl ? (
                <div className={cn(
                  "h-9 w-[6.5rem] rounded-lg overflow-hidden border shadow-lg flex items-center justify-center p-1",
                  isLightTheme ? "border-slate-200 bg-white" : "border-white/10 bg-white/5"
                )}>
                  <img src={settings.logoUrl} alt={appName} className="h-full w-full object-contain" />
                </div>
              ) : (
                <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-primary via-brand-500 to-violet-600 flex items-center justify-center text-white font-black text-xs shadow-lg group-hover:scale-110 transition-all duration-500">
                  {appName.charAt(0)}
                </div>
              )}
              <div className={cn(
                "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full shadow-sm animate-pulse",
                isLightTheme ? "bg-emerald-500 border-2 border-white" : "bg-brand-500 border-2 border-[#0a0c10]"
              )}></div>
            </div>
            <div className="flex-1 min-w-0">
              <p className={cn(
                "text-xs font-bold truncate transition-colors",
                isLightTheme ? "text-slate-700" : "text-white"
              )}>
                {title?.toLowerCase().includes('seller') ? 'Seller Console' : 'Admin Console'}
              </p>
              <p className={cn(
                "text-[9px] truncate font-black uppercase tracking-widest",
                isLightTheme ? "text-slate-400" : "text-gray-500"
              )}>
                {title?.toLowerCase().includes('seller') ? 'Seller' : 'Super Admin'}
              </p>
            </div>
          </div>
          
          <button
            onClick={() => setShowLogoutConfirm(true)}
            title="Logout"
            className={cn(
              "p-2 rounded-lg transition-colors border shadow-sm flex-shrink-0 ml-2 group",
              isLightTheme 
                ? "bg-white border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50" 
                : "bg-white/5 border-white/10 text-gray-400 hover:text-rose-500 hover:border-rose-500/30 hover:bg-rose-500/10"
            )}
          >
            <LogOut className="h-4 w-4 transition-transform group-hover:scale-110" />
          </button>
        </div>
      </div>
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl space-y-4 text-left">
            <h3 className="text-base font-bold text-slate-900">Log out?</h3>
            <p className="text-sm text-slate-600">Do you really want to log out?</p>
            <div className="flex gap-3 justify-end">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLogoutConfirm(false);
                  logout && logout();
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Log out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const Sidebar = ({ items, title, isOpen, onClose , minimized = false, onToggleMinimize }) => {
  const { role } = useAuth();
  const location = useLocation();
  const isLightTheme =
    role === "admin" ||
    role === "seller" ||
    location.pathname.startsWith("/admin") ||
    location.pathname.startsWith("/seller");
  const [openMenu, setOpenMenu] = useState(null);
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const handleToggle = (label) => {
    setOpenMenu((prev) => (prev === label ? null : label));
  };

  const commonProps = {
    items,
    title,
    onClose,
    openMenu,
    handleToggle,
    hoveredIdx,
    setHoveredIdx
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        data-lenis-prevent
        data-lenis-prevent-wheel
        data-lenis-prevent-touch
        style={{ overscrollBehavior: 'contain' }}
        className={cn(
          "fixed left-0 inset-y-0 w-72 border-r z-50 transition-all duration-300 flex-col",
          isLightTheme
            ? "bg-white text-slate-500 border-slate-200/60 shadow-[20px_0_60px_rgba(0,0,0,0.02)]"
            : "bg-[#0a0c10] text-gray-400 border-white/5 shadow-[20px_0_60px_rgba(0,0,0,0.4)]",
          (role === "admin" || role === "seller") ? "hidden md:flex" : "flex",
          minimized && "md:-translate-x-full",
        )}
      >
        <SidebarContent {...commonProps} />
      </aside>

      {/* Desktop only: pull the sidebar out of the way. Sits on its right
          edge when open, at the screen edge when it is minimized. */}
      {onToggleMinimize && (
        <button
          type="button"
          onClick={onToggleMinimize}
          aria-label={minimized ? "Show sidebar" : "Minimize sidebar"}
          title={minimized ? "Show sidebar" : "Minimize sidebar"}
          className={cn(
            "hidden md:flex fixed z-[210] h-8 w-8 items-center justify-center rounded-full",
            "border border-slate-200 bg-white text-slate-500 shadow-md transition-all duration-300",
            "hover:text-primary hover:border-primary/30",
            // Minimized: into the space the topbar just gained, where the
            // mobile menu button sits. Open: on the sidebar's edge.
            minimized ? "top-4 left-4" : "top-20 left-[16.5rem]",
          )}
        >
          {minimized ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      )}

      {/* Mobile Sidebar (Drawer) */}
      <AnimatePresence mode="wait">
        {isOpen && (
          <div
            data-lenis-prevent
            data-lenis-prevent-wheel
            data-lenis-prevent-touch
            className="fixed inset-0 z-[100] md:hidden"
          >
            {/* Backdrop Overlay */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onClose}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm pointer-events-auto"
            />

            {/* Outer Container (Fixed Shell - NO TRANSFORM) */}
            <div
              data-lenis-prevent
              data-lenis-prevent-wheel
              data-lenis-prevent-touch
              className="absolute left-0 inset-y-0 w-72 flex flex-col pointer-events-none"
            >
              {/* Inner Animation Wrapper (TRANSFORM APPLIED HERE) */}
              <motion.div
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={{ type: "spring", damping: 30, stiffness: 300, mass: 0.8 }}
                className={cn(
                  "flex-1 shadow-2xl flex flex-col pointer-events-auto min-h-0",
                  isLightTheme
                    ? "bg-white border-r border-slate-200"
                    : "bg-[#0a0c10]"
                )}
              >
                <SidebarContent {...commonProps} />
              </motion.div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};

export default Sidebar;
