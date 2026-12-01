-- Extend the existing private attachment bucket to accept recorded voice notes.
with voice_formats as (
  select array['audio/webm', 'audio/mp4', 'audio/ogg']::text[] as mime_types
)
update storage.buckets as bucket
set allowed_mime_types = bucket.allowed_mime_types || array(
  select format.mime_type
  from unnest(voice_formats.mime_types) as format(mime_type)
  where array_position(bucket.allowed_mime_types, format.mime_type) is null
)
from voice_formats
where bucket.id = 'footballscience-chat-attachments'
  and bucket.public is false
  and bucket.allowed_mime_types is not null
  and not (bucket.allowed_mime_types @> voice_formats.mime_types);
