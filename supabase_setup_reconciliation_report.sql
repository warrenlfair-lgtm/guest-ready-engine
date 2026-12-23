-- Review and run manually after manager reconciliation and weekly contract task billing.
-- Adds an admin-only report and a separately guarded reconciliation action.
BEGIN;

CREATE FUNCTION public.admin_reconciliation_report_page(after_task UUID DEFAULT NULL, page_size INTEGER DEFAULT 200)
RETURNS TABLE(task JSONB, task_eligible BOOLEAN, surcharge_eligible BOOLEAN, task_amount NUMERIC, surcharge_amount NUMERIC)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF page_size IS NULL OR page_size < 1 OR page_size > 200 THEN
    RAISE EXCEPTION 'Invalid page size' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT to_jsonb(t),
      public.manager_reconciliation_eligible(t.id, 'task'),
      public.manager_reconciliation_eligible(t.id, 'sds'),
      public.manager_reconciliation_amount(t.id, 'task'),
      public.manager_reconciliation_amount(t.id, 'sds')
    FROM public.cleaning_tasks t
    WHERE lower(COALESCE(t.status, '')) = 'completed'
      AND (after_task IS NULL OR t.id > after_task)
      AND ((t.invoiced IS DISTINCT FROM true AND t.invoice_id IS NULL AND t.invoiced_invoice_id IS NULL)
        OR (t.same_day_surcharge_reconciled IS DISTINCT FROM true AND t.same_day_surcharge_invoice_id IS NULL))
    ORDER BY t.id LIMIT page_size;
END;
$$;

CREATE FUNCTION public.admin_reconcile_report_item(target_task_id UUID, reconciliation_type TEXT, expected_amount NUMERIC)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE effective_amount NUMERIC;
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF reconciliation_type IS NULL OR reconciliation_type NOT IN ('task', 'sds') OR expected_amount IS NULL OR expected_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid reconciliation request' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.cleaning_tasks WHERE id = target_task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Task not found' USING ERRCODE = '22023'; END IF;
  IF public.manager_reconciliation_eligible(target_task_id, reconciliation_type) IS NOT TRUE THEN
    RAISE EXCEPTION 'Item is no longer eligible. Refresh the report.' USING ERRCODE = '22023';
  END IF;
  effective_amount := public.manager_reconciliation_amount(target_task_id, reconciliation_type);
  IF effective_amount IS DISTINCT FROM expected_amount THEN
    RAISE EXCEPTION 'Charge changed. Refresh the report before reconciling.' USING ERRCODE = '22023';
  END IF;
  IF reconciliation_type = 'task' THEN
    UPDATE public.cleaning_tasks
    SET invoiced = true,
        charge = CASE WHEN COALESCE(service_branch, 'pool') = 'lawn' AND COALESCE(charge, 0) <= 0
          THEN effective_amount ELSE charge END
    WHERE id = target_task_id;
  ELSE
    UPDATE public.cleaning_tasks
    SET same_day_surcharge_reconciled = true, same_day_surcharge_reconciled_at = now(),
        same_day_surcharge_amount = CASE WHEN COALESCE(same_day_surcharge_amount, 0) <= 0
          THEN effective_amount ELSE same_day_surcharge_amount END
    WHERE id = target_task_id;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_reconciliation_report_page(UUID, INTEGER),
  public.admin_reconcile_report_item(UUID, TEXT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reconciliation_report_page(UUID, INTEGER),
  public.admin_reconcile_report_item(UUID, TEXT, NUMERIC) TO authenticated;
COMMIT;
