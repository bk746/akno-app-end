-- Chantier : photos, journal, pointages, checklist · bucket Storage « chantiers » · colonnes suivi sur chantiers.
-- À appliquer par Keryan (SQL Editor Supabase) — idempotent : peut être relancé sans risque.

-- ---------------------------------------------------------------------
-- 1. Colonnes de suivi sur chantiers
-- ---------------------------------------------------------------------
ALTER TABLE public.chantiers ADD COLUMN IF NOT EXISTS statut_id text;
ALTER TABLE public.chantiers ADD COLUMN IF NOT EXISTS termine_at timestamptz;
ALTER TABLE public.chantiers ADD COLUMN IF NOT EXISTS rapport_envoye_at timestamptz;
ALTER TABLE public.chantiers ADD COLUMN IF NOT EXISTS garantie_pa_notifiee_at timestamptz;
ALTER TABLE public.chantiers ADD COLUMN IF NOT EXISTS garantie_dec_notifiee_at timestamptz;

-- ---------------------------------------------------------------------
-- 2. Photos chantier (Storage path dans bucket « chantiers »)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chantier_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chantier_id uuid NOT NULL REFERENCES public.chantiers(id) ON DELETE CASCADE,
  artisan_id uuid NOT NULL REFERENCES public.artisans(id) ON DELETE CASCADE,
  path text NOT NULL CHECK (length(trim(path)) > 0),
  phase text NOT NULL DEFAULT 'pendant' CHECK (phase IN ('avant', 'pendant', 'apres')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chantier_photos_chantier_idx ON public.chantier_photos (chantier_id);
CREATE INDEX IF NOT EXISTS chantier_photos_artisan_idx ON public.chantier_photos (artisan_id);

-- ---------------------------------------------------------------------
-- 3. Journal chantier
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chantier_journal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chantier_id uuid NOT NULL REFERENCES public.chantiers(id) ON DELETE CASCADE,
  artisan_id uuid NOT NULL REFERENCES public.artisans(id) ON DELETE CASCADE,
  texte text NOT NULL CHECK (length(trim(texte)) > 0),
  photo_path text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chantier_journal_chantier_idx ON public.chantier_journal (chantier_id);
CREATE INDEX IF NOT EXISTS chantier_journal_artisan_idx ON public.chantier_journal (artisan_id);

-- ---------------------------------------------------------------------
-- 4. Pointages (heures par jour / employé)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chantier_pointages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chantier_id uuid NOT NULL REFERENCES public.chantiers(id) ON DELETE CASCADE,
  artisan_id uuid NOT NULL REFERENCES public.artisans(id) ON DELETE CASCADE,
  employe_id uuid REFERENCES public.employes(id) ON DELETE SET NULL,
  jour date NOT NULL,
  minutes integer NOT NULL CHECK (minutes > 0),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chantier_pointages_chantier_idx ON public.chantier_pointages (chantier_id);
CREATE INDEX IF NOT EXISTS chantier_pointages_artisan_idx ON public.chantier_pointages (artisan_id);

-- ---------------------------------------------------------------------
-- 5. Checklist chantier
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chantier_checklist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chantier_id uuid NOT NULL REFERENCES public.chantiers(id) ON DELETE CASCADE,
  artisan_id uuid NOT NULL REFERENCES public.artisans(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (length(trim(label)) > 0),
  fait boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  fait_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chantier_checklist_chantier_idx ON public.chantier_checklist (chantier_id);
CREATE INDEX IF NOT EXISTS chantier_checklist_artisan_idx ON public.chantier_checklist (artisan_id);

-- ---------------------------------------------------------------------
-- 6. RLS (artisan_id = auth.uid(), chantier du même artisan)
-- ---------------------------------------------------------------------
ALTER TABLE public.chantier_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chantier_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chantier_pointages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chantier_checklist ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['chantier_photos','chantier_journal','chantier_pointages','chantier_checklist'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select_own', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert_own', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update_own', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete_own', t);

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (artisan_id = auth.uid())',
      t || '_select_own', t
    );
    EXECUTE format(
      $p$
      CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (
        artisan_id = auth.uid()
        AND EXISTS (SELECT 1 FROM public.chantiers c WHERE c.id = chantier_id AND c.artisan_id = auth.uid())
      )$p$,
      t || '_insert_own', t
    );
    EXECUTE format(
      $p$
      CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (artisan_id = auth.uid()) WITH CHECK (
        artisan_id = auth.uid()
        AND EXISTS (SELECT 1 FROM public.chantiers c WHERE c.id = chantier_id AND c.artisan_id = auth.uid())
      )$p$,
      t || '_update_own', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (artisan_id = auth.uid())',
      t || '_delete_own', t
    );

    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  END LOOP;
END $$;

-- Pointages : employé optionnel mais doit appartenir au même artisan
DROP POLICY IF EXISTS chantier_pointages_insert_own ON public.chantier_pointages;
CREATE POLICY chantier_pointages_insert_own ON public.chantier_pointages FOR INSERT TO authenticated WITH CHECK (
  artisan_id = auth.uid()
  AND EXISTS (SELECT 1 FROM public.chantiers c WHERE c.id = chantier_id AND c.artisan_id = auth.uid())
  AND (
    employe_id IS NULL
    OR EXISTS (SELECT 1 FROM public.employes e WHERE e.id = employe_id AND e.artisan_id = auth.uid())
  )
);
DROP POLICY IF EXISTS chantier_pointages_update_own ON public.chantier_pointages;
CREATE POLICY chantier_pointages_update_own ON public.chantier_pointages FOR UPDATE TO authenticated USING (artisan_id = auth.uid()) WITH CHECK (
  artisan_id = auth.uid()
  AND EXISTS (SELECT 1 FROM public.chantiers c WHERE c.id = chantier_id AND c.artisan_id = auth.uid())
  AND (
    employe_id IS NULL
    OR EXISTS (SELECT 1 FROM public.employes e WHERE e.id = employe_id AND e.artisan_id = auth.uid())
  )
);

-- ---------------------------------------------------------------------
-- 7. Bucket privé « chantiers » ({artisan_id}/…)
-- ---------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public) VALUES ('chantiers', 'chantiers', false) ON CONFLICT (id) DO UPDATE SET public = false;
DROP POLICY IF EXISTS chantiers_own_select ON storage.objects;
DROP POLICY IF EXISTS chantiers_own_insert ON storage.objects;
DROP POLICY IF EXISTS chantiers_own_update ON storage.objects;
DROP POLICY IF EXISTS chantiers_own_delete ON storage.objects;
CREATE POLICY chantiers_own_select ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'chantiers' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY chantiers_own_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'chantiers' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY chantiers_own_update ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'chantiers' AND (storage.foldername(name))[1] = auth.uid()::text) WITH CHECK (bucket_id = 'chantiers' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY chantiers_own_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'chantiers' AND (storage.foldername(name))[1] = auth.uid()::text);