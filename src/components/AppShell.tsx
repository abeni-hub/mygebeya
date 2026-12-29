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
  Menu,
  MoreHorizontal,
  Package,
  Plus,
  Receipt,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trophy,
  Truck,
  User,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import { useTelegram } from '@/lib/telegram/useTelegram';
import { ResponsiveDrawer } from '@/components/Dialog';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { cn, initials } from '@/lib/format';
import type { Role } from '@/types';

interface NavItem {
  id: string;
  label: string;
  shortLabel?: string;
  icon: React.ReactNode;
  badge?: number;
}

const OWNER_NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', shortLabel: 'Overview', icon: <LayoutDashboard size={18} /> },
  { id: 'in-shop-sale', label: 'In-Shop Sales', shortLabel: 'In-Shop', icon: <Store size={18} /> },
  { id: 'quick-register', label: 'Quick Register', shortLabel: 'Quick', icon: <ClipboardPlus size={18} /> },
  { id: 'products', label: 'Products', shortLabel: 'Products', icon: <Package size={18} /> },
  { id: 'inventory', label: 'Inventory', shortLabel: 'Inventory', icon: <Boxes size={18} /> },
  { id: 'branches', label: 'Branches & Stock', icon: <Warehouse size={18} /> },
  { id: 'orders', label: 'Orders & Reservations', icon: <ShoppingCart size={18} /> },
  { id: 'sales', label: 'Sales', icon: <Receipt size={18} /> },
  { id: 'resellers', label: 'Resellers', icon: <Users size={18} /> },
  { id: 'leaderboard', label: 'Leaderboard', shortLabel: 'Leaders', icon: <Trophy size={18} /> },
  { id: 'delivery', label: 'Delivery Fees', icon: <Truck size={18} /> },
  { id: 'promotions', label: 'Promotions', icon: <Megaphone size={18} /> },
  { id: 'points', label: 'Points & Rewards', icon: <Gift size={18} /> },
  { id: 'settlements', label: 'Weekly Settlements', icon: <CalendarCheck size={18} /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell size={18} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={18} /> },
];

const OPERATOR_NAV: NavItem[] = [
  { id: 'in-shop-sale', label: 'In-Shop Sales', shortLabel: 'In-Shop', icon: <Store size={18} /> },
  { id: 'quick-register', label: 'Quick Register', shortLabel: 'Quick', icon: <ClipboardPlus size={18} /> },
  { id: 'products', label: 'Products', shortLabel: 'Products', icon: <Package size={18} /> },
  { id: 'inventory', label: 'Inventory', shortLabel: 'Inventory', icon: <Boxes size={18} /> },
  { id: 'branches', label: 'Branches & Stock', shortLabel: 'Branches', icon: <Warehouse size={18} /> },
  { id: 'orders', label: 'Orders & Reservations', icon: <ShoppingCart size={18} /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell size={18} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={18} /> },
];

const STAFF_NAV: NavItem[] = [
  { id: 'in-shop-sale', label: 'In-Shop Sales', shortLabel: 'In-Shop', icon: <Store size={18} /> },
  { id: 'quick-register', label: 'Quick Register', shortLabel: 'Quick', icon: <ClipboardPlus size={18} /> },
  { id: 'inventory', label: 'Branch Stock', shortLabel: 'Stock', icon: <Boxes size={18} /> },
  { id: 'branches', label: 'Transfers & History', shortLabel: 'Transfers', icon: <Warehouse size={18} /> },
  { id: 'notifications', label: 'Notifications', shortLabel: 'Alerts', icon: <Bell size={18} /> },
];

