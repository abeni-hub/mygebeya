import { useCallback, useEffect, useRef, useState } from 'react';
import { StoreProvider, useStore } from '@/lib/store';
import { TelegramProvider } from '@/lib/telegram/TelegramProvider';
import { ThemeProvider } from '@/lib/theme';
import { TelegramAuthGuard } from '@/lib/telegram/TelegramAuthGuard';
import { useTelegram } from '@/lib/telegram/useTelegram';
import { parseDeepLinkStartParam } from '@/lib/telegram/telegram';
import { AppShell } from '@/components/AppShell';
import { LoginScreen } from '@/components/LoginScreen';
import { ToastHost } from '@/components/ToastHost';
import OverviewPage from '@/pages/owner/OverviewPage';
import ProductsPage from '@/pages/owner/ProductsPage';
import InventoryPage from '@/pages/owner/InventoryPage';
import OrdersPage from '@/pages/owner/OrdersPage';
import SalesPage from '@/pages/owner/SalesPage';
import ResellersPage from '@/pages/owner/ResellersPage';
import DeliveryPage from '@/pages/owner/DeliveryPage';
import PromotionsPage from '@/pages/owner/PromotionsPage';
import PointsPage from '@/pages/owner/PointsPage';
import SettlementsPage from '@/pages/owner/SettlementsPage';
import SettingsPage from '@/pages/owner/SettingsPage';
import QuickRegisterPage from '@/pages/owner/QuickRegisterPage';
import InShopSalePage from '@/pages/owner/InShopSalePage';
import BranchesPage from '@/pages/owner/BranchesPage';
import NotificationsPage from '@/pages/shared/NotificationsPage';
import LeaderboardPage from '@/pages/shared/LeaderboardPage';
import FindProductsPage from '@/pages/reseller/FindProductsPage';
import { RecordSalePage } from '@/pages/reseller/RecordSale';
import ResellerHomePage from '@/pages/reseller/ResellerHomePage';
import ActivitiesPage from '@/pages/reseller/ActivitiesPage';
import EarningsPage from '@/pages/reseller/EarningsPage';
import ResellerPointsPage from '@/pages/reseller/ResellerPointsPage';
import WeeklyReportsPage from '@/pages/reseller/WeeklyReportsPage';
import ProfilePage from '@/pages/reseller/ProfilePage';

const OWNER_PAGES = ['overview', 'in-shop-sale', 'quick-register', 'products', 'inventory', 'branches', 'orders', 'sales', 'resellers', 'leaderboard', 'delivery', 'promotions', 'points', 'settlements', 'notifications', 'settings'];
const OPERATOR_PAGES = ['in-shop-sale', 'quick-register', 'products', 'inventory', 'branches', 'orders', 'leaderboard', 'notifications', 'settings'];
const STAFF_PAGES = ['in-shop-sale', 'quick-register', 'inventory', 'branches', 'notifications'];
const RESELLER_PAGES = ['home', 'find-products', 'record-sale', 'activities', 'earnings', 'points', 'leaderboard', 'weekly-reports', 'notifications', 'profile'];

const HOME_FOR: Record<string, string> = {
  owner: 'overview',
  'stock-operator': 'quick-register',
  'branch-staff': 'branches',
  reseller: 'home',
};

const PAGES_FOR: Record<string, string[]> = {
  owner: OWNER_PAGES,
  'stock-operator': OPERATOR_PAGES,
  'branch-staff': STAFF_PAGES,
  reseller: RESELLER_PAGES,
};

