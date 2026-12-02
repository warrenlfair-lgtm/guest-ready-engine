-- Review and run manually after supabase_setup_projects.sql.
-- Unscheduled tasks remain internal, including when marked customer-visible.
BEGIN;

ALTER TABLE public.project_tasks
  ALTER COLUMN start_date DROP NOT NULL,
  ALTER COLUMN end_date DROP NOT NULL,
  ADD CONSTRAINT project_tasks_date_pair_check
    CHECK ((start_date IS NULL AND end_date IS NULL) OR
           (start_date IS NOT NULL AND end_date IS NOT NULL AND end_date >= start_date));

CREATE OR REPLACE FUNCTION public.customer_project_data(portal_token TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions
AS $$
  SELECT jsonb_build_object(
    'name', p.name, 'property_name', prop.property_name, 'status', p.status,
    'approved_amount', p.approved_amount, 'start_date', p.start_date, 'end_date', p.end_date,
    'tasks', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'name', t.name, 'description', t.description, 'start_date', t.start_date,
      'end_date', t.end_date, 'color', t.color, 'status', t.status
    ) ORDER BY t.start_date, t.created_at) FROM public.project_tasks t
      WHERE t.project_id = p.id AND t.customer_visible
        AND t.start_date IS NOT NULL AND t.end_date IS NOT NULL), '[]'::jsonb),
    'updates', COALESCE((SELECT jsonb_agg(jsonb_build_object('update_date', u.update_date, 'body', u.body)
      ORDER BY u.update_date DESC, u.created_at DESC) FROM public.project_updates u WHERE u.project_id = p.id), '[]'::jsonb),
    'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'caption', ph.caption)
      ORDER BY ph.created_at DESC) FROM public.project_photos ph WHERE ph.project_id = p.id), '[]'::jsonb),
    'branding', (SELECT jsonb_build_object('phone', c.phone_number, 'email', c.email,
      'logo', c.guest_ready_logo_url) FROM public.company_profile c WHERE c.id = 1)
  )
  FROM public.project_portal_links l
  JOIN public.projects p ON p.id = l.project_id AND p.archived_at IS NULL
  JOIN public.properties prop ON prop.id = p.property_id
  WHERE portal_token ~ '^[0-9a-f]{32}$' AND l.token_hash = extensions.digest(portal_token, 'sha256');
$$;

COMMIT;
