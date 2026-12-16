-- Preserve historical sessions, including legacy duplicate invitations.
-- A claim remains consumed even if its associated interview is deleted.
LOCK TABLE public.sessions IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE public.links ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
UPDATE public.links l SET claimed_at = (SELECT min(s.started_at) FROM public.sessions s WHERE s.link_id=l.id)
WHERE l.claimed_at IS NULL AND EXISTS (SELECT 1 FROM public.sessions s WHERE s.link_id=l.id);
CREATE OR REPLACE FUNCTION public.imprint_claim_invitation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $claim$
BEGIN
  IF NEW.link_id IS NOT NULL THEN
    UPDATE public.links SET claimed_at=now() WHERE id=NEW.link_id AND claimed_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='IMPRINT_INVITATION_UNAVAILABLE';
    END IF;
  END IF;
  RETURN NEW;
END;
$claim$;
REVOKE ALL ON FUNCTION public.imprint_claim_invitation() FROM PUBLIC;
DROP TRIGGER IF EXISTS imprint_claim_invitation ON public.sessions;
CREATE TRIGGER imprint_claim_invitation BEFORE INSERT ON public.sessions
FOR EACH ROW EXECUTE FUNCTION public.imprint_claim_invitation();
