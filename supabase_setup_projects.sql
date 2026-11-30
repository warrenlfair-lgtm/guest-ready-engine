-- Review and run manually after the role-based access and company profile migrations.
-- No existing application tables or policies are changed.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS supabase_vault WITH SCHEMA vault;

DO $$
BEGIN
  IF to_regprocedure('extensions.digest(text,text)') IS NULL OR to_regprocedure('extensions.gen_random_bytes(integer)') IS NULL THEN
    RAISE EXCEPTION 'pgcrypto must be installed in the extensions schema; review the existing Supabase extension configuration';
  END IF;
END;
$$;

CREATE TABLE public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 10000),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date >= start_date),
  approved_amount NUMERIC(12,2) NOT NULL CHECK (approved_amount >= 0),
  status TEXT NOT NULL CHECK (status IN ('Planning', 'Awaiting Approval', 'Scheduled', 'In Progress', 'On Hold', 'Completed')),
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.project_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 10000),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date >= start_date),
  assigned_crew TEXT NOT NULL DEFAULT '' CHECK (length(assigned_crew) <= 200),
  color TEXT NOT NULL CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  status TEXT NOT NULL CHECK (status IN ('Pending', 'In Progress', 'Completed', 'On Hold')),
  customer_visible BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.project_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  update_date DATE NOT NULL,
  body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 10000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.project_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  object_path TEXT NOT NULL UNIQUE,
  caption TEXT NOT NULL DEFAULT '' CHECK (length(caption) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (object_path LIKE project_id::TEXT || '/%')
);

CREATE TABLE public.project_portal_links (
  project_id UUID PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  token_hash BYTEA NOT NULL UNIQUE,
  token_secret_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX projects_property_idx ON public.projects(property_id);
CREATE INDEX project_tasks_project_dates_idx ON public.project_tasks(project_id, start_date, end_date);
CREATE INDEX project_updates_project_date_idx ON public.project_updates(project_id, update_date DESC, created_at DESC);
CREATE INDEX project_photos_project_idx ON public.project_photos(project_id, created_at DESC);

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_portal_links ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.projects, public.project_tasks, public.project_updates, public.project_photos, public.project_portal_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.projects TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_tasks, public.project_updates, public.project_photos TO authenticated;
CREATE POLICY projects_admin ON public.projects FOR ALL TO authenticated USING (public.is_active_app_admin()) WITH CHECK (public.is_active_app_admin());
CREATE POLICY project_tasks_admin ON public.project_tasks FOR ALL TO authenticated USING (public.is_active_app_admin()) WITH CHECK (public.is_active_app_admin());
CREATE POLICY project_updates_admin ON public.project_updates FOR ALL TO authenticated USING (public.is_active_app_admin()) WITH CHECK (public.is_active_app_admin());
CREATE POLICY project_photos_admin ON public.project_photos FOR ALL TO authenticated USING (public.is_active_app_admin()) WITH CHECK (public.is_active_app_admin());

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('project-photos', 'project-photos', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
;
CREATE POLICY project_photos_storage_admin ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'project-photos' AND public.is_active_app_admin())
  WITH CHECK (bucket_id = 'project-photos' AND public.is_active_app_admin());

-- A single active link per project. Vault allows an admin to copy the same link later.
CREATE FUNCTION public.admin_project_portal_link(target_project UUID, action TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, vault
AS $$
DECLARE link public.project_portal_links%ROWTYPE; token TEXT; secret UUID;
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF action IS NULL OR action NOT IN ('get', 'generate', 'revoke') THEN RAISE EXCEPTION 'Invalid action' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.projects WHERE id = target_project AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active project not found' USING ERRCODE = '22023'; END IF;
  SELECT * INTO link FROM public.project_portal_links WHERE project_id = target_project;
  IF action = 'get' THEN
    IF link.project_id IS NULL THEN RETURN NULL; END IF;
    SELECT decrypted_secret INTO token FROM vault.decrypted_secrets WHERE id = link.token_secret_id;
    IF token IS NULL OR extensions.digest(token, 'sha256') <> link.token_hash THEN
      RAISE EXCEPTION 'Project link token unavailable' USING ERRCODE = '22023';
    END IF;
    RETURN token;
  END IF;
  IF link.project_id IS NOT NULL THEN
    DELETE FROM public.project_portal_links WHERE project_id = target_project;
    DELETE FROM vault.secrets WHERE id = link.token_secret_id;
  END IF;
  IF action = 'revoke' THEN RETURN NULL; END IF;
  token := encode(extensions.gen_random_bytes(16), 'hex');
  secret := vault.create_secret(token, NULL, 'Customer project portal token');
  INSERT INTO public.project_portal_links(project_id, token_hash, token_secret_id)
  VALUES (target_project, extensions.digest(token, 'sha256'), secret);
  RETURN token;
END;
$$;

-- Archive also revokes the link and removes its Vault secret.
CREATE FUNCTION public.admin_archive_project(target_project UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, vault
AS $$
DECLARE secret UUID;
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  UPDATE public.projects SET archived_at = now() WHERE id = target_project AND archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active project not found' USING ERRCODE = '22023'; END IF;
  DELETE FROM public.project_portal_links WHERE project_id = target_project RETURNING token_secret_id INTO secret;
  IF secret IS NOT NULL THEN DELETE FROM vault.secrets WHERE id = secret; END IF;
END;
$$;

CREATE FUNCTION public.customer_project_data(portal_token TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions
AS $$
  SELECT jsonb_build_object(
    'name', p.name, 'property_name', prop.property_name, 'status', p.status,
    'approved_amount', p.approved_amount, 'start_date', p.start_date, 'end_date', p.end_date,
    'tasks', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'name', t.name, 'description', t.description, 'start_date', t.start_date,
      'end_date', t.end_date, 'color', t.color, 'status', t.status
    ) ORDER BY t.start_date, t.created_at) FROM public.project_tasks t
      WHERE t.project_id = p.id AND t.customer_visible), '[]'::jsonb),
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

-- Only the server-side photo function can resolve an object path, after validating the token.
CREATE FUNCTION public.project_portal_photo_path(portal_token TEXT, photo_id UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions
AS $$
  SELECT ph.object_path FROM public.project_portal_links l
  JOIN public.projects p ON p.id = l.project_id AND p.archived_at IS NULL
  JOIN public.project_photos ph ON ph.project_id = p.id
  WHERE ph.id = photo_id AND portal_token ~ '^[0-9a-f]{32}$'
    AND l.token_hash = extensions.digest(portal_token, 'sha256');
$$;

REVOKE ALL ON FUNCTION public.admin_project_portal_link(UUID, TEXT), public.admin_archive_project(UUID),
  public.customer_project_data(TEXT), public.project_portal_photo_path(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_project_portal_link(UUID, TEXT), public.admin_archive_project(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.customer_project_data(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.project_portal_photo_path(TEXT, UUID) TO service_role;
COMMIT;
