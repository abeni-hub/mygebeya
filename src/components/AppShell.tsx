import React, { useState } from 'react';
import {
  Bell,
  BellOff,
  Boxes,
  CalendarCheck,
  ChevronDown,
  ClipboardPlus,
  Gift,
  Home,
  LayoutDashboard,
  LogOut,
  MapPin,
  Megaphone,
  Package,
  Plus,
  Receipt,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Truck,
  User,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import { ResponsiveDrawer } from '@/components/Dialog';
import { cn, initials } from '@/lib/format';
import type { Role } from '@/types';

interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
}

const OWNER_NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard size={18} /> },
  { id: 'quick-register', label: 'Quick Register', icon: <ClipboardPlus size={18} /> },
  { id: 'products', label: 'Products', icon: <Package size={18} /> },
  { id: 'inventory', label: 'Inventory', icon: <Boxes size={18} /> },
  { id: 'branches', label: 'Branches & Stock', icon: <Warehouse size={18} /> },
  { id: 'orders', label: 'Orders & Reservations', icon: <ShoppingCart size={18} /> },
  { id: 'sales', label: 'Sales', icon: <Receipt size={18} /> },
  { id: 'resellers', label: 'Resellers', icon: <Users size={18} /> },
  { id: 'delivery', label: 'Delivery Fees', icon: <Truck size={18} /> },
  { id: 'promotions', label: 'Promotions', icon: <Megaphone size={18} /> },
  { id: 'points', label: 'Points & Rewards', icon: <Gift size={18} /> },
  { id: 'settlements', label: 'Weekly Settlements', icon: <CalendarCheck size={18} /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell size={18} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={18} /> },
];

const OPERATOR_NAV: NavItem[] = [
  { id: 'quick-register', label: 'Quick Register', icon: <ClipboardPlus size={18} /> },
  { id: 'products', label: 'Products', icon: <Package size={18} /> },
  { id: 'inventory', label: 'Inventory', icon: <Boxes size={18} /> },
  { id: 'branches', label: 'Branches & Stock', icon: <Warehouse size={18} /> },
  { id: 'orders', label: 'Orders & Reservations', icon: <ShoppingCart size={18} /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell size={18} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={18} /> },
];

const STAFF_NAV: NavItem[] = [
  { id: 'quick-register', label: 'Quick Register', icon: <ClipboardPlus size={18} /> },
  { id: 'inventory', label: 'Branch Stock', icon: <Boxes size={18} /> },
  { id: 'branches', label: 'Transfers & History', icon: <Warehouse size={18} /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell size={18} /> },
];

const RESELLER_NAV: NavItem[] = [
  { id: 'home', label: 'Home', icon: <Home size={18} /> },
  { id: 'find-products', label: 'Find Products', icon: <Search size={18} /> },
  { id: 'record-sale', label: 'Record Sale', icon: <Plus size={18} /> },
  { id: 'activities', label: 'My Activities', icon: <ShoppingBag size={18} /> },
  { id: 'earnings', label: 'My Earnings', icon: <Wallet size={18} /> },
  { id: 'points', label: 'My Points', icon: <Gift size={18} /> },
  { id: 'weekly-reports', label: 'Weekly Reports', icon: <CalendarCheck size={18} /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell size={18} /> },
  { id: 'profile', label: 'Profile', icon: <User size={18} /> },
];

const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  'stock-operator': 'Stock Operator',
  'branch-staff': 'Branch Staff',
  reseller: 'Reseller',
};

