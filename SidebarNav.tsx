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
  theme: ThemeMode;
  onSelectTab: (tab: NavTab) => void;
  onOpenFullChart: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activeTab,
  theme,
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
      className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
        active
          ? 'bg-emerald-500 text-slate-950 shadow-[0_0_16px_rgba(16,185,129,0.45)]'
          : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-slate-400 dark:hover:bg-[#1c2622] dark:hover:text-emerald-300'
      }`}
    >
      {icon}
    </button>
  );

  return (
    <aside className="hidden w-16 shrink-0 flex-col items-center justify-between border-r border-gray-300 bg-white py-4 dark:border-[#1f2b27] dark:bg-[#101514] lg:flex">
      <div className="flex flex-col items-center gap-3">
        {navBtn(
          activeTab === 'NOTIFICATION',
          'Dashboard & Tips Tab',
          <LayoutDashboard className="h-5 w-5" />,
          () => onSelectTab('NOTIFICATION')
        )}
        {navBtn(
          activeTab === 'CONTRACT_OVER',
          'CONTRACT OVER History',
          <History className="h-5 w-5" />,
          () => onSelectTab('CONTRACT_OVER')
        )}
        {navBtn(
          activeTab === 'DAILY_POSITION',
          'Daily Position Ledger',
          <CalendarDays className="h-5 w-5" />,
          () => onSelectTab('DAILY_POSITION')
        )}
        {navBtn(
          activeTab === 'MASSAGES',
          'Massages (1-Day Archive)',
          <MessageSquare className="h-5 w-5" />,
          () => onSelectTab('MASSAGES')
        )}
        <div className="my-1 h-px w-8 bg-gray-200 dark:bg-[#1f2b27]" />
        {navBtn(
          false,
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
          false,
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
  );
};
