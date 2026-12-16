-- Día 11. Una conversión que no se puede mandar (falta conectar la plataforma o no hay con qué
-- reconocer a la persona) queda "omitida" con su motivo: no es un rechazo ni un envío.
alter type public.outbox_status add value if not exists 'skipped';
