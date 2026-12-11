-- Día 5: aprobar un borrador del vendedor (pasa de 'proposed' a 'approved' o 'edited') cuenta
-- como respuesta en la conversación, igual que un mensaje enviado nuevo.
create trigger messages_touch_conversation_on_approve
  after update of draft_status on public.messages
  for each row
  when (old.draft_status is distinct from new.draft_status and new.draft_status in ('approved', 'edited'))
  execute function private.touch_conversation_from_message();

-- Borradores pendientes por conversación (la bandeja los busca seguido).
create index if not exists messages_pending_drafts_idx
  on public.messages (conversation_id)
  where draft_status = 'proposed';