function AccountMenu() {
  const { currentUser, role, logout } = useStore();
  const [open, setOpen] = useState(false);
  const displayName = currentUser?.full_name || 'Account';
  const avatarText = initials(displayName);
  return (
    <div className="relative">
      <button
        className="flex items-center gap-2 rounded-full border border-neutral-200 bg-white py-1 pl-1 pr-2.5 text-sm hover:bg-neutral-50 transition-colors"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="rounded-full bg-brand-600 text-white w-7 h-7 grid place-items-center text-xs font-semibold">
          {avatarText}
        </span>
        <span className="hidden md:block text-left leading-tight">
          <span className="block font-medium">{displayName}</span>
          <span className="block text-[11px] text-neutral-400">{ROLE_LABELS[role]}</span>
        </span>
        <ChevronDown size={14} className="text-neutral-400" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-2 w-60 max-w-[calc(100vw-1.5rem)] card p-2 z-50 shadow-pop" role="menu">
            <div className="px-3 py-2 border-b border-neutral-100 mb-1">
              <p className="text-sm font-semibold truncate">{displayName}</p>
              <p className="text-xs text-neutral-500 truncate">{currentUser?.phone || currentUser?.email}</p>
              <p className="text-[11px] text-brand-700 font-medium mt-0.5">{ROLE_LABELS[role]}</p>
            </div>
            <button
              className="w-full text-left rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2"
              onClick={() => {
                setOpen(false);
                void logout();
              }}
              role="menuitem"
            >
              <LogOut size={15} /> Sign out
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function AppShell({
  page,
  setPage,
  children,
}: {
  page: string;
  setPage: (p: string) => void;
  children: React.ReactNode;
}) {
  const { role, notifications, resellers, currentResellerId, settings } = useStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const nav = role === 'owner' ? OWNER_NAV : role === 'stock-operator' ? OPERATOR_NAV : role === 'branch-staff' ? STAFF_NAV : RESELLER_NAV;
  const audience = role === 'reseller' ? 'reseller' : 'owner';
  const unread = notifications.filter(
    (n) => n.audience === audience && (role !== 'reseller' || n.resellerId === currentResellerId || n.resellerId === null) && !n.read,
  ).length;
  const pendingResellersCount = role === 'owner' ? resellers.filter((r) => r.status === 'inactive').length : 0;
  const navWithBadges = nav.map((n) => {
    if (n.id === 'notifications' && unread > 0) return { ...n, badge: unread };
    if (n.id === 'resellers' && pendingResellersCount > 0) return { ...n, badge: pendingResellersCount };
    return n;
  });

  const go = (id: string) => {
    setPage(id);
    setMobileOpen(false);
    window.scrollTo({ top: 0 });
  };

  const SidebarInner = (
    <div className="flex h-full flex-col min-w-0">
      <button className="flex items-center gap-2.5 px-5 h-16 border-b border-neutral-100 text-left shrink-0 min-w-0" onClick={() => go(role === 'reseller' ? 'home' : role === 'owner' ? 'overview' : role === 'stock-operator' ? 'quick-register' : 'branches')}>
        <span className="w-9 h-9 rounded-xl bg-brand-600 text-white grid place-items-center shrink-0">
          <Boxes size={18} />
        </span>
        <span className="min-w-0">
          <span className="block font-display font-bold leading-tight truncate">{settings.shopName || 'StockHub'}</span>
          <span className="block text-[11px] text-neutral-400 truncate">
            {role === 'reseller' ? 'Reseller workspace' : role === 'stock-operator' ? 'Stock operator workspace' : role === 'branch-staff' ? 'Branch staff workspace' : 'Owner & staff workspace'}
          </span>
        </span>
      </button>
      <nav className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-0.5" aria-label="Main">
        {navWithBadges.map((item) => (
          <button
            key={item.id}
            onClick={() => go(item.id)}
            className={cn(
              'w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors text-left',
              page === item.id
                ? 'bg-brand-50 text-brand-800'
                : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900',
            )}
            aria-current={page === item.id ? 'page' : undefined}
          >
            <span className={cn(page === item.id ? 'text-brand-700' : 'text-neutral-400')}>{item.icon}</span>
            <span className="flex-1">{item.label}</span>
            {item.badge ? (
              <span className="rounded-full bg-red-500 text-white text-[10px] font-bold min-w-[18px] h-[18px] grid place-items-center px-1">
                {item.badge}
              </span>
            ) : null}
          </button>
        ))}
      </nav>
    </div>
  );

  return (
    <div className="min-h-screen flex w-full">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-neutral-200 bg-white fixed inset-y-0 z-30">
        {SidebarInner}
      </aside>

      {/* Mobile drawer */}
      <ResponsiveDrawer open={mobileOpen} onClose={() => setMobileOpen(false)} title="Navigation">
        {SidebarInner}
      </ResponsiveDrawer>

      <div className="flex-1 min-w-0 lg:pl-64 flex flex-col min-h-screen">
        <header className="sticky top-0 z-30 h-14 sm:h-16 bg-white/95 backdrop-blur border-b border-neutral-200 flex items-center gap-2 sm:gap-3 px-3 sm:px-6">
          <button className="lg:hidden btn-ghost btn-sm shrink-0" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <div className="hidden sm:flex items-center gap-2 text-sm text-neutral-500 flex-1 min-w-0">
            <MapPin size={15} className="text-neutral-400 shrink-0" />
            <span className="truncate">{settings.shopName || 'StockHub'}</span>
          </div>
          <div className="flex-1 sm:flex-none" />
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {role === 'reseller' && (
              <button className="btn-primary btn-sm h-9 px-2.5 sm:px-3" onClick={() => go('record-sale')}>
                <Plus size={15} />
                <span className="hidden sm:inline">Record sale</span>
                <span className="sm:hidden">Sell</span>
              </button>
            )}
            {(role === 'stock-operator' || role === 'branch-staff') && (
              <button className="btn-primary btn-sm h-9 px-2.5 sm:px-3" onClick={() => go('quick-register')}>
                <Plus size={15} />
                <span className="hidden sm:inline">Quick register</span>
                <span className="sm:hidden">Add</span>
              </button>
            )}
            <button
              className="relative btn-ghost btn-sm h-9 w-9 p-0 shrink-0"
              onClick={() => go('notifications')}
              aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
            >
              {unread ? <Bell size={18} /> : <BellOff size={18} className="text-neutral-400" />}
              {unread > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-red-500 text-white text-[10px] font-bold grid place-items-center">
                  {unread}
                </span>
              )}
            </button>
            <AccountMenu />
          </div>
        </header>

        <main className="flex-1 min-w-0 px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-[calc(5.5rem+var(--tg-safe-bottom,0px))] lg:pb-10 w-full max-w-[1440px] mx-auto">
          {children}
        </main>

        {/* Mobile bottom nav */}
        <nav
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-neutral-200 grid grid-cols-4 min-h-[4rem]"
          style={{ paddingBottom: 'var(--tg-safe-bottom, 0px)' }}
          aria-label="Primary mobile"
        >
          {navWithBadges.slice(0, 4).map((item) => (
            <button
              key={item.id}
              onClick={() => go(item.id)}
              className={cn(
                'min-w-0 px-1 flex flex-col items-center justify-center gap-0.5 text-[10px] sm:text-[11px] font-medium relative',
                page === item.id ? 'text-brand-700' : 'text-neutral-500',
              )}
              aria-current={page === item.id ? 'page' : undefined}
            >
              {item.icon}
              <span className="truncate max-w-full">{item.label.split(' ')[0]}</span>
              {item.badge ? <span className="absolute top-2 right-1/4 w-2 h-2 rounded-full bg-red-500" /> : null}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
