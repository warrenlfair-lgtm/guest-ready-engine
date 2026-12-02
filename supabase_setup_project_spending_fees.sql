-- Review and run manually after supabase_setup_project_shared_spending.sql.
-- Existing spending is preserved; only the aggregate is exposed to valid portal links.
BEGIN;

ALTER TABLE public.project_shared_spending
  ADD COLUMN fee NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (fee >= 0);

CREATE TABLE public.project_legacy_spending_fees (
  id UUID PRIMARY KEY REFERENCES public.project_budget_actuals(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  fee NUMERIC(12,2) NOT NULL CHECK (fee >= 0)
);
CREATE INDEX project_legacy_spending_fees_project_idx ON public.project_legacy_spending_fees(project_id, id);
ALTER TABLE public.project_legacy_spending_fees ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_legacy_spending_fees FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.project_legacy_spending_fees TO authenticated;
CREATE POLICY project_legacy_spending_fees_admin ON public.project_legacy_spending_fees
  FOR SELECT TO authenticated USING (public.is_active_app_admin());

CREATE FUNCTION public.admin_save_project_shared_spending_with_fee(
  target_project UUID, spending_id UUID, task_ids UUID[], spending_amount NUMERIC, spending_fee NUMERIC
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE result_id UUID;
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF spending_fee IS NULL OR spending_fee < 0 OR spending_fee > 9999999999.99 OR spending_fee <> round(spending_fee, 2)
    THEN RAISE EXCEPTION 'Invalid spending fee' USING ERRCODE = '22023'; END IF;
  result_id := public.admin_save_project_shared_spending(target_project, spending_id, task_ids, spending_amount);
  UPDATE public.project_shared_spending SET fee = spending_fee WHERE id = result_id AND project_id = target_project;
  RETURN result_id;
END;
$$;

CREATE FUNCTION public.admin_save_project_legacy_spending_with_fee(
  target_project UUID, spending_id UUID, spending_amount NUMERIC, spending_fee NUMERIC
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF spending_amount IS NULL OR spending_amount <= 0 OR spending_amount > 9999999999.99 OR spending_amount <> round(spending_amount, 2)
    OR spending_fee IS NULL OR spending_fee < 0 OR spending_fee > 9999999999.99 OR spending_fee <> round(spending_fee, 2)
    THEN RAISE EXCEPTION 'Invalid spending amount or fee' USING ERRCODE = '22023'; END IF;
  UPDATE public.project_budget_actuals a SET amount = spending_amount
    FROM public.project_budget_lines l
    WHERE a.id = spending_id AND a.line_id = l.id AND l.project_id = target_project;
  IF NOT FOUND THEN RAISE EXCEPTION 'Spending entry not found' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.project_legacy_spending_fees(id, project_id, fee) VALUES (spending_id, target_project, spending_fee)
    ON CONFLICT (id) DO UPDATE SET fee = EXCLUDED.fee, project_id = EXCLUDED.project_id;
END;
$$;

CREATE FUNCTION public.customer_project_spending(portal_token TEXT)
RETURNS NUMERIC LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions
AS $$
  SELECT
    COALESCE((SELECT sum(a.amount + COALESCE(f.fee, 0))
      FROM public.project_budget_lines b JOIN public.project_budget_actuals a ON a.line_id = b.id
      LEFT JOIN public.project_legacy_spending_fees f ON f.id = a.id AND f.project_id = b.project_id
      WHERE b.project_id = p.id), 0)
    + COALESCE((SELECT sum(s.amount + s.fee) FROM public.project_shared_spending s WHERE s.project_id = p.id), 0)
  FROM public.project_portal_links l
  JOIN public.projects p ON p.id = l.project_id AND p.archived_at IS NULL
  WHERE portal_token ~ '^[0-9a-f]{32}$' AND l.token_hash = extensions.digest(portal_token, 'sha256');
$$;

REVOKE ALL ON FUNCTION public.admin_save_project_shared_spending_with_fee(UUID, UUID, UUID[], NUMERIC, NUMERIC),
  public.admin_save_project_legacy_spending_with_fee(UUID, UUID, NUMERIC, NUMERIC),
  public.customer_project_spending(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_project_shared_spending_with_fee(UUID, UUID, UUID[], NUMERIC, NUMERIC),
  public.admin_save_project_legacy_spending_with_fee(UUID, UUID, NUMERIC, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.customer_project_spending(TEXT) TO anon, authenticated;
COMMIT;