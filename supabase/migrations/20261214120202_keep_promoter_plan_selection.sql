create or replace function public.outsyd_review_organizer(p_actor text,p_did text,p_domain text,p_status text,p_note text)
returns void language plpgsql security invoker set search_path='' as $$
declare registration public.promoter_registrations;
begin
  if p_actor=p_did then raise exception 'Another reviewer must review your application.'; end if;
  select * into registration from public.promoter_registrations where privy_did=p_did and domain=p_domain for update;
  if not found or registration.submitted_at is null then raise exception 'Promoter record was not found.'; end if;
  if not (
    (registration.organizer_status='pending_review' and p_status in ('approved','additional_information_required','rejected','suspended'))
    or (registration.organizer_status='approved' and p_status in ('suspended','revoked'))
    or (registration.organizer_status='suspended' and p_status in ('approved','revoked'))
  ) then raise exception 'This review decision is unavailable.'; end if;
  update public.promoter_registrations set organizer_status=p_status,review_note=p_note,reviewed_at=now()
    where privy_did=p_did and domain=p_domain;
  if p_status='approved' then
    update public.promoter_profiles set is_public=true,name=registration.organizer_details->>'name',
      bio=registration.organizer_details->>'description' where privy_did=p_did and not is_public;
  end if;
  insert into public.promoter_review_actions(privy_did,domain,actor_did,previous_status,status,note)
    values(p_did,p_domain,p_actor,registration.organizer_status,p_status,p_note);
end
$$;
