-- Review and run manually after supabase_setup_project_spending_paid.sql.
-- Notes are internal and independent of payment status and budget totals.
BEGIN;

CREATE TABLE public.project_spending_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  shared_spending_id UUID UNIQUE,
  legacy_actual_id UUID UNIQUE REFERENCES public.project_budget_actuals(id) ON DELETE CASCADE,
  note TEXT NOT NULL CHECK (length(note) BETWEEN 1 AND 1000),
  CHECK ((shared_spending_id IS NULL) <> (legacy_actual_id IS NULL)),
  FOREIGN KEY (shared_spending_id, project_id)
    REFERENCES public.project_shared_spending(id, project_id) ON DELETE CASCADE
);
CREATE INDEX project_spending_notes_project_idx ON public.project_spending_notes(project_id, id);
ALTER TABLE public.project_spending_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_spending_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.project_spending_notes TO authenticated;
CREATE POLICY project_spending_notes_admin ON public.project_spending_notes
  FOR SELECT TO authenticated USING (public.is_active_app_admin());

CREATE FUNCTION public.admin_save_project_spending_note(
  target_project UUID, spending_id UUID, spending_type TEXT, note_text TEXT
) RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF note_text IS NULL OR length(note_text) > 1000 OR spending_type IS NULL OR spending_type NOT IN ('shared', 'legacy') THEN
    RAISE EXCEPTION 'Invalid note or spending type' USING ERRCODE = '22023';
  END IF;
  IF spending_type = 'shared' THEN
    PERFORM 1 FROM public.project_shared_spending s
      WHERE s.id = spending_id AND s.project_id = target_project FOR UPDATE;
  ELSE
    PERFORM 1 FROM public.project_budget_actuals a
      JOIN public.project_budget_lines l ON l.id = a.line_id
      WHERE a.id = spending_id AND l.project_id = target_project FOR UPDATE OF a;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Spending entry not found' USING ERRCODE = '22023'; END IF;

  IF spending_type = 'shared' THEN
    IF note_text = '' THEN
      DELETE FROM public.project_spending_notes WHERE project_id = target_project AND shared_spending_id = spending_id;
    ELSE
      INSERT INTO public.project_spending_notes(project_id, shared_spending_id, note)
        VALUES (target_project, spending_id, note_text)
        ON CONFLICT (shared_spending_id) DO UPDATE SET note = EXCLUDED.note;
    END IF;
  ELSE
    IF note_text = '' THEN
      DELETE FROM public.project_spending_notes WHERE project_id = target_project AND legacy_actual_id = spending_id;
    ELSE
      INSERT INTO public.project_spending_notes(project_id, legacy_actual_id, note)
        VALUES (target_project, spending_id, note_text)
        ON CONFLICT (legacy_actual_id) DO UPDATE SET note = EXCLUDED.note;
    END IF;
  END IF;
  RETURN note_text;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_save_project_spending_note(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_project_spending_note(UUID, UUID, TEXT, TEXT) TO authenticated;
COMMIT;
