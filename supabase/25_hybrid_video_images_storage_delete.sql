-- Permite que cada utilizador elimine apenas os objetos do motor de vídeo
-- que estejam dentro da sua própria pasta em article-images.
drop policy if exists "hybrid_video_images_delete_own_storage" on storage.objects;

create policy "hybrid_video_images_delete_own_storage"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'article-images'
  and (storage.foldername(name))[1] = auth.uid()::text
  and name like auth.uid()::text || '/hybrid-video/%'
);
