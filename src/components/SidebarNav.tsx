import React from 'react';
import {
  Bell,
  CalendarDays,
  History,
  LayoutDashboard,
  LineChart,
  MessageSquare,
  Moon,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { ThemeMode } from '../../shared/types';

export type NavTab = 'NOTIFICATION' | 'CONTRACT_OVER' | 'DAILY_POSITION' | 'MASSAGES';

interface SidebarNavProps {
  activeTab: NavTab;
  isHomeActive?: boolean;
  isChartOpen?: boolean;
  theme: ThemeMode;
  onGoHome?: () => void;
  onSelectTab: (tab: NavTab) => void;
  onOpenFullChart: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activeTab,
  isHomeActive = false,
  isChartOpen = false,
  theme,
  onGoHome,
  onSelectTab,
  onOpenFullChart,
  onOpenSettings,
  onToggleTheme,
}) => {
  const navBtn = (
    active: boolean,
    label: string,
    icon: React.ReactNode,
    onClick: () => void
  ) => (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
        active
          ? 'bg-emerald-500 text-slate-950 shadow-[0_0_16px_rgba(16,185,129,0.45)]'
          : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-slate-400 dark:hover:bg-[#1c2622] dark:hover:text-emerald-300'
      }`}
    >
      {icon}
    </button>
  );

  const mobileBtn = (
    active: boolean,
    label: string,
    icon: React.ReactNode,
    onClick: () => void
  ) => (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[10px] font-bold transition active:scale-95 ${
        active
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-gray-500 hover:text-gray-900 dark:text-slate-400 dark:hover:text-white'
      }`}
    >
      <span
        className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
          active ? 'bg-emerald-500/15 dark:bg-emerald-500/20' : ''
        }`}
      >
        {icon}
      </span>
      <span className="leading-none">{label}</span>
    </button>
  );

  return (
    <>
      <aside className="hidden w-16 shrink-0 flex-col items-center justify-between border-r border-gray-300 bg-white py-4 dark:border-[#1f2b27] dark:bg-[#101514] lg:flex">
        <div className="flex flex-col items-center gap-3">
          {navBtn(
            isHomeActive && !isChartOpen,
            'Home Dashboard',
            <LayoutDashboard className="h-5 w-5" />,
            () => (onGoHome ? onGoHome() : onSelectTab('NOTIFICATION'))
          )}
          {navBtn(
            !isHomeActive && !isChartOpen && activeTab === 'CONTRACT_OVER',
            'CONTRACT OVER History',
            <History className="h-5 w-5" />,
            () => onSelectTab('CONTRACT_OVER')
          )}
          {navBtn(
            !isHomeActive && !isChartOpen && activeTab === 'DAILY_POSITION',
            'Daily Position Ledger',
            <CalendarDays className="h-5 w-5" />,
            () => onSelectTab('DAILY_POSITION')
          )}
          {navBtn(
            !isHomeActive && !isChartOpen && activeTab === 'MASSAGES',
            'Massages (1-Day Archive)',
            <MessageSquare className="h-5 w-5" />,
            () => onSelectTab('MASSAGES')
          )}
          <div className="my-1 h-px w-8 bg-gray-200 dark:bg-[#1f2b27]" />
          {navBtn(
            isChartOpen,
            'Open Full-Screen Chart',
            <LineChart className="h-5 w-5" />,
            onOpenFullChart
          )}
          {navBtn(
            false,
            'Indicator & Rules Settings',
            <SlidersHorizontal className="h-5 w-5" />,
            onOpenSettings
          )}
        </div>

        <div className="flex flex-col items-center gap-3">
          {navBtn(
            !isHomeActive && !isChartOpen && activeTab === 'NOTIFICATION',
            'Jump to Tips Tab',
            <Bell className="h-5 w-5" />,
            () => onSelectTab('NOTIFICATION')
          )}
          {navBtn(
            false,
            theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
            theme === 'dark' ? (
              <Sun className="h-5 w-5 text-amber-400" />
            ) : (
              <Moon className="h-5 w-5" />
            ),
            onToggleTheme
          )}
        </div>
      </aside>

      {/* Mobile & Tablet Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-gray-300 bg-white/95 px-1 pb-[max(env(safe-area-inset-bottom),6px)] pt-1 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur-md dark:border-[#1f2b27] dark:bg-[#101514]/95 lg:hidden"
      >
        {mobileBtn(
          !isChartOpen && activeTab === 'NOTIFICATION',
          'Tips',
          <Bell className="h-4 w-4" />,
          () => onSelectTab('NOTIFICATION')
        )}
        {mobileBtn(
          !isChartOpen && activeTab === 'CONTRACT_OVER',
          'Over',
          <History className="h-4 w-4" />,
          () => onSelectTab('CONTRACT_OVER')
        )}
        {mobileBtn(
          !isChartOpen && activeTab === 'DAILY_POSITION',
          'Daily',
          <CalendarDays className="h-4 w-4" />,
          () => onSelectTab('DAILY_POSITION')
        )}
        {mobileBtn(
          !isChartOpen && activeTab === 'MASSAGES',
          'Msgs',
          <MessageSquare className="h-4 w-4" />,
          () => onSelectTab('MASSAGES')
        )}
        {mobileBtn(
          isChartOpen,
          'Chart',
          <LineChart className="h-4 w-4" />,
          onOpenFullChart
        )}
      </nav>
    </>
  );
};
