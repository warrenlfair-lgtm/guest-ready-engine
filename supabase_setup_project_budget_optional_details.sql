-- Review and run manually after supabase_setup_project_budget.sql.
-- Existing dates and descriptions are retained.
BEGIN;
ALTER TABLE public.project_budget_actuals
  ALTER COLUMN expense_date DROP NOT NULL,
  ALTER COLUMN description DROP NOT NULL;
COMMIT;
