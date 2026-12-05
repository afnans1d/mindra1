import React from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckSquare,
  Home,
  Settings,
} from 'lucide-react';

export type AppRoute = 'dashboard' | 'month' | 'habits' | 'journal' | 'stats' | 'settings';

export interface NavItem {
  id: AppRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'الرئيسية', icon: Home },
  { id: 'month', label: 'الشهر', icon: CalendarDays },
  { id: 'habits', label: 'العادات', icon: CheckSquare },
  { id: 'journal', label: 'اليوميات', icon: BookOpen },
  { id: 'stats', label: 'الإحصائيات', icon: BarChart3 },
  { id: 'settings', label: 'الإعدادات', icon: Settings },
];

export const MOBILE_BOTTOM_ITEMS = NAV_ITEMS.slice(0, 5);
