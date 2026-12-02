-- Review and run manually after supabase_setup_project_budget.sql.
-- Adds internal shared spending without changing existing budget records.
BEGIN;
CREATE TABLE public.project_shared_spending (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, project_id)
);
CREATE TABLE public.project_shared_spending_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  spending_id UUID NOT NULL,
  project_id UUID NOT NULL,
  task_id UUID NOT NULL,
  UNIQUE (spending_id, task_id),
  FOREIGN KEY (spending_id, project_id) REFERENCES public.project_shared_spending(id, project_id) ON DELETE CASCADE,
  FOREIGN KEY (task_id, project_id) REFERENCES public.project_tasks(id, project_id) ON DELETE RESTRICT
);
CREATE INDEX project_shared_spending_project_idx ON public.project_shared_spending(project_id, id);
CREATE INDEX project_shared_spending_tasks_project_idx ON public.project_shared_spending_tasks(project_id, id);
CREATE INDEX project_shared_spending_tasks_task_idx ON public.project_shared_spending_tasks(task_id);
ALTER TABLE public.project_shared_spending ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_shared_spending_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_shared_spending, public.project_shared_spending_tasks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.project_shared_spending, public.project_shared_spending_tasks TO authenticated;
CREATE POLICY project_shared_spending_admin ON public.project_shared_spending FOR SELECT TO authenticated USING (public.is_active_app_admin());
CREATE POLICY project_shared_spending_tasks_admin ON public.project_shared_spending_tasks FOR SELECT TO authenticated USING (public.is_active_app_admin());

CREATE FUNCTION public.admin_save_project_shared_spending(target_project UUID, spending_id UUID, task_ids UUID[], spending_amount NUMERIC)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE result_id UUID;
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF spending_amount IS NULL OR spending_amount <= 0 OR spending_amount > 9999999999.99 OR spending_amount <> round(spending_amount, 2)
    OR task_ids IS NULL OR cardinality(task_ids) = 0 OR array_position(task_ids, NULL) IS NOT NULL
    OR cardinality(task_ids) <> (SELECT count(DISTINCT id) FROM unnest(task_ids) AS ids(id))
    OR cardinality(task_ids) <> (SELECT count(*) FROM public.project_tasks WHERE project_id = target_project AND id = ANY(task_ids))
  THEN RAISE EXCEPTION 'Invalid tasks or spending amount' USING ERRCODE = '22023'; END IF;
  IF spending_id IS NULL THEN
    INSERT INTO public.project_shared_spending(project_id, amount) VALUES (target_project, spending_amount) RETURNING id INTO result_id;
  ELSE
    UPDATE public.project_shared_spending SET amount = spending_amount WHERE id = spending_id AND project_id = target_project RETURNING id INTO result_id;
    IF result_id IS NULL THEN RAISE EXCEPTION 'Spending entry not found' USING ERRCODE = '22023'; END IF;
    DELETE FROM public.project_shared_spending_tasks WHERE project_shared_spending_tasks.spending_id = result_id;
  END IF;
  INSERT INTO public.project_shared_spending_tasks(spending_id, project_id, task_id)
    SELECT result_id, target_project, id FROM unnest(task_ids) AS ids(id);
  RETURN result_id;
END;
$$;
CREATE FUNCTION public.admin_delete_project_shared_spending(target_project UUID, spending_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.project_shared_spending WHERE id = spending_id AND project_id = target_project;
  IF NOT FOUND THEN RAISE EXCEPTION 'Spending entry not found' USING ERRCODE = '22023'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_save_project_shared_spending(UUID, UUID, UUID[], NUMERIC), public.admin_delete_project_shared_spending(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_project_shared_spending(UUID, UUID, UUID[], NUMERIC), public.admin_delete_project_shared_spending(UUID, UUID) TO authenticated;
COMMIT;
