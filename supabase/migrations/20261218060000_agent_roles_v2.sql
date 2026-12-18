-- Copyright (c) 2026 KOLAB. All rights reserved.
-- Five more agent roles: marketer, social media promoter, radio DJ, video director, cover designer.
alter table public.agents drop constraint agents_role_known;
alter table public.agents add constraint agents_role_known check (role in (
  'sound_engineer', 'dj', 'digger', 'producer', 'broadcast',
  'marketer', 'smm', 'radio_dj', 'video_director', 'cover_designer'
));
