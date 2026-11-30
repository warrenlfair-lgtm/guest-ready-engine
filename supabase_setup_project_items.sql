-- Run manually after supabase_setup_projects.sql. No existing tables or functions are changed.
BEGIN;

CREATE TABLE public.project_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('Risk', 'Constraint', 'Dependency', 'Blocker', 'Issue', 'Critical Path', 'Contingency')),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 10000),
  response TEXT NOT NULL DEFAULT '' CHECK (length(response) <= 10000),
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Monitoring', 'Resolved')),
  target_date DATE,
  customer_visible BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX project_items_project_updated_idx ON public.project_items(project_id, updated_at DESC, id);
ALTER TABLE public.project_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_items TO authenticated;
CREATE POLICY project_items_admin ON public.project_items FOR ALL TO authenticated
  USING (public.is_active_app_admin()) WITH CHECK (public.is_active_app_admin());

CREATE FUNCTION public.project_items_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER project_items_updated_at BEFORE UPDATE ON public.project_items
  FOR EACH ROW EXECUTE FUNCTION public.project_items_set_updated_at();

-- NULL means an invalid or revoked link; [] means a valid project with no shared items.
CREATE FUNCTION public.customer_project_items(portal_token TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions
AS $$
  SELECT COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'category', item.category, 'title', item.title, 'description', item.description,
      'response', item.response, 'status', item.status, 'target_date', item.target_date
    ) ORDER BY item.updated_at DESC, item.id)
    FROM public.project_items item
    WHERE item.project_id = project.id AND item.customer_visible IS TRUE
  ), '[]'::jsonb)
  FROM public.project_portal_links link
  JOIN public.projects project ON project.id = link.project_id AND project.archived_at IS NULL
  WHERE portal_token ~ '^[0-9a-f]{32}$'
    AND link.token_hash = extensions.digest(portal_token, 'sha256');
$$;

REVOKE ALL ON FUNCTION public.customer_project_items(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_project_items(TEXT) TO anon, authenticated;
COMMIT;
