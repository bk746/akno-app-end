-- AD-81 : un devis pour un client sans e-mail échouait
--   (« null value in column "client_email" of relation "devis" violates not-null constraint »)
-- car l'app envoie explicitement null quand le client n'a pas d'e-mail, et un null explicite
-- n'utilise pas le défaut ''. On autorise donc null (l'app écrit désormais '' ; les deux
-- valeurs sont traitées comme « pas d'e-mail » partout : || "", ?.trim() || undefined).
-- Aucun trigger ni fonction ne dépend de la non-nullité de client_email.
alter table public.devis alter column client_email drop not null;
alter table public.devis alter column client_email set default '';
