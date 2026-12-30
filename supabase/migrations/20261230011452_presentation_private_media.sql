-- Only the authenticated presentation API issues scoped upload and read links.
-- Keep access checks on the meeting record. No client storage grants or policies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('footballscience-presentation-media', 'footballscience-presentation-media', false, 52428800,
  array['image/jpeg','image/png','image/webp','image/gif','image/avif',
        'video/mp4','video/webm','video/quicktime']);
