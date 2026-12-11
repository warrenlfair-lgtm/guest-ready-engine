-- Review and run manually after the project budget migration.
-- Existing tasks remain unassigned. Phases and assignments are internal.
BEGIN;
CREATE TABLE public.project_phases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, project_id)
);
CREATE UNIQUE INDEX project_phases_name_idx ON public.project_phases(project_id, lower(trim(name)));
CREATE INDEX project_phases_project_idx ON public.project_phases(project_id, created_at, id);
CREATE TABLE public.project_task_phases (
  task_id UUID PRIMARY KEY,
  project_id UUID NOT NULL,
  phase_id UUID NOT NULL,
  FOREIGN KEY (task_id, project_id) REFERENCES public.project_tasks(id, project_id) ON DELETE CASCADE,
  FOREIGN KEY (phase_id, project_id) REFERENCES public.project_phases(id, project_id) ON DELETE RESTRICT
);
CREATE INDEX project_task_phases_project_idx ON public.project_task_phases(project_id, task_id);
CREATE INDEX project_task_phases_phase_idx ON public.project_task_phases(phase_id);
ALTER TABLE public.project_phases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_task_phases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_phases, public.project_task_phases FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_phases TO authenticated;
GRANT SELECT ON public.project_task_phases TO authenticated;
CREATE POLICY project_phases_admin ON public.project_phases FOR ALL TO authenticated
  USING (public.is_active_app_admin()) WITH CHECK (public.is_active_app_admin());
CREATE POLICY project_task_phases_admin ON public.project_task_phases FOR SELECT TO authenticated
  USING (public.is_active_app_admin());

CREATE FUNCTION public.admin_save_project_task_with_phase(target_project UUID, task_id UUID, task_data JSONB, selected_phase UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE result_id UUID;
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF selected_phase IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.project_phases WHERE id = selected_phase AND project_id = target_project
  ) THEN RAISE EXCEPTION 'Phase does not belong to this project' USING ERRCODE = '22023'; END IF;
  IF task_id IS NULL THEN
    INSERT INTO public.project_tasks(project_id, name, description, start_date, end_date, assigned_crew, color, status, customer_visible)
      VALUES (target_project, task_data->>'name', task_data->>'description', (task_data->>'start_date')::date,
        (task_data->>'end_date')::date, task_data->>'assigned_crew', task_data->>'color', task_data->>'status', (task_data->>'customer_visible')::boolean)
      RETURNING id INTO result_id;
  ELSE
    UPDATE public.project_tasks SET name = task_data->>'name', description = task_data->>'description',
      start_date = (task_data->>'start_date')::date, end_date = (task_data->>'end_date')::date,
      assigned_crew = task_data->>'assigned_crew', color = task_data->>'color',
      status = task_data->>'status', customer_visible = (task_data->>'customer_visible')::boolean
      WHERE id = task_id AND project_id = target_project RETURNING id INTO result_id;
    IF result_id IS NULL THEN RAISE EXCEPTION 'Task not found' USING ERRCODE = '22023'; END IF;
  END IF;
  IF selected_phase IS NULL THEN
    DELETE FROM public.project_task_phases WHERE project_task_phases.task_id = result_id;
  ELSE
    INSERT INTO public.project_task_phases(task_id, project_id, phase_id) VALUES (result_id, target_project, selected_phase)
      ON CONFLICT ON CONSTRAINT project_task_phases_pkey DO UPDATE SET phase_id = EXCLUDED.phase_id, project_id = EXCLUDED.project_id;
  END IF;
  RETURN result_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_save_project_task_with_phase(UUID, UUID, JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_project_task_with_phase(UUID, UUID, JSONB, UUID) TO authenticated;
COMMIT;
