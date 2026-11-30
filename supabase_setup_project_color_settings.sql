-- Run manually after supabase_setup_projects.sql. Existing tasks are not modified.
BEGIN;

CREATE TABLE public.project_color_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  presets JSONB NOT NULL
);

INSERT INTO public.project_color_settings (id, presets) VALUES (1, '[
  {"name":"Blue — Demolition / floor elevation","color":"#2563eb"},
  {"name":"Green — Flooring / finishing","color":"#16a34a"},
  {"name":"Purple — Room additions / conversions","color":"#9333ea"},
  {"name":"Red — Repairs","color":"#dc2626"},
  {"name":"Orange — Electrical","color":"#ea580c"},
  {"name":"Gray — Punch-list / contingency","color":"#64748b"}
]'::jsonb);

ALTER TABLE public.project_color_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_color_settings FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.admin_get_project_color_settings()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE result JSONB;
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object('revision', revision, 'presets', presets) INTO result
  FROM public.project_color_settings WHERE id = 1;
  IF result IS NULL THEN RAISE EXCEPTION 'Project color settings not found'; END IF;
  RETURN result;
END;
$$;

CREATE FUNCTION public.admin_save_project_color_settings(next_presets JSONB, expected_revision INTEGER)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE item JSONB; normalized JSONB; result JSONB;
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(next_presets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Presets must be an array' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(next_presets) <> 6 THEN
    RAISE EXCEPTION 'Exactly six color presets are required' USING ERRCODE = '22023';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(next_presets) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
      OR jsonb_typeof(item->'name') IS DISTINCT FROM 'string'
      OR jsonb_typeof(item->'color') IS DISTINCT FROM 'string'
      OR length(btrim(item->>'name')) NOT BETWEEN 1 AND 120
      OR item->>'color' !~ '^#[0-9a-fA-F]{6}$' THEN
      RAISE EXCEPTION 'Each preset needs a name and a valid color' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  SELECT jsonb_agg(jsonb_build_object('name', btrim(value->>'name'), 'color', lower(value->>'color')) ORDER BY ord)
    INTO normalized FROM jsonb_array_elements(next_presets) WITH ORDINALITY AS entries(value, ord);
  UPDATE public.project_color_settings
    SET presets = normalized, revision = revision + 1
    WHERE id = 1 AND revision = expected_revision
    RETURNING jsonb_build_object('revision', revision, 'presets', presets) INTO result;
  IF result IS NULL THEN
    RAISE EXCEPTION 'Settings changed or are unavailable. Reload settings before saving again.' USING ERRCODE = '40001';
  END IF;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_project_color_settings(), public.admin_save_project_color_settings(JSONB, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_project_color_settings(), public.admin_save_project_color_settings(JSONB, INTEGER) TO authenticated;
COMMIT;
