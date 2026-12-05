export interface MonthlyGoal {
  id: string;
  userId: string;
  title: string;
  monthKey: string; // YYYY-MM
  completed: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface MonthlyGoalsSummary {
  total: number;
  completed: number;
  percentage: number | null;
}
