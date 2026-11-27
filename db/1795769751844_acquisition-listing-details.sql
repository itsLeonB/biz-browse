-- Up Migration
ALTER TABLE listings
  ADD COLUMN operating_model text NOT NULL DEFAULT '',
  ADD COLUMN business_scale text NOT NULL DEFAULT '',
  ADD COLUMN district text NOT NULL DEFAULT '',
  ADD COLUMN sale_reason text NOT NULL DEFAULT '',
  ADD COLUMN business_age_years integer CHECK (business_age_years >= 0),
  ADD COLUMN staff_count integer CHECK (staff_count >= 0),
  ADD COLUMN monthly_revenue_amount numeric(18,0) CHECK (monthly_revenue_amount >= 0),
  ADD COLUMN monthly_net_profit_amount numeric(18,0) CHECK (monthly_net_profit_amount >= 0),
  ADD COLUMN public_email text NOT NULL DEFAULT '',
  ADD COLUMN public_email_approved boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT listings_public_email_approval_check CHECK (public_email_approved = false OR public_email <> '');

-- Down Migration
ALTER TABLE listings
  DROP CONSTRAINT listings_public_email_approval_check,
  DROP COLUMN public_email_approved,
  DROP COLUMN public_email,
  DROP COLUMN monthly_net_profit_amount,
  DROP COLUMN monthly_revenue_amount,
  DROP COLUMN staff_count,
  DROP COLUMN business_age_years,
  DROP COLUMN sale_reason,
  DROP COLUMN district,
  DROP COLUMN business_scale,
  DROP COLUMN operating_model;
