-- Permit the current Player Board layouts alongside existing saved pitch modes.
begin;
set local lock_timeout = '5s';

alter table public.idp_development_interventions
  drop constraint idp_development_interventions_pitch_mode_check,
  add constraint idp_development_interventions_pitch_mode_check
    check (pitch_mode in ('full', 'half', 'final-third', 'box',
      'full-wide', 'attacking-half', 'defending-half', 'goalkeeper'));

commit;
