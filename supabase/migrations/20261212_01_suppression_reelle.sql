-- Suppression réelle depuis l'app (12/12/2026)
-- 1) Supprimer un appel ne doit plus être bloqué par un devis créé depuis cet appel : le devis reste, son lien call_id passe à NULL.
alter table public.devis drop constraint if exists devis_call_id_fkey;
alter table public.devis add constraint devis_call_id_fkey foreign key (call_id) references public.calls(id) on delete set null;

-- 2) Supprimer un rendez-vous supprime aussi ses relances/rappels (un rappel sans RDV n'a plus de sens et ne doit plus partir).
alter table public.relances drop constraint if exists relances_appointment_id_fkey;
alter table public.relances add constraint relances_appointment_id_fkey foreign key (appointment_id) references public.appointments(id) on delete cascade;

-- 3) Sécurité : TRUNCATE / TRIGGER / REFERENCES contournent la RLS et n'ont jamais à être donnés à authenticated.
revoke truncate, trigger, references on table public.chantier_photos, public.chantier_journal, public.chantier_checklist, public.chantier_pointages from authenticated, anon;
