-- Pending approval. Apply as one transaction in the project's SQL Editor.
BEGIN;
CREATE OR REPLACE FUNCTION public.workos_reserve(p_org uuid, p_job uuid, p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
j jobs; m inventory; result job_materials; qty numeric(12,3) := (p_data->>'quantity_required')::numeric;
BEGIN
SELECT * INTO STRICT j FROM jobs WHERE organization_id=p_org AND id=p_job FOR UPDATE;
IF j.status IN ('completed','cancelled') THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Job is closed'; END IF;
UPDATE inventory SET quantity_reserved=quantity_reserved+qty WHERE organization_id=p_org AND id=(p_data->>'inventory_id')::uuid
 AND is_active AND qty>0 AND quantity_available-quantity_reserved>=qty RETURNING * INTO m;
IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Insufficient free stock'; END IF;
INSERT INTO job_materials(organization_id,job_id,inventory_id,quantity_required,quantity_reserved,unit_price,status,notes)
 VALUES(p_org,p_job,m.id,qty,qty,m.selling_price,'reserved',p_data->>'notes') RETURNING * INTO result;
RETURN to_jsonb(result);
END;
$$;
REVOKE ALL ON FUNCTION public.workos_reserve(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workos_reserve(uuid, uuid, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.workos_create_job(p_org uuid, p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
j jobs; s services; m service_materials; data jobs;
BEGIN
data := jsonb_populate_record(NULL::jobs,p_data);
SELECT * INTO STRICT s FROM services WHERE organization_id=p_org AND id=data.service_id AND is_active FOR SHARE;
PERFORM 1 FROM customers WHERE organization_id=p_org AND id=data.customer_id AND is_active FOR SHARE;
IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Customer unavailable'; END IF;
INSERT INTO jobs(organization_id,job_code,title,customer_id,service_id,description,priority,service_address,city,postal_code,requested_at,preferred_start_at,estimated_duration_minutes,estimated_amount,customer_notes,internal_notes)
 VALUES(p_org,data.job_code,data.title,data.customer_id,s.id,data.description,coalesce(data.priority,'normal'),data.service_address,data.city,data.postal_code,coalesce(data.requested_at,now()),data.preferred_start_at,coalesce(data.estimated_duration_minutes,s.estimated_duration_minutes),coalesce(data.estimated_amount,s.base_price),data.customer_notes,data.internal_notes) RETURNING * INTO j;
FOR m IN SELECT * FROM service_materials WHERE organization_id=p_org AND service_id=s.id AND NOT is_optional ORDER BY inventory_id LOOP
 PERFORM workos_reserve(p_org,j.id,jsonb_build_object('inventory_id',m.inventory_id,'quantity_required',m.required_quantity));
END LOOP;
INSERT INTO job_updates(organization_id,job_id,message,new_status,update_type) VALUES(p_org,j.id,'Job created','pending','status_change');
RETURN to_jsonb(j);
END;
$$;
REVOKE ALL ON FUNCTION public.workos_create_job(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workos_create_job(uuid, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.workos_assign(p_org uuid, p_job uuid, p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
j jobs; a job_assignments;
BEGIN
SELECT * INTO STRICT j FROM jobs WHERE organization_id=p_org AND id=p_job FOR UPDATE;
IF j.status IN ('completed','cancelled') THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Job is closed'; END IF;
PERFORM 1 FROM employees WHERE organization_id=p_org AND id=(p_data->>'employee_id')::uuid AND is_active AND availability_status='available' FOR SHARE;
IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Technician unavailable'; END IF;
INSERT INTO job_assignments(organization_id,job_id,employee_id,assignment_role,status,assigned_at,notes)
 VALUES(p_org,p_job,(p_data->>'employee_id')::uuid,coalesce(p_data->>'assignment_role','primary'),'assigned',now(),p_data->>'notes') RETURNING * INTO a;
RETURN to_jsonb(a);
END;
$$;
REVOKE ALL ON FUNCTION public.workos_assign(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workos_assign(uuid, uuid, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.workos_status(p_org uuid, p_job uuid, p_status text, p_message text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
j jobs; m job_materials; result jobs;
BEGIN
SELECT * INTO STRICT j FROM jobs WHERE organization_id=p_org AND id=p_job FOR UPDATE;
IF NOT (CASE j.status
 WHEN 'pending' THEN p_status IN ('awaiting_approval','approved','scheduled','assigned','cancelled')
 WHEN 'awaiting_approval' THEN p_status IN ('approved','cancelled')
 WHEN 'approved' THEN p_status IN ('scheduled','assigned','cancelled')
 WHEN 'scheduled' THEN p_status IN ('assigned','in_progress','cancelled')
 WHEN 'assigned' THEN p_status IN ('scheduled','in_progress','cancelled')
 WHEN 'in_progress' THEN p_status IN ('on_hold','completed','cancelled')
 WHEN 'on_hold' THEN p_status IN ('in_progress','cancelled')
 ELSE false END) THEN RAISE EXCEPTION 'Invalid job status transition'; END IF;
IF p_status IN ('completed','cancelled') THEN
 FOR m IN SELECT * FROM job_materials WHERE organization_id=p_org AND job_id=j.id AND quantity_reserved>0 ORDER BY inventory_id FOR UPDATE LOOP
  UPDATE inventory SET quantity_reserved=quantity_reserved-m.quantity_reserved,
   quantity_available=quantity_available-CASE WHEN p_status='completed' THEN m.quantity_reserved ELSE 0 END
   WHERE organization_id=p_org AND id=m.inventory_id;
  UPDATE job_materials SET quantity_used=quantity_used+CASE WHEN p_status='completed' THEN quantity_reserved ELSE 0 END,
   quantity_reserved=0,status=CASE WHEN p_status='completed' THEN 'consumed' ELSE 'cancelled' END WHERE organization_id=p_org AND id=m.id;
 END LOOP;
 UPDATE job_assignments SET status=p_status,completed_at=CASE WHEN p_status='completed' THEN now() END
 WHERE organization_id=p_org AND job_id=j.id AND status NOT IN ('rejected','completed','cancelled');
 UPDATE appointments SET status=p_status WHERE organization_id=p_org AND job_id=j.id AND status IN ('proposed','scheduled','confirmed','in_progress');
END IF;
UPDATE jobs SET status=p_status,started_at=CASE WHEN p_status='in_progress' THEN coalesce(started_at,now()) ELSE started_at END,
 completed_at=CASE WHEN p_status='completed' THEN now() ELSE completed_at END,
 cancellation_reason=CASE WHEN p_status='cancelled' THEN p_message ELSE cancellation_reason END WHERE organization_id=p_org AND id=j.id RETURNING * INTO result;
INSERT INTO job_updates(organization_id,job_id,previous_status,new_status,message,update_type)
 VALUES(p_org,j.id,j.status,p_status,coalesce(nullif(p_message,''),j.status||' → '||p_status),'status_change');
RETURN to_jsonb(result);
END;
$$;
REVOKE ALL ON FUNCTION public.workos_status(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workos_status(uuid, uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.workos_quotation(p_org uuid, p_id uuid, p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
doc quotations; j jobs; q quotations; s services; lines jsonb := p_data->'items'; entry jsonb;
sub numeric := 0; gst numeric := 0; discount numeric(14,2); cost numeric; rate numeric; position integer:=0;
BEGIN

IF p_id IS NOT NULL THEN
 SELECT * INTO STRICT doc FROM quotations WHERE organization_id=p_org AND id=p_id FOR UPDATE;
 IF doc.status<>'draft' THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Document cannot be edited'; END IF;
END IF;
SELECT * INTO STRICT j FROM jobs WHERE organization_id=p_org AND id=coalesce(doc.job_id,(p_data->>'job_id')::uuid) FOR SHARE;
SELECT * INTO STRICT s FROM services WHERE organization_id=p_org AND id=j.service_id;

IF lines IS NULL THEN
 IF p_id IS NOT NULL THEN
  SELECT jsonb_agg(to_jsonb(i) ORDER BY sort_order,id) INTO lines FROM quotation_items i WHERE organization_id=p_org AND quotation_id=p_id;
 ELSE
  lines:=jsonb_build_array(jsonb_build_object('item_type','service','service_id',s.id,'item_name',s.name,'quantity',1,'unit_price',s.base_price)) ||
   coalesce((SELECT jsonb_agg(jsonb_build_object('item_type','material','inventory_id',i.id,'item_name',i.name,'unit',i.unit,'quantity',m.quantity_required,'unit_price',m.unit_price) ORDER BY i.id)
     FROM job_materials m JOIN inventory i ON i.id=m.inventory_id AND i.organization_id=m.organization_id
     WHERE m.organization_id=p_org AND m.job_id=j.id AND m.status<>'cancelled'),'[]'::jsonb);
 END IF;
END IF;
IF lines IS NULL OR jsonb_array_length(lines)=0 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Document requires items'; END IF;
discount:=coalesce(q.discount_amount,(p_data->>'discount_amount')::numeric,doc.discount_amount,0);
FOR entry IN SELECT value FROM jsonb_array_elements(lines) LOOP
 cost:=round((entry->>'quantity')::numeric*(entry->>'unit_price')::numeric,2);
 sub:=sub+cost;
 rate:=s.tax_percentage;
 IF entry->>'service_id' IS NOT NULL THEN
  SELECT tax_percentage INTO STRICT rate FROM services WHERE organization_id=p_org AND id=(entry->>'service_id')::uuid;
 END IF;
 gst:=gst+cost*rate/100;
END LOOP;
IF discount<0 OR discount>sub THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Invalid discount'; END IF;
gst:=CASE WHEN sub>0 THEN round(gst*(sub-discount)/sub,2) ELSE 0 END;

IF p_id IS NULL THEN
 INSERT INTO quotations(organization_id,job_id,customer_id,quotation_number,currency,valid_until,subtotal,discount_amount,tax_amount,notes,terms_and_conditions)
 VALUES(p_org,j.id,j.customer_id,'QT-'||gen_random_uuid(),coalesce(q.currency,(SELECT currency FROM organizations WHERE id=p_org)),(p_data->>'valid_until')::date,sub,discount,gst,p_data->>'notes',p_data->>'terms_and_conditions') RETURNING * INTO doc;
ELSE
 IF NOT (p_data ? 'items' OR p_data ? 'discount_amount') THEN
   sub:=doc.subtotal; gst:=doc.tax_amount;
  END IF;
  UPDATE quotations SET valid_until=coalesce((p_data->>'valid_until')::date,doc.valid_until),subtotal=sub,discount_amount=discount,tax_amount=gst,
 notes=coalesce(p_data->>'notes',doc.notes),terms_and_conditions=coalesce(p_data->>'terms_and_conditions',doc.terms_and_conditions)
 WHERE organization_id=p_org AND id=p_id RETURNING * INTO doc;
 DELETE FROM quotation_items WHERE organization_id=p_org AND quotation_id=doc.id;
END IF;
FOR entry IN SELECT value FROM jsonb_array_elements(lines) LOOP
 INSERT INTO quotation_items(organization_id,quotation_id,item_type,item_name,description,service_id,inventory_id,quantity,unit,unit_price,sort_order)
 VALUES(p_org,doc.id,entry->>'item_type',entry->>'item_name',entry->>'description',(entry->>'service_id')::uuid,(entry->>'inventory_id')::uuid,(entry->>'quantity')::numeric,coalesce(entry->>'unit','unit'),(entry->>'unit_price')::numeric,position);
 position:=position+1;
END LOOP;
RETURN to_jsonb(doc);
END;
$$;
REVOKE ALL ON FUNCTION public.workos_quotation(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workos_quotation(uuid, uuid, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.workos_invoice(p_org uuid, p_id uuid, p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
doc invoices; j jobs; q quotations; s services; lines jsonb := p_data->'items'; entry jsonb;
sub numeric := 0; gst numeric := 0; discount numeric(14,2); cost numeric; rate numeric; position integer:=0;
BEGIN

IF p_id IS NOT NULL THEN
 SELECT * INTO STRICT doc FROM invoices WHERE organization_id=p_org AND id=p_id FOR UPDATE;
 IF doc.status<>'draft' OR doc.quotation_id IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Document cannot be edited'; END IF;
END IF;
SELECT * INTO STRICT j FROM jobs WHERE organization_id=p_org AND id=coalesce(doc.job_id,(p_data->>'job_id')::uuid) FOR SHARE;
SELECT * INTO STRICT s FROM services WHERE organization_id=p_org AND id=j.service_id;
IF p_data->>'quotation_id' IS NOT NULL THEN
 SELECT * INTO STRICT q FROM quotations WHERE organization_id=p_org AND id=(p_data->>'quotation_id')::uuid AND job_id=j.id AND customer_id=j.customer_id AND status='accepted' FOR SHARE;
 SELECT jsonb_agg(to_jsonb(i) ORDER BY sort_order,id) INTO lines FROM quotation_items i WHERE organization_id=p_org AND quotation_id=q.id;
END IF;
IF lines IS NULL THEN
 IF p_id IS NOT NULL THEN
  SELECT jsonb_agg(to_jsonb(i) ORDER BY sort_order,id) INTO lines FROM invoice_items i WHERE organization_id=p_org AND invoice_id=p_id;
 ELSE
  lines:=jsonb_build_array(jsonb_build_object('item_type','service','service_id',s.id,'item_name',s.name,'quantity',1,'unit_price',s.base_price)) ||
   coalesce((SELECT jsonb_agg(jsonb_build_object('item_type','material','inventory_id',i.id,'item_name',i.name,'unit',i.unit,'quantity',m.quantity_required,'unit_price',m.unit_price) ORDER BY i.id)
     FROM job_materials m JOIN inventory i ON i.id=m.inventory_id AND i.organization_id=m.organization_id
     WHERE m.organization_id=p_org AND m.job_id=j.id AND m.status<>'cancelled'),'[]'::jsonb);
 END IF;
END IF;
IF lines IS NULL OR jsonb_array_length(lines)=0 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Document requires items'; END IF;
discount:=coalesce(q.discount_amount,(p_data->>'discount_amount')::numeric,doc.discount_amount,0);
FOR entry IN SELECT value FROM jsonb_array_elements(lines) LOOP
 cost:=round((entry->>'quantity')::numeric*(entry->>'unit_price')::numeric,2);
 sub:=sub+cost;
 rate:=s.tax_percentage;
 IF entry->>'service_id' IS NOT NULL THEN
  SELECT tax_percentage INTO STRICT rate FROM services WHERE organization_id=p_org AND id=(entry->>'service_id')::uuid;
 END IF;
 gst:=gst+cost*rate/100;
END LOOP;
IF discount<0 OR discount>sub THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Invalid discount'; END IF;
gst:=CASE WHEN sub>0 THEN round(gst*(sub-discount)/sub,2) ELSE 0 END;
IF q.id IS NOT NULL THEN gst:=q.tax_amount; sub:=q.subtotal; END IF;
IF p_id IS NULL THEN
 INSERT INTO invoices(organization_id,job_id,customer_id,invoice_number,currency,due_date,subtotal,discount_amount,tax_amount,notes,terms_and_conditions,quotation_id)
 VALUES(p_org,j.id,j.customer_id,'INV-'||gen_random_uuid(),coalesce(q.currency,(SELECT currency FROM organizations WHERE id=p_org)),(p_data->>'due_date')::date,sub,discount,gst,p_data->>'notes',p_data->>'terms_and_conditions',q.id) RETURNING * INTO doc;
ELSE
 IF NOT (p_data ? 'items' OR p_data ? 'discount_amount') THEN
   sub:=doc.subtotal; gst:=doc.tax_amount;
  END IF;
  UPDATE invoices SET due_date=coalesce((p_data->>'due_date')::date,doc.due_date),subtotal=sub,discount_amount=discount,tax_amount=gst,
 notes=coalesce(p_data->>'notes',doc.notes),terms_and_conditions=coalesce(p_data->>'terms_and_conditions',doc.terms_and_conditions)
 WHERE organization_id=p_org AND id=p_id RETURNING * INTO doc;
 DELETE FROM invoice_items WHERE organization_id=p_org AND invoice_id=doc.id;
END IF;
FOR entry IN SELECT value FROM jsonb_array_elements(lines) LOOP
 INSERT INTO invoice_items(organization_id,invoice_id,item_type,item_name,description,service_id,inventory_id,quantity,unit,unit_price,sort_order)
 VALUES(p_org,doc.id,entry->>'item_type',entry->>'item_name',entry->>'description',(entry->>'service_id')::uuid,(entry->>'inventory_id')::uuid,(entry->>'quantity')::numeric,coalesce(entry->>'unit','unit'),(entry->>'unit_price')::numeric,position);
 position:=position+1;
END LOOP;
RETURN to_jsonb(doc);
END;
$$;
REVOKE ALL ON FUNCTION public.workos_invoice(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workos_invoice(uuid, uuid, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.workos_payment(p_org uuid, p_invoice uuid, p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
i invoices; pay payments; amount_in numeric(14,2):=(p_data->>'amount')::numeric; token text:='PAY-'||(p_data->>'request_id');
BEGIN
SELECT * INTO STRICT i FROM invoices WHERE organization_id=p_org AND id=p_invoice FOR UPDATE;
SELECT * INTO pay FROM payments WHERE organization_id=p_org AND payment_number=token;
IF FOUND THEN
 IF pay.invoice_id<>p_invoice OR pay.amount<>amount_in OR pay.payment_method<>p_data->>'payment_method' OR pay.transaction_reference IS DISTINCT FROM p_data->>'transaction_reference' THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Payment key already used'; END IF;
 RETURN to_jsonb(pay);
END IF;
IF i.status NOT IN ('issued','pending','partially_paid','overdue') OR amount_in<=0 OR amount_in>i.balance_due THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Invalid payment or balance'; END IF;
INSERT INTO payments(organization_id,invoice_id,payment_number,amount,currency,payment_method,payment_status,transaction_reference,notes)
 VALUES(p_org,i.id,token,amount_in,i.currency,p_data->>'payment_method','completed',p_data->>'transaction_reference',p_data->>'notes') RETURNING * INTO pay;
UPDATE invoices SET amount_paid=amount_paid+amount_in,status=CASE WHEN amount_in=i.balance_due THEN 'paid' ELSE 'partially_paid' END,
 paid_at=CASE WHEN amount_in=i.balance_due THEN now() END WHERE organization_id=p_org AND id=i.id;
RETURN to_jsonb(pay);
END;
$$;
REVOKE ALL ON FUNCTION public.workos_payment(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workos_payment(uuid, uuid, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

