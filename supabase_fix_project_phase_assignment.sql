-- Review and run manually if supabase_setup_project_phases.sql was already applied.
-- Replaces only the save function; existing projects, tasks and phases are preserved.
BEGIN;
CREATE OR REPLACE FUNCTION public.admin_save_project_task_with_phase(target_project UUID, task_id UUID, task_data JSONB, selected_phase UUID)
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
COMMIT;
