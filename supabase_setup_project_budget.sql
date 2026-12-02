-- Review and run manually after supabase_setup_projects.sql.
-- Budget data is internal and is not included in customer portal functions.
BEGIN;

CREATE TABLE public.project_budgets (
  project_id UUID PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  cost_budget NUMERIC(12,2) NOT NULL CHECK (cost_budget >= 0),
  contingency NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (contingency >= 0 AND contingency <= cost_budget)
);

CREATE UNIQUE INDEX project_tasks_id_project_budget_idx ON public.project_tasks(id, project_id);
CREATE TABLE public.project_budget_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  task_id UUID,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  category TEXT NOT NULL CHECK (category IN ('Labor', 'Materials', 'Contractor', 'Other')),
  allocation NUMERIC(12,2) NOT NULL CHECK (allocation >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (task_id, project_id) REFERENCES public.project_tasks(id, project_id) ON DELETE RESTRICT
);

CREATE TABLE public.project_budget_actuals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  line_id UUID NOT NULL REFERENCES public.project_budget_lines(id) ON DELETE RESTRICT,
  expense_date DATE NOT NULL,
  description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 200),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX project_budget_lines_project_idx ON public.project_budget_lines(project_id, created_at, id);
CREATE INDEX project_budget_lines_task_idx ON public.project_budget_lines(task_id);
CREATE INDEX project_budget_actuals_line_idx ON public.project_budget_actuals(line_id, expense_date DESC, id);

ALTER TABLE public.project_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_budget_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_budget_actuals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_budgets, public.project_budget_lines, public.project_budget_actuals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_budgets, public.project_budget_lines, public.project_budget_actuals TO authenticated;
CREATE POLICY project_budgets_admin ON public.project_budgets FOR ALL TO authenticated
  USING (public.is_active_app_admin()) WITH CHECK (public.is_active_app_admin());
CREATE POLICY project_budget_lines_admin ON public.project_budget_lines FOR ALL TO authenticated
  USING (public.is_active_app_admin()) WITH CHECK (public.is_active_app_admin());
CREATE POLICY project_budget_actuals_admin ON public.project_budget_actuals FOR ALL TO authenticated
  USING (public.is_active_app_admin()) WITH CHECK (public.is_active_app_admin());
COMMIT;
