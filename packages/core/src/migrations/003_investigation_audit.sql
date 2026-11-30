-- Audit/reproducibility: the exact bounded, redacted prompt and the validated model output
ALTER TABLE investigations ADD COLUMN IF NOT EXISTS input_prompt TEXT;
ALTER TABLE investigations ADD COLUMN IF NOT EXISTS model_output JSONB;
