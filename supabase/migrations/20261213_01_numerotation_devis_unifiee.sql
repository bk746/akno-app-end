-- AD-78 · Conformité devis/factures (déc. 2026)
-- Numérotation des devis unifiée app + serveur : next_numero('devis_annuel') → « D-AAAA-NNN »,
-- compteur atomique par artisan et par année (artisan_counters, kind = 'devis', year = AAAA),
-- amorcé sur le plus grand D-AAAA-NNN déjà en base. Le mode historique 'devis' (numéros entiers) reste
-- disponible pour les versions déjà déployées. Aucune donnée existante n'est modifiée.
CREATE OR REPLACE FUNCTION public.next_numero(p_kind text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE uid uuid := auth.uid(); v int; start_v int; y int;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  -- Les numéros de FACTURE ne passent pas ici : ils sont attribués à l'émission par emettre_facture()
  -- (sinon un appel isolé créerait un trou dans la numérotation légale).
  IF p_kind = 'devis' THEN
    SELECT coalesce(max(regexp_replace(numero, '\D', '', 'g')::bigint), 9087)::int INTO start_v FROM devis
      WHERE artisan_id = uid AND numero ~ '^\D*\d{1,9}\D*$';
    INSERT INTO artisan_counters (artisan_id, kind, year, value) VALUES (uid, 'devis', 0, start_v) ON CONFLICT DO NOTHING;
    UPDATE artisan_counters SET value = greatest(value, start_v) + 1 WHERE artisan_id = uid AND kind = 'devis' AND year = 0 RETURNING value INTO v;
    RETURN v::text;
  END IF;
  IF p_kind = 'devis_annuel' THEN
    y := extract(year FROM (now() AT TIME ZONE 'Europe/Paris'))::int;
    SELECT coalesce(max((substring(numero FROM '^D-\d{4}-(\d{1,9})$'))::int), 0) INTO start_v FROM devis
      WHERE artisan_id = uid AND numero ~ ('^D-' || y || '-\d{1,9}$');
    INSERT INTO artisan_counters (artisan_id, kind, year, value) VALUES (uid, 'devis', y, start_v) ON CONFLICT DO NOTHING;
    UPDATE artisan_counters SET value = greatest(value, start_v) + 1 WHERE artisan_id = uid AND kind = 'devis' AND year = y RETURNING value INTO v;
    RETURN 'D-' || y || '-' || lpad(v::text, 3, '0');
  END IF;
  RAISE EXCEPTION 'unknown kind %', p_kind;
END $function$;