const RESELLER_NAV: NavItem[] = [
  { id: 'home', label: 'Home', shortLabel: 'Home', icon: <Home size={18} /> },
  { id: 'find-products', label: 'Find Products', shortLabel: 'Browse', icon: <Search size={18} /> },
  { id: 'record-sale', label: 'Record Sale', shortLabel: 'Sell', icon: <Plus size={18} /> },
  { id: 'activities', label: 'My Activities', shortLabel: 'Activity', icon: <ShoppingBag size={18} /> },
  { id: 'earnings', label: 'My Earnings', icon: <Wallet size={18} /> },
  { id: 'points', label: 'My Points', icon: <Gift size={18} /> },
  { id: 'leaderboard', label: 'Leaderboard', shortLabel: 'Leaders', icon: <Trophy size={18} /> },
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
        className="flex items-center gap-2 rounded-full border border-edge bg-surface py-1 pl-1 pr-2.5 text-sm hover:bg-surface-muted transition-colors min-h-[2.25rem]"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="rounded-full bg-primary text-primary-fg w-7 h-7 grid place-items-center text-xs font-semibold shrink-0">
          {avatarText}
        </span>
        <span className="hidden md:block text-left leading-tight">
          <span className="block font-medium text-ink">{displayName}</span>
          <span className="block text-[11px] text-ink-muted">{ROLE_LABELS[role]}</span>
        </span>
        <ChevronDown size={14} className="text-ink-muted" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-1rem)] card-raised p-2 z-50" role="menu">
            <div className="px-3 py-2 border-b border-edge mb-1.5">
              <p className="text-sm font-semibold text-ink truncate">{displayName}</p>
              <p className="type-caption truncate">{currentUser?.phone || currentUser?.email}</p>
              <p className="text-[11px] text-accent font-medium mt-0.5">{ROLE_LABELS[role]}</p>
            </div>
            <div className="px-2 py-2 border-b border-edge mb-1.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-ink-muted px-1 mb-1.5">Theme</p>
              <ThemeSwitch compact />
            </div>
            <button
              className="w-full text-left rounded-lg px-3 py-2.5 text-sm text-danger hover:bg-danger-soft flex items-center gap-2 transition-colors"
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
  const { isTelegram } = useTelegram();
  const [mobileOpen, setMobileOpen] = useState(false);
  const nav = role === 'owner' ? OWNER_NAV : role === 'stock-operator' ? OPERATOR_NAV : role === 'branch-staff' ? STAFF_NAV : RESELLER_NAV;
  const homeId = role === 'reseller' ? 'home' : role === 'owner' ? 'overview' : role === 'stock-operator' ? 'quick-register' : 'branches';
  const isSubpageInTelegram = isTelegram && page !== homeId;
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

  const hasMore = navWithBadges.length > 4;
  const primaryMobileNav = navWithBadges.slice(0, 4);
  const moreItems = navWithBadges.slice(4);
  const moreActive = moreItems.some((item) => item.id === page);
  const moreBadgeCount = moreItems.reduce((sum, item) => sum + (item.badge ?? 0), 0);

  const go = (id: string) => {
    setPage(id);
    setMobileOpen(false);
    window.scrollTo({ top: 0 });
  };

  const shopTitle = settings.shopName || 'MyGebeya';

  const SidebarInner = (
    <div className="flex h-full flex-col min-w-0">
      <button
        className="flex items-center gap-2.5 px-5 h-16 border-b border-edge text-left shrink-0 min-w-0"
        onClick={() => go(homeId)}
      >
        <span className="w-9 h-9 rounded-xl bg-primary text-primary-fg grid place-items-center shrink-0">
          <Boxes size={18} />
        </span>
        <span className="min-w-0">
          <span className="block font-display font-bold leading-tight truncate text-ink">{shopTitle}</span>
          <span className="block text-[12px] text-ink-muted truncate">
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
              'w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors text-left min-h-[2.625rem]',
              page === item.id
                ? 'bg-accent-soft text-accent font-semibold'
                : 'text-ink-secondary hover:bg-surface-muted hover:text-ink',
            )}
            aria-current={page === item.id ? 'page' : undefined}
          >
            <span className={cn(page === item.id ? 'text-accent' : 'text-ink-muted')}>{item.icon}</span>
            <span className="flex-1 truncate">{item.label}</span>
            {item.badge ? (
              <span className="rounded-full bg-danger-solid text-primary-fg text-[11px] font-bold min-w-[20px] h-5 grid place-items-center px-1.5">
                {item.badge}
              </span>
            ) : null}
          </button>
        ))}
      </nav>
    </div>
  );

  const MenuTrigger = (
    <button
      className="lg:hidden btn-ghost btn-sm h-9 w-9 p-0 shrink-0"
      onClick={() => setMobileOpen(true)}
      aria-label="Open menu"
    >
      <Menu size={20} />
    </button>
  );

  return (
    <div className="min-h-[100dvh] flex w-full">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-edge bg-surface fixed inset-y-0 z-30">
        {SidebarInner}
      </aside>

      {/* Mobile drawer (also opened via bottom nav "More") */}
      <ResponsiveDrawer open={mobileOpen} onClose={() => setMobileOpen(false)} title="All pages & menu">
        {SidebarInner}
      </ResponsiveDrawer>

      <div className="flex-1 min-w-0 lg:pl-64 flex flex-col min-h-[100dvh]">
        <header className="sticky top-0 z-30 h-14 sm:h-16 bg-surface/95 backdrop-blur border-b border-edge flex items-center gap-2 sm:gap-3 px-3 sm:px-6">
          {/* Keep top-left clear inside Telegram subpages where native BackButton is displayed */}
          {!isSubpageInTelegram && MenuTrigger}
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            <MapPin size={15} className="text-accent shrink-0" aria-hidden="true" />
            <span className="text-sm font-semibold text-ink truncate">{shopTitle}</span>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isSubpageInTelegram && MenuTrigger}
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
              {unread ? <Bell size={18} /> : <BellOff size={18} className="text-ink-muted" />}
              {unread > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-danger-solid text-primary-fg text-[10px] font-bold grid place-items-center">
                  {unread}
                </span>
              )}
            </button>
            <AccountMenu />
          </div>
        </header>

        <main className="flex-1 min-w-0 px-3 sm:px-6 lg:px-8 py-3.5 sm:py-6 pb-[calc(var(--mobile-nav-height)+1rem)] lg:pb-10 w-full max-w-[1440px] mx-auto">
          {children}
        </main>

        {/* Mobile bottom nav */}
        <nav
          className={cn(
            'lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface border-t border-edge grid min-h-[4.25rem]',
            hasMore ? 'grid-cols-5' : 'grid-cols-4',
          )}
          style={{ paddingBottom: 'var(--safe-bottom)' }}
          aria-label="Primary mobile"
        >
          {primaryMobileNav.map((item) => {
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => go(item.id)}
                className={cn(
                  'min-w-0 px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] relative transition-colors',
                  active ? 'text-accent font-semibold' : 'text-ink-muted font-medium',
                )}
                aria-current={active ? 'page' : undefined}
              >
                <span
                  className={cn(
                    'flex items-center justify-center w-9 h-7 rounded-full transition-colors',
                    active && 'bg-accent-soft text-accent',
                  )}
                >
                  {item.icon}
                </span>
                <span className="truncate max-w-full leading-tight">{item.shortLabel ?? item.label.split(' ')[0]}</span>
                {item.badge ? <span className="absolute top-1.5 right-3 w-2 h-2 rounded-full bg-danger-solid" /> : null}
              </button>
            );
          })}
          {hasMore && (
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className={cn(
                'min-w-0 px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] relative transition-colors',
                moreActive ? 'text-accent font-semibold' : 'text-ink-muted font-medium',
              )}
              aria-current={moreActive ? 'page' : undefined}
              aria-label="More navigation pages"
            >
              <span
                className={cn(
                  'flex items-center justify-center w-9 h-7 rounded-full transition-colors',
                  moreActive && 'bg-accent-soft text-accent',
                )}
              >
                <MoreHorizontal size={18} />
              </span>
              <span className="truncate max-w-full leading-tight">More</span>
              {moreBadgeCount > 0 && <span className="absolute top-1.5 right-3 w-2 h-2 rounded-full bg-danger-solid" />}
            </button>
          )}
        </nav>
      </div>
    </div>
  );
}
