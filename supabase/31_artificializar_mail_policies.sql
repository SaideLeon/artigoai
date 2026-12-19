-- Políticas de atualização das caixas e mensagens próprias.
drop policy if exists mailboxes_owner_update on public.mailboxes;
create policy mailboxes_owner_update on public.mailboxes
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists mail_messages_owner_update on public.mail_messages;
create policy mail_messages_owner_update on public.mail_messages
  for update using (
    exists (select 1 from public.mailboxes b
      where b.id = mailbox_id and b.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.mailboxes b
      where b.id = mailbox_id and b.owner_id = auth.uid())
  );
notify pgrst, 'reload schema';
