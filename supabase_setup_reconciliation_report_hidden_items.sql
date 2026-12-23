-- Review and run manually after supabase_setup_reconciliation_report.sql.
-- Hiding an item affects only the Needs Reconciliation report.
BEGIN;

CREATE TABLE public.reconciliation_report_hidden_items (
  task_id UUID PRIMARY KEY REFERENCES public.cleaning_tasks(id) ON DELETE CASCADE,
  task_hidden BOOLEAN NOT NULL DEFAULT false,
  surcharge_hidden BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id)
);

ALTER TABLE public.reconciliation_report_hidden_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reconciliation_report_hidden_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.reconciliation_report_hidden_items TO authenticated;
CREATE POLICY reconciliation_report_hidden_items_admin_read
  ON public.reconciliation_report_hidden_items FOR SELECT TO authenticated
  USING (public.is_active_app_admin());

CREATE FUNCTION public.admin_set_reconciliation_report_hidden(
  target_task_id UUID, reconciliation_type TEXT, hide_item BOOLEAN
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE task_row public.cleaning_tasks%ROWTYPE;
BEGIN
  IF public.is_active_app_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF reconciliation_type IS NULL OR reconciliation_type NOT IN ('task', 'sds') OR hide_item IS NULL THEN
    RAISE EXCEPTION 'Invalid report item' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO task_row FROM public.cleaning_tasks WHERE id = target_task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Task not found' USING ERRCODE = '22023'; END IF;
  IF hide_item AND (lower(COALESCE(task_row.status, '')) <> 'completed'
    OR (reconciliation_type = 'task' AND (task_row.invoiced IS TRUE OR task_row.invoice_id IS NOT NULL OR task_row.invoiced_invoice_id IS NOT NULL))
    OR (reconciliation_type = 'sds' AND (task_row.same_day_surcharge_reconciled IS TRUE OR task_row.same_day_surcharge_invoice_id IS NOT NULL))) THEN
    RAISE EXCEPTION 'Item is no longer available in the report. Refresh and try again.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.reconciliation_report_hidden_items (task_id, task_hidden, surcharge_hidden, updated_by)
  VALUES (target_task_id, reconciliation_type = 'task' AND hide_item, reconciliation_type = 'sds' AND hide_item, auth.uid())
  ON CONFLICT (task_id) DO UPDATE SET
    task_hidden = CASE WHEN reconciliation_type = 'task' THEN hide_item ELSE reconciliation_report_hidden_items.task_hidden END,
    surcharge_hidden = CASE WHEN reconciliation_type = 'sds' THEN hide_item ELSE reconciliation_report_hidden_items.surcharge_hidden END,
    updated_at = now(), updated_by = auth.uid();
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_reconciliation_report_hidden(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_reconciliation_report_hidden(UUID, TEXT, BOOLEAN) TO authenticated;
COMMIT;