function Router() {
  const { role, currentUser, authChecked, signedOut, login, hydrateFromUser } = useStore();
  const { isTelegram, initData, startParam, telegramUser, bindBackButton } = useTelegram();
  const [page, setPage] = useState('overview');

  const allowedPages = PAGES_FOR[role] ?? RESELLER_PAGES;
  const homePage = HOME_FOR[role] ?? 'home';
  const activePage = allowedPages.includes(page) ? page : homePage;
  const historyRef = useRef<string[]>([]);

  const setPageSafe = useCallback(
    (next: string) => {
      setPage((prev) => {
        if (prev && prev !== next && allowedPages.includes(prev)) {
          const stack = historyRef.current;
          if (stack[stack.length - 1] !== prev) {
            stack.push(prev);
            if (stack.length > 20) stack.shift();
          }
        }
        return next;
      });
    },
    [allowedPages],
  );

  useEffect(() => {
    const deep = parseDeepLinkStartParam(startParam);
    if (deep.page && allowedPages.includes(deep.page)) {
      setPage(deep.page);
    }
  }, [startParam, allowedPages]);

  useEffect(() => {
    if (!currentUser) return undefined;
    const isHome = activePage === homePage;
    return bindBackButton(!isHome, () => {
      const prev = historyRef.current.pop();
      setPage(prev && allowedPages.includes(prev) ? prev : homePage);
    });
  }, [activePage, homePage, allowedPages, currentUser, bindBackButton]);

  if (!authChecked) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-canvas">
        <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  let content: React.ReactNode;
  if (role === 'owner' || role === 'stock-operator' || role === 'branch-staff') {
    switch (activePage) {
      case 'in-shop-sale': content = <InShopSalePage />; break;
      case 'quick-register': content = <QuickRegisterPage />; break;
      case 'branches': content = <BranchesPage />; break;
      case 'products': content = <ProductsPage />; break;
      case 'inventory': content = <InventoryPage />; break;
      case 'orders': content = <OrdersPage />; break;
      case 'sales': content = <SalesPage />; break;
      case 'resellers': content = <ResellersPage setPage={setPageSafe} />; break;
      case 'leaderboard': content = <LeaderboardPage />; break;
      case 'delivery': content = <DeliveryPage />; break;
      case 'promotions': content = <PromotionsPage />; break;
      case 'points': content = <PointsPage />; break;
      case 'settlements': content = <SettlementsPage />; break;
      case 'notifications': content = <NotificationsPage audience="owner" />; break;
      case 'settings': content = <SettingsPage />; break;
      default: content = <OverviewPage setPage={setPageSafe} />;
    }
  } else {
    switch (activePage) {
      case 'find-products': content = <FindProductsPage />; break;
      case 'record-sale': content = <RecordSalePage />; break;
      case 'activities': content = <ActivitiesPage />; break;
      case 'earnings': content = <EarningsPage />; break;
      case 'points': content = <ResellerPointsPage />; break;
      case 'leaderboard': content = <LeaderboardPage />; break;
      case 'weekly-reports': content = <WeeklyReportsPage />; break;
      case 'notifications': content = <NotificationsPage audience="reseller" />; break;
      case 'profile': content = <ProfilePage />; break;
      default: content = <ResellerHomePage setPage={setPageSafe} />;
    }
  }

  if ((!currentUser && !isTelegram) || (!currentUser && signedOut)) {
    return (
      <LoginScreen
        telegramPrefill={
          isTelegram
            ? { username: telegramUser?.username, firstName: telegramUser?.first_name, initData }
            : undefined
        }
        onSubmit={async (identifier, password) => {
          await login(identifier, password);
        }}
      />
    );
  }

  return (
    <TelegramAuthGuard onAuthenticatedUser={hydrateFromUser} skipAutoAuth={!isTelegram || Boolean(currentUser)}>
      {currentUser ? (
        <AppShell page={activePage} setPage={setPageSafe}>
          <div key={activePage} className="animate-fade-up">{content}</div>
        </AppShell>
      ) : (
        <div className="min-h-[100dvh] flex items-center justify-center bg-canvas">
          <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
        </div>
      )}
    </TelegramAuthGuard>
  );
}

export default function App() {
  return (
    <TelegramProvider>
      <StoreProvider>
        <ThemeProvider>
          <Router />
          <ToastHost />
        </ThemeProvider>
      </StoreProvider>
    </TelegramProvider>
  );
}
